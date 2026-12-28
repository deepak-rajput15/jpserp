import type { FastifyInstance } from 'fastify';
import {
  CATEGORY_BY_CODE,
  KEY_CATEGORIES,
  applyPlasticFilmMetrics,
  buildDefineSku,
  buildUnlamFabricSku,
  canUserViewRates,
  createItemSchema,
  parseUnlamFabricSpec,
  resolveSplitUnitWeights,
  updateItemSchema,
  valuationTypeSchema,
} from '@jps/shared';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { computeItemValuationsBatch, toCompactValuation } from '../lib/itemValuation.js';
import { upsertBagBomSpecTx } from '../lib/wipEngine.js';
import { replyWithRateMask, requirePermission } from '../plugins/auth.js';

function normalizeAliases(raw?: string[]): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((a) => a.trim().toUpperCase())
        .filter((a) => a.length > 0)
    )
  ).slice(0, 20);
}

export async function masterRoutes(app: FastifyInstance) {
  // All 21 KEY categories with live item counts & opening net kg
  app.get('/api/v1/categories', { preHandler: [app.authenticate] }, async (_request, reply) => {
    const dbCategories = await prisma.category.findMany({
      orderBy: { keyNumber: 'asc' },
      include: {
        items: {
          where: { isActive: true },
          select: {
            id: true,
            openingStock: { select: { netKg: true, mtr: true } },
          },
        },
      },
    });

    const enriched = dbCategories.map((cat) => {
      const def = CATEGORY_BY_CODE.get(cat.code);
      const totalNetKg = cat.items.reduce(
        (acc, it) => acc + Number(it.openingStock?.netKg ?? 0),
        0
      );
      const totalMtr = cat.items.reduce(
        (acc, it) => acc + Number(it.openingStock?.mtr ?? 0),
        0
      );
      return {
        id: cat.id,
        keyNumber: cat.keyNumber,
        code: cat.code,
        name: cat.name,
        group: cat.group,
        stockShortCodes: cat.stockShortCodes,
        baseUom: cat.baseUom,
        secondaryUom: cat.secondaryUom,
        itemCount: cat.items.length,
        totalNetKg: Number(totalNetKg.toFixed(3)),
        totalMtr: Number(totalMtr.toFixed(2)),
        fields: def?.fields ?? [],
      };
    });

    return reply.send({ categories: enriched, definitionsCount: KEY_CATEGORIES.length });
  });

  // List / Search Master Items (with automatic rate masking for Tier 3 / non-rate Tier 2)
  app.get(
    '/api/v1/items',
    { preHandler: [app.authenticate, requirePermission('MASTER_READ')] },
    async (request, reply) => {
      const query = request.query as {
        categoryCode?: string;
        group?: 'RM' | 'WIP' | 'FG';
        q?: string;
        search?: string;
        limit?: string;
        valuationType?: string;
        valuationFromDate?: string;
      };

      const limit = Math.min(Number(query.limit ?? 200) || 200, 2000);
      const q = (query.q ?? query.search)?.trim();
      const aliasMatchRows = q
        ? await prisma.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM items
            WHERE is_active = true
              AND array_to_string(aliases, ' ') ILIKE ${`%${q}%`}
          `
        : [];
      const aliasMatchIds = aliasMatchRows.map((r) => r.id);

      const items = await prisma.item.findMany({
        where: {
          isActive: true,
          ...(query.categoryCode ? { category: { code: query.categoryCode } } : {}),
          ...(query.group ? { category: { group: query.group } } : {}),
          ...(q
            ? {
                OR: [
                  { displayName: { contains: q, mode: 'insensitive' } },
                  { skuCode: { contains: q, mode: 'insensitive' } },
                  ...(aliasMatchIds.length > 0 ? [{ id: { in: aliasMatchIds } }] : []),
                ],
              }
            : {}),
        },
        include: {
          category: { select: { code: true, name: true, group: true, keyNumber: true } },
          openingStock: true,
          bagBomSpec: {
            include: {
              party: { select: { id: true, name: true, partyCode: true } },
              unlamFabricItem: { select: { id: true, skuCode: true, displayName: true } },
            },
          },
          stockUnits: {
            where: { status: { in: ['IN_STOCK', 'PARTIAL'] } },
            orderBy: [{ createdAt: 'asc' }, { rollNo: 'asc' }],
            select: {
              id: true,
              rollNo: true,
              initialNetKg: true,
              remainingNetKg: true,
              initialMtr: true,
              remainingMtr: true,
              initialNos: true,
              remainingNos: true,
              status: true,
            },
          },
        },
        orderBy: [{ category: { keyNumber: 'asc' } }, { displayName: 'asc' }],
        take: limit,
      });

      const allowRates = canUserViewRates(request.user);
      if (allowRates && items.length > 0) {
        const parsedValType = query.valuationType ? valuationTypeSchema.safeParse(query.valuationType) : null;
        const valMap = await computeItemValuationsBatch(
          prisma,
          items.map((it) => it.id),
          {
            valuationType: parsedValType?.success ? parsedValType.data : 'LATEST_PURCHASE_PRICE',
            fromDate:
              query.valuationFromDate && /^\d{4}-\d{2}-\d{2}$/.test(query.valuationFromDate)
                ? query.valuationFromDate
                : undefined,
          }
        );
        const enriched = items.map((it) => {
          const v = valMap.get(it.id);
          return {
            ...it,
            valuation: toCompactValuation(v),
            valuationRate: v?.selectedRate ?? null,
          };
        });
        return replyWithRateMask(reply, request.user, { items: enriched });
      }

      return replyWithRateMask(reply, request.user, { items });
    }
  );

  // Create Master Item (Tier 1 & Tier 2)
  app.post(
    '/api/v1/items',
    { preHandler: [app.authenticate, requirePermission('MASTER_CREATE')] },
    async (request, reply) => {
      const parsed = createItemSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      const category = await prisma.category.findUnique({ where: { code: d.categoryCode } });
      if (!category) {
        return reply.status(400).send({ error: `Unknown categoryCode: ${d.categoryCode}` });
      }

      // Auto-generate SKU if omitted
      let skuCode = d.skuCode;
      if (!skuCode) {
        if (d.categoryCode === 'UNLAM_FABRIC' || d.categoryCode === 'UNLAM_FABRIC_PURCHASE') {
          const parsedSpec = parseUnlamFabricSpec(d.displayName);
          if (parsedSpec) {
            skuCode = buildUnlamFabricSku(parsedSpec);
          }
        }
        if (!skuCode) {
          const prefix = d.categoryCode.slice(0, 4);
          const slug = d.displayName
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 32);
          skuCode = `${prefix}-${slug}-${Date.now().toString().slice(-4)}`;
        }
      }

      const existing = await prisma.item.findUnique({ where: { skuCode } });
      if (existing) {
        return reply.status(409).send({ error: `SKU already exists: ${skuCode}` });
      }

      const aliases = normalizeAliases(d.aliases);
      const finalAttributes =
        d.categoryCode === 'PLASTIC_FILM' ? applyPlasticFilmMetrics(d.attributes) : d.attributes;
      const canRates = canUserViewRates(request.user);
      const resolvedVendorId = d.vendorId || d.openingStock?.vendorId || null;
      const rateNum =
        canRates && d.openingStock?.ratePerKg != null
          ? Number(d.openingStock.ratePerKg)
          : canRates && finalAttributes?.presentPrice != null && finalAttributes.presentPrice !== ''
            ? Number(finalAttributes.presentPrice)
            : null;

      const osCustomRolls = (d.openingStock?.rolls ?? [])
        .map((r) => r.rollNo?.trim().toUpperCase())
        .filter((x): x is string => Boolean(x));
      if (new Set(osCustomRolls).size !== osCustomRolls.length) {
        return reply.status(400).send({ error: 'Duplicate Roll / Lot No entered in opening rolls' });
      }
      if (osCustomRolls.length > 0) {
        const dupUnit = await prisma.stockUnit.findFirst({
          where: { rollNo: { in: osCustomRolls } },
          select: { rollNo: true },
        });
        if (dupUnit) {
          return reply.status(409).send({ error: `Roll / Lot No already exists: ${dupUnit.rollNo}` });
        }
      }

      const created = await prisma.$transaction(async (tx) => {
        const item = await tx.item.create({
          data: {
            categoryId: category.id,
            skuCode,
            displayName: d.displayName,
            aliases,
            baseUom: d.baseUom,
            secondaryUom: d.secondaryUom ?? null,
            minStockAlert: d.minStockAlert,
            attributes: finalAttributes as object,
            createdById: request.user.userId,
          },
          include: { category: true },
        });

        if (resolvedVendorId && rateNum != null && Number.isFinite(rateNum) && rateNum > 0) {
          await tx.itemVendorRate.upsert({
            where: { partyId_itemId: { partyId: resolvedVendorId, itemId: item.id } },
            update: { ratePerUnit: rateNum, uom: d.baseUom || 'KG', remarks: 'Saved from Master Onboarding' },
            create: {
              partyId: resolvedVendorId,
              itemId: item.id,
              ratePerUnit: rateNum,
              uom: d.baseUom || 'KG',
              remarks: 'Saved from Master Onboarding',
            },
          });
        }

        if (d.openingStock) {
          const os = d.openingStock;
          const osRolls = os.rolls && os.rolls.length > 0 ? os.rolls : null;
          const resolvedOsUnits = osRolls
            ? osRolls.map((r, idx) => {
                const w = resolveSplitUnitWeights(r);
                return {
                  rollNo: (r.rollNo?.trim().toUpperCase() || `OP-${item.skuCode}-R${idx + 1}`).slice(0, 75),
                  grossKg: w.grossKg,
                  coreKg: w.coreKg,
                  netKg: w.netKg,
                  mtr: Number((r.mtr || 0).toFixed(2)),
                  nos: 1,
                };
              })
            : null;
          const computedNet = resolvedOsUnits
            ? Number(resolvedOsUnits.reduce((s, r) => s + r.netKg, 0).toFixed(3))
            : os.netKg > 0
              ? os.netKg
              : Math.max(0, Number((os.grossKg - os.coreKg).toFixed(3)));
          const computedGross = resolvedOsUnits
            ? Number(resolvedOsUnits.reduce((s, r) => s + r.grossKg, 0).toFixed(3))
            : os.grossKg > 0
              ? os.grossKg
              : computedNet;
          const computedCore = resolvedOsUnits
            ? Number(resolvedOsUnits.reduce((s, r) => s + r.coreKg, 0).toFixed(3))
            : os.coreKg;
          const computedMtr = resolvedOsUnits
            ? Number(resolvedOsUnits.reduce((s, r) => s + (r.mtr || 0), 0).toFixed(2))
            : os.mtr;
          const computedNos = resolvedOsUnits ? resolvedOsUnits.length : os.nosRolls;
          const entryDate = os.inwardDate ? new Date(os.inwardDate) : new Date();
          const hasInvoice = Boolean(os.challanNo && os.challanNo.trim().length > 0);
          await tx.openingStock.create({
            data: {
              itemId: item.id,
              grossKg: computedGross,
              coreKg: computedCore,
              netKg: computedNet,
              mtr: computedMtr,
              nosRolls: computedNos,
              source: hasInvoice ? 'INVOICE' : 'MANUAL',
            },
          });

          if (computedNet > 0) {
            const unitCompany =
              os.packingDesc?.trim() ||
              (typeof d.attributes?.manufacturer === 'string' && d.attributes.manufacturer) ||
              'OPENING BALANCE';
            const rollEntries = resolvedOsUnits
              ? resolvedOsUnits
              : [
                  {
                    rollNo: `OP-${item.skuCode}`.slice(0, 75),
                    grossKg: computedGross,
                    coreKg: computedCore,
                    netKg: computedNet,
                    mtr: computedMtr,
                    nos: computedNos > 0 ? computedNos : 1,
                  },
                ];

            let runNet = 0;
            let runMtr = 0;
            let runNos = 0;
            for (const entry of rollEntries) {
              runNet = Number((runNet + entry.netKg).toFixed(3));
              runMtr = Number((runMtr + entry.mtr).toFixed(2));
              runNos += entry.nos;
              const unit = await tx.stockUnit.create({
                data: {
                  rollNo: entry.rollNo,
                  itemId: item.id,
                  vendorId: resolvedVendorId,
                  companyName: unitCompany,
                  challanNo: os.challanNo?.trim() || null,
                  inwardDate: entryDate,
                  grossKg: entry.grossKg,
                  coreKg: entry.coreKg,
                  initialNetKg: entry.netKg,
                  remainingNetKg: entry.netKg,
                  initialMtr: entry.mtr,
                  remainingMtr: entry.mtr,
                  initialNos: entry.nos,
                  remainingNos: entry.nos,
                  ratePerKg: rateNum && rateNum > 0 ? rateNum : null,
                  status: 'IN_STOCK',
                  isOpening: !hasInvoice,
                },
              });
              await tx.stockLedger.create({
                data: {
                  movementType: hasInvoice ? 'INWARD' : 'OPENING',
                  entryDate,
                  itemId: item.id,
                  stockUnitId: unit.id,
                  vendorId: resolvedVendorId,
                  challanNo: os.challanNo?.trim() || null,
                  grossKg: entry.grossKg,
                  coreKg: entry.coreKg,
                  deltaNetKg: entry.netKg,
                  closingNetKg: runNet,
                  deltaMtr: entry.mtr,
                  closingMtr: runMtr,
                  deltaNos: entry.nos,
                  closingNos: runNos,
                  ratePerKg: rateNum && rateNum > 0 ? rateNum : null,
                  remarks: hasInvoice ? `Onboarded via Invoice ${os.challanNo}` : 'Manual Opening Stock',
                  createdById: request.user.userId,
                },
              });
            }
          }
        }

        if (d.boppBagSpec) {
          await upsertBagBomSpecTx(tx, item.id, d.boppBagSpec, canRates);
        }

        return tx.item.findUnique({
          where: { id: item.id },
          include: {
            category: true,
            openingStock: true,
            bagBomSpec: {
              include: {
                party: { select: { id: true, name: true, partyCode: true } },
                unlamFabricItem: { select: { id: true, skuCode: true, displayName: true } },
              },
            },
          },
        });
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'ITEM_CREATE',
        entityType: 'ITEM',
        entityId: created!.id,
        after: { skuCode: created!.skuCode, category: d.categoryCode },
      });

      reply.status(201);
      return replyWithRateMask(reply, request.user, { item: created });
    }
  );

  // Update Master Item (Tier 1 & Tier 2)
  app.patch(
    '/api/v1/items/:id',
    { preHandler: [app.authenticate, requirePermission('MASTER_EDIT')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = updateItemSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }

      const before = await prisma.item.findUnique({
        where: { id },
        include: { openingStock: true, category: true },
      });
      if (!before) {
        return reply.status(404).send({ error: 'Item not found' });
      }

      const d = parsed.data;
      if (d.openingStock && before.openingStock?.lockedAt && request.user.tier !== 'TIER_1') {
        return reply.status(403).send({ error: 'Opening stock is locked. Only Tier 1 can modify it.' });
      }

      const aliasesUpdate = d.aliases !== undefined ? { aliases: normalizeAliases(d.aliases) } : {};
      const patchAttributes =
        d.attributes !== undefined
          ? before.category.code === 'PLASTIC_FILM'
            ? applyPlasticFilmMetrics(d.attributes)
            : d.attributes
          : undefined;
      const canRatesPatch = canUserViewRates(request.user);
      const patchVendorId = d.vendorId || d.openingStock?.vendorId || null;
      const patchRate =
        canRatesPatch && d.openingStock?.ratePerKg != null
          ? Number(d.openingStock.ratePerKg)
          : canRatesPatch && patchAttributes?.presentPrice != null && patchAttributes.presentPrice !== ''
            ? Number(patchAttributes.presentPrice)
            : null;

      const updated = await prisma.$transaction(async (tx) => {
        await tx.item.update({
          where: { id },
          data: {
            ...(d.displayName !== undefined ? { displayName: d.displayName } : {}),
            ...aliasesUpdate,
            ...(d.baseUom !== undefined ? { baseUom: d.baseUom } : {}),
            ...(d.secondaryUom !== undefined ? { secondaryUom: d.secondaryUom } : {}),
            ...(d.minStockAlert !== undefined ? { minStockAlert: d.minStockAlert } : {}),
            ...(patchAttributes !== undefined ? { attributes: patchAttributes as object } : {}),
          },
        });

        if (patchVendorId && patchRate != null && Number.isFinite(patchRate) && patchRate > 0) {
          await tx.itemVendorRate.upsert({
            where: { partyId_itemId: { partyId: patchVendorId, itemId: id } },
            update: { ratePerUnit: patchRate, uom: d.baseUom ?? before.baseUom ?? 'KG' },
            create: {
              partyId: patchVendorId,
              itemId: id,
              ratePerUnit: patchRate,
              uom: d.baseUom ?? before.baseUom ?? 'KG',
            },
          });
        }

        if (d.openingStock) {
          const os = d.openingStock;
          const computedNet =
            os.netKg > 0 ? os.netKg : Math.max(0, Number((os.grossKg - os.coreKg).toFixed(3)));
          await tx.openingStock.upsert({
            where: { itemId: id },
            update: {
              grossKg: os.grossKg,
              coreKg: os.coreKg,
              netKg: computedNet,
              mtr: os.mtr,
              nosRolls: os.nosRolls,
            },
            create: {
              itemId: id,
              grossKg: os.grossKg,
              coreKg: os.coreKg,
              netKg: computedNet,
              mtr: os.mtr,
              nosRolls: os.nosRolls,
              source: 'MANUAL',
            },
          });
        }

        if (d.boppBagSpec) {
          await upsertBagBomSpecTx(tx, id, d.boppBagSpec, canRatesPatch);
        }

        return tx.item.findUnique({
          where: { id },
          include: {
            category: true,
            openingStock: true,
            bagBomSpec: {
              include: {
                party: { select: { id: true, name: true, partyCode: true } },
                unlamFabricItem: { select: { id: true, skuCode: true, displayName: true } },
              },
            },
          },
        });
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'ITEM_UPDATE',
        entityType: 'ITEM',
        entityId: id,
        before: { displayName: before.displayName },
        after: { displayName: updated!.displayName },
      });

      return replyWithRateMask(reply, request.user, { item: updated });
    }
  );

  // Soft delete (Tier 1 only)
  app.delete(
    '/api/v1/items/:id',
    { preHandler: [app.authenticate, requirePermission('MASTER_DELETE')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prisma.item.findUnique({ where: { id } });
      if (!existing) return reply.status(404).send({ error: 'Item not found' });

      // L-2: Prevent deactivating items with active stock or open PO/Customer Orders
      const [activeStockCount, openPoItemCount, openOrderItemCount] = await Promise.all([
        prisma.stockUnit.count({
          where: { itemId: id, status: { in: ['IN_STOCK', 'PARTIAL'] }, remainingNetKg: { gt: 0 } },
        }),
        prisma.purchaseOrderItem.count({
          where: {
            itemId: id,
            pendingQty: { gt: 0 },
            po: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
          },
        }),
        prisma.customerOrderItem.count({
          where: {
            itemId: id,
            order: { status: { notIn: ['COMPLETED', 'CANCELLED'] } },
          },
        }),
      ]);
      if (activeStockCount > 0 || openPoItemCount > 0 || openOrderItemCount > 0) {
        return reply.status(409).send({
          error: `Cannot deactivate item while in use (${activeStockCount} active stock units, ${openPoItemCount} open PO lines, ${openOrderItemCount} open order lines).`,
        });
      }

      await prisma.item.update({ where: { id }, data: { isActive: false } });
      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'ITEM_DEACTIVATE',
        entityType: 'ITEM',
        entityId: id,
        before: { skuCode: existing.skuCode, isActive: true },
        after: { isActive: false },
      });
      return reply.send({ ok: true });
    }
  );

  // Lock Opening Stock baseline (Tier 1 only)
  app.post(
    '/api/v1/items/:id/lock-opening',
    { preHandler: [app.authenticate, requirePermission('LOCK_OPENING_STOCK')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const stock = await prisma.openingStock.findUnique({ where: { itemId: id } });
      if (!stock) return reply.status(404).send({ error: 'Opening stock record not found' });

      const locked = await prisma.openingStock.update({
        where: { itemId: id },
        data: { lockedAt: new Date(), lockedBy: request.user.empCode },
      });
      return reply.send({ openingStock: locked });
    }
  );

  // DEFINE SKU preview helper endpoint (L-4: Zod validated)
  const defineSkuPreviewSchema = z.object({
    product: z.string().min(1).max(10),
    layerType: z.string().min(1).max(10),
    polymer: z.string().min(1).max(10),
    colorStyle: z.string().min(1).max(10),
    lamination: z.string().min(1).max(10),
    form: z.string().min(1).max(10),
    bottomType: z.string().min(1).max(10),
    topType: z.string().min(1).max(10),
  });
  app.post('/api/v1/sku/preview', { preHandler: [app.authenticate] }, async (request, reply) => {
    const parsed = defineSkuPreviewSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid DEFINE SKU parameters', details: parsed.error.flatten() });
    }
    try {
      const sku = buildDefineSku(parsed.data as Parameters<typeof buildDefineSku>[0]);
      return reply.send({ sku });
    } catch {
      return reply.status(400).send({ error: 'Invalid DEFINE SKU parameters' });
    }
  });
}
