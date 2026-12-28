import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import {
  balanceReturnEntrySchema,
  canUserViewRates,
  inwardEntrySchema,
  outwardEntrySchema,
  resolveSplitUnitWeights,
  valuationTypeSchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { computeItemValuationsBatch, toCompactValuation } from '../lib/itemValuation.js';
import { deleteStockLedgerEntry } from '../lib/ledgerDelete.js';
import { generateStockReport, resolveReportPeriod } from '../lib/stockReport.js';
import { replyWithRateMask, requireModule, requirePermission } from '../plugins/auth.js';

function parseIsoDateRange(from?: string, to?: string) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  const fromDate = from && re.test(from.trim()) ? new Date(`${from.trim()}T00:00:00.000Z`) : null;
  const toDate = to && re.test(to.trim()) ? new Date(`${to.trim()}T23:59:59.999Z`) : null;
  return { fromDate, toDate };
}

export async function inventoryRoutes(app: FastifyInstance) {
  // 1. Live Stock Summary Matrix across items (Opening + Inward - Outward = Current Closing)
  app.get(
    '/api/v1/inventory/stock',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule('STORE')] },
    async (request, reply) => {
      const { categoryCode, group, from, to, q, onlyWithStock, valuationType, valuationFromDate } = request.query as {
        categoryCode?: string;
        group?: string;
        from?: string;
        to?: string;
        q?: string;
        onlyWithStock?: string;
        valuationType?: string;
        valuationFromDate?: string;
      };

      const { fromDate, toDate } = parseIsoDateRange(from, to);
      const hasDateRange = Boolean(fromDate || toDate);
      const slFromCond = fromDate ? Prisma.sql`AND sl.entry_date >= ${fromDate}` : Prisma.empty;
      const slToCond = toDate ? Prisma.sql`AND sl.entry_date <= ${toDate}` : Prisma.empty;
      const suFromCond = fromDate ? Prisma.sql`AND su.inward_date >= ${fromDate}` : Prisma.empty;
      const suToCond = toDate ? Prisma.sql`AND su.inward_date <= ${toDate}` : Prisma.empty;

      const rows = await prisma.$queryRaw<
        Array<{
          item_id: string;
          sku_code: string;
          display_name: string;
          aliases: string[];
          po_descriptions: string[];
          base_uom: string;
          secondary_uom: string | null;
          attributes: Prisma.JsonValue;
          min_stock_alert: string;
          category_code: string;
          category_name: string;
          category_group: string;
          key_number: number;
          opening_net_kg: string;
          inward_net_kg: string;
          return_net_kg: string;
          outward_net_kg: string;
          current_net_kg: string;
          current_mtr: string;
          current_nos: bigint;
          active_units: bigint;
        }>
      >`
        SELECT
          i.id AS item_id,
          i.sku_code,
          i.display_name,
          i.aliases,
          COALESCE((
            SELECT ARRAY_AGG(DISTINCT poi.description_override)
            FROM purchase_order_items poi
            WHERE poi.item_id = i.id
              AND poi.description_override IS NOT NULL
              AND poi.description_override <> ''
          ), ARRAY[]::text[]) AS po_descriptions,
          i.base_uom,
          i.secondary_uom,
          i.attributes,
          i.min_stock_alert::text,
          c.code AS category_code,
          c.name AS category_name,
          c.group::text AS category_group,
          c.key_number,
          ${
            hasDateRange
              ? Prisma.sql`COALESCE((
                  SELECT SUM(su.initial_net_kg) FROM stock_units su
                  WHERE su.item_id = i.id AND su.is_opening = true ${suFromCond} ${suToCond}
                ), 0)::text`
              : Prisma.sql`COALESCE(os.net_kg, 0)::text`
          } AS opening_net_kg,
          COALESCE((
            SELECT SUM(sl.delta_net_kg) FROM stock_ledgers sl
            WHERE sl.item_id = i.id AND sl.movement_type = 'INWARD' ${slFromCond} ${slToCond}
          ), 0)::text AS inward_net_kg,
          COALESCE((
            SELECT SUM(sl.delta_net_kg) FROM stock_ledgers sl
            WHERE sl.item_id = i.id AND sl.movement_type = 'RETURN' ${slFromCond} ${slToCond}
          ), 0)::text AS return_net_kg,
          COALESCE((
            SELECT SUM(ABS(sl.delta_net_kg)) FROM stock_ledgers sl
            WHERE sl.item_id = i.id AND sl.movement_type = 'OUTWARD_ISSUE' ${slFromCond} ${slToCond}
          ), 0)::text AS outward_net_kg,
          COALESCE((
            SELECT SUM(su.remaining_net_kg) FROM stock_units su
            WHERE su.item_id = i.id AND su.status IN ('IN_STOCK', 'PARTIAL')
          ), 0)::text AS current_net_kg,
          COALESCE((
            SELECT SUM(su.remaining_mtr) FROM stock_units su
            WHERE su.item_id = i.id AND su.status IN ('IN_STOCK', 'PARTIAL')
          ), 0)::text AS current_mtr,
          COALESCE((
            SELECT SUM(su.remaining_nos) FROM stock_units su
            WHERE su.item_id = i.id AND su.status IN ('IN_STOCK', 'PARTIAL')
          ), 0) AS current_nos,
          COALESCE((
            SELECT COUNT(*) FROM stock_units su
            WHERE su.item_id = i.id AND su.status IN ('IN_STOCK', 'PARTIAL')
          ), 0) AS active_units
        FROM items i
        JOIN categories c ON c.id = i.category_id
        LEFT JOIN opening_stocks os ON os.item_id = i.id
        WHERE i.is_active = true
        ORDER BY c.key_number ASC, i.display_name ASC
      `;

      const searchLower = q?.trim().toLowerCase();
      const filtered = rows
        .map((r) => {
          const currentNetKg = Number(r.current_net_kg);
          const minAlert = Number(r.min_stock_alert);
          return {
            itemId: r.item_id,
            skuCode: r.sku_code,
            displayName: r.display_name,
            aliases: r.aliases ?? [],
            poDescriptions: r.po_descriptions ?? [],
            baseUom: r.base_uom,
            secondaryUom: r.secondary_uom,
            attributes: (r.attributes && typeof r.attributes === 'object' ? r.attributes : {}) as Record<string, unknown>,
            minStockAlert: minAlert,
            categoryCode: r.category_code,
            categoryName: r.category_name,
            categoryGroup: r.category_group,
            keyNumber: r.key_number,
            openingNetKg: Number(r.opening_net_kg),
            inwardNetKg: Number(r.inward_net_kg),
            returnNetKg: Number(r.return_net_kg),
            outwardNetKg: Number(r.outward_net_kg),
            currentNetKg,
            currentMtr: Number(r.current_mtr),
            currentNos: Number(r.current_nos),
            activeUnits: Number(r.active_units),
            lowStock: minAlert > 0 && currentNetKg < minAlert,
          };
        })
        .filter((r) => {
          if (categoryCode && categoryCode !== 'ALL' && r.categoryCode !== categoryCode) return false;
          if (group && group !== 'ALL' && r.categoryGroup !== group) return false;
          if (onlyWithStock === 'true' && r.currentNetKg <= 0) return false;
          if (
            searchLower &&
            !r.displayName.toLowerCase().includes(searchLower) &&
            !r.skuCode.toLowerCase().includes(searchLower) &&
            !(r.aliases ?? []).some((a) => a.toLowerCase().includes(searchLower)) &&
            !(r.poDescriptions ?? []).some((d) => d.toLowerCase().includes(searchLower))
          ) {
            return false;
          }
          return true;
        });

      const allowRates = canUserViewRates(request.user);
      if (allowRates && filtered.length > 0) {
        const parsedValType = valuationType ? valuationTypeSchema.safeParse(valuationType) : null;
        const valMap = await computeItemValuationsBatch(
          prisma,
          filtered.map((r) => r.itemId),
          {
            valuationType: parsedValType?.success ? parsedValType.data : 'LATEST_PURCHASE_PRICE',
            fromDate:
              valuationFromDate && /^\d{4}-\d{2}-\d{2}$/.test(valuationFromDate)
                ? valuationFromDate
                : undefined,
          }
        );
        return replyWithRateMask(reply, request.user, {
          stock: filtered.map((r) => {
            const v = valMap.get(r.itemId);
            return {
              ...r,
              valuation: toCompactValuation(v),
              valuationRate: v?.selectedRate ?? null,
            };
          }),
        });
      }

      return reply.send({ stock: filtered });
    }
  );

  // 2. Active & Historical Roll / Drum / Lot Units
  app.get(
    '/api/v1/inventory/units',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule(['STORE', 'PRODUCTION', 'DISPATCH'])] },
    async (request, reply) => {
      const { categoryCode, itemId, status, from, to, q, limit, valuationType, valuationFromDate } = request.query as {
        categoryCode?: string;
        itemId?: string;
        status?: 'ACTIVE' | 'ALL' | 'IN_STOCK' | 'PARTIAL' | 'CONSUMED';
        from?: string;
        to?: string;
        q?: string;
        limit?: string;
        valuationType?: string;
        valuationFromDate?: string;
      };

      const { fromDate, toDate } = parseIsoDateRange(from, to);
      const take = Math.min(Number(limit ?? 200) || 200, 2000);
      const search = q?.trim();
      const aliasItemIds = search
        ? (
            await prisma.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM items
              WHERE is_active = true
                AND array_to_string(aliases, ' ') ILIKE ${`%${search}%`}
            `
          ).map((r) => r.id)
        : [];

      const units = await prisma.stockUnit.findMany({
        where: {
          ...(itemId ? { itemId } : {}),
          ...(categoryCode && categoryCode !== 'ALL'
            ? { item: { category: { code: categoryCode } } }
            : {}),
          ...(fromDate || toDate
            ? {
                inwardDate: {
                  ...(fromDate ? { gte: fromDate } : {}),
                  ...(toDate ? { lte: toDate } : {}),
                },
              }
            : {}),
          ...(status === 'ALL'
            ? {}
            : status && status !== 'ACTIVE'
              ? { status }
              : { status: { in: ['IN_STOCK', 'PARTIAL'] } }),
          ...(search
            ? {
                OR: [
                  { rollNo: { contains: search, mode: 'insensitive' } },
                  { challanNo: { contains: search, mode: 'insensitive' } },
                  { companyName: { contains: search, mode: 'insensitive' } },
                  { item: { displayName: { contains: search, mode: 'insensitive' } } },
                  { item: { skuCode: { contains: search, mode: 'insensitive' } } },
                  { poReceipts: { some: { poItem: { descriptionOverride: { contains: search, mode: 'insensitive' } } } } },
                  { item: { poItems: { some: { descriptionOverride: { contains: search, mode: 'insensitive' } } } } },
                  ...(aliasItemIds.length > 0 ? [{ itemId: { in: aliasItemIds } }] : []),
                ],
              }
            : {}),
        },
        include: {
          item: {
            select: {
              id: true,
              skuCode: true,
              displayName: true,
              aliases: true,
              baseUom: true,
              secondaryUom: true,
              attributes: true,
              category: { select: { code: true, name: true, group: true } },
            },
          },
          vendor: { select: { id: true, name: true, partyCode: true } },
          poReceipts: {
            select: {
              invoiceDetail: true,
              po: { select: { poNumber: true } },
              poItem: { select: { descriptionOverride: true } },
            },
            take: 1,
          },
          ledgerEntries: {
            where: { movementType: 'OUTWARD_ISSUE' },
            orderBy: { entryDate: 'desc' },
            take: 1,
            select: { departmentCode: true, jobName: true },
          },
        },
        orderBy: [{ inwardDate: 'desc' }, { createdAt: 'desc' }],
        take,
      });

      const allowRatesUnits = canUserViewRates(request.user);
      if (allowRatesUnits && units.length > 0) {
        const parsedValType = valuationType ? valuationTypeSchema.safeParse(valuationType) : null;
        const valMap = await computeItemValuationsBatch(
          prisma,
          units.map((u) => u.itemId),
          {
            valuationType: parsedValType?.success ? parsedValType.data : 'LATEST_PURCHASE_PRICE',
            fromDate:
              valuationFromDate && /^\d{4}-\d{2}-\d{2}$/.test(valuationFromDate)
                ? valuationFromDate
                : undefined,
          }
        );
        return replyWithRateMask(reply, request.user, {
          units: units.map((u) => {
            const v = valMap.get(u.itemId);
            return {
              ...u,
              valuation: toCompactValuation(v),
              valuationRate: v?.selectedRate ?? null,
            };
          }),
        });
      }

      return replyWithRateMask(reply, request.user, { units });
    }
  );

  // 3. Inward Entry (GRN -> creates 1 or N bifurcated StockUnits + INWARD StockLedgers)
  app.post(
    '/api/v1/inventory/inward',
    { preHandler: [app.authenticate, requirePermission('INWARD_CREATE')] },
    async (request, reply) => {
      const parsed = inwardEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const hasSplitRolls = Array.isArray(d.rolls) && d.rolls.length > 0;
      const isNetOnly = (d.netKg ?? 0) > 0 && d.grossKg === 0 && d.coreKg === 0;

      if (!hasSplitRolls && !isNetOnly && d.grossKg <= d.coreKg) {
        return reply.status(400).send({ error: 'Gross Kg must be greater than Core Kg' });
      }

      const item = await prisma.item.findUnique({
        where: { id: d.itemId },
        include: { category: true },
      });
      if (!item || !item.isActive) {
        return reply.status(404).send({ error: 'Item not found or inactive' });
      }

      const attrs = (item.attributes ?? {}) as Record<string, unknown>;
      const gmsPerMtr = Number(attrs.gmsPerMtr || 0);
      const entryDate = d.entryDate ? new Date(d.entryDate) : new Date();
      const dateTag = entryDate.toISOString().slice(0, 10).replace(/-/g, '');
      const baseRand = Math.floor(1000 + Math.random() * 9000);

      const entriesToCreate = hasSplitRolls
        ? d.rolls!.map((r, idx) => {
            const w = resolveSplitUnitWeights(r);
            const computedMtr =
              r.mtr > 0
                ? Number(r.mtr.toFixed(2))
                : d.mtrMode === 'AUTO' && gmsPerMtr > 0
                  ? Number(((w.netKg * 1000) / gmsPerMtr).toFixed(2))
                  : 0;
            const customNo = r.rollNo?.trim().toUpperCase();
            const fallbackSingleNo = d.rolls!.length === 1 ? d.rollNo?.trim().toUpperCase() : '';
            const rollNo =
              customNo ||
              fallbackSingleNo ||
              `RL-${dateTag}-${baseRand}${d.rolls!.length > 1 ? `-${idx + 1}` : ''}`;
            return {
              rollNo: rollNo.slice(0, 75),
              grossKg: w.grossKg,
              coreKg: w.coreKg,
              netKg: w.netKg,
              mtr: computedMtr,
              nosCount: 1,
            };
          })
        : (() => {
            const netKg = isNetOnly
              ? Number(d.netKg!.toFixed(3))
              : Number((d.grossKg - d.coreKg).toFixed(3));
            const computedMtr =
              d.mtrMode === 'AUTO' && gmsPerMtr > 0
                ? Number(((netKg * 1000) / gmsPerMtr).toFixed(2))
                : d.mtr;
            const rollNo =
              d.rollNo?.trim().toUpperCase() || `RL-${dateTag}-${baseRand}`;
            return [
              {
                rollNo: rollNo.slice(0, 75),
                grossKg: isNetOnly ? netKg : d.grossKg,
                coreKg: isNetOnly ? 0 : d.coreKg,
                netKg,
                mtr: computedMtr,
                nosCount: d.nosCount,
              },
            ];
          })();

      const allRollNos = entriesToCreate.map((e) => e.rollNo);
      if (new Set(allRollNos).size !== allRollNos.length) {
        return reply.status(400).send({ error: 'Duplicate Roll / Lot No in bifurcated roll rows' });
      }
      const existingRoll = await prisma.stockUnit.findFirst({
        where: { rollNo: { in: allRollNos } },
        select: { rollNo: true },
      });
      if (existingRoll) {
        return reply.status(409).send({ error: `Roll / Lot No already exists: ${existingRoll.rollNo}` });
      }

      const allowRate = canUserViewRates(request.user);
      const safeRate = allowRate && d.ratePerKg != null ? d.ratePerKg : null;

      const result = await prisma.$transaction(async (tx) => {
        const itemTotalAgg = await tx.stockUnit.aggregate({
          where: { itemId: item.id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
          _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
        });

        let runningNet = Number(itemTotalAgg._sum.remainingNetKg ?? 0);
        let runningMtr = Number(itemTotalAgg._sum.remainingMtr ?? 0);
        let runningNos = Number(itemTotalAgg._sum.remainingNos ?? 0);

        const createdUnits = [];
        const createdLedgers = [];

        for (const entry of entriesToCreate) {
          runningNet = Number((runningNet + entry.netKg).toFixed(3));
          runningMtr = Number((runningMtr + entry.mtr).toFixed(2));
          runningNos += entry.nosCount;

          const unit = await tx.stockUnit.create({
            data: {
              rollNo: entry.rollNo,
              itemId: item.id,
              vendorId: d.vendorId ?? null,
              companyName: d.companyName || null,
              challanNo: d.challanNo || null,
              inwardDate: entryDate,
              grossKg: entry.grossKg,
              coreKg: entry.coreKg,
              initialNetKg: entry.netKg,
              remainingNetKg: entry.netKg,
              initialMtr: entry.mtr,
              remainingMtr: entry.mtr,
              initialNos: entry.nosCount,
              remainingNos: entry.nosCount,
              mtrMode: d.mtrMode,
              balanceRoll: d.balanceRoll,
              ratePerKg: safeRate,
              status: 'IN_STOCK',
              isOpening: false,
            },
            include: {
              item: { select: { id: true, skuCode: true, displayName: true } },
              vendor: { select: { id: true, name: true } },
            },
          });

          const ledger = await tx.stockLedger.create({
            data: {
              movementType: 'INWARD',
              entryDate,
              itemId: item.id,
              stockUnitId: unit.id,
              vendorId: d.vendorId ?? null,
              challanNo: d.challanNo || null,
              grossKg: entry.grossKg,
              coreKg: entry.coreKg,
              deltaNetKg: entry.netKg,
              closingNetKg: runningNet,
              deltaMtr: entry.mtr,
              closingMtr: runningMtr,
              deltaNos: entry.nosCount,
              closingNos: runningNos,
              balanceRoll: d.balanceRoll,
              ratePerKg: safeRate,
              remarks: d.remarks ?? null,
              createdById: request.user.userId,
            },
          });

          createdUnits.push(unit);
          createdLedgers.push(ledger);
        }

        return {
          unit: createdUnits[0],
          units: createdUnits,
          ledger: createdLedgers[0],
          count: createdUnits.length,
        };
      });

      const totalNet = Number(entriesToCreate.reduce((s, e) => s + e.netKg, 0).toFixed(3));
      const totalMtr = Number(entriesToCreate.reduce((s, e) => s + e.mtr, 0).toFixed(2));
      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'INWARD_CREATE',
        entityType: 'STOCK_UNIT',
        entityId: result.unit.id,
        after: {
          rollNo: result.count > 1 ? `${result.unit.rollNo} (+${result.count - 1} more)` : result.unit.rollNo,
          itemSku: item.skuCode,
          netKg: totalNet,
          mtr: totalMtr,
          rollCount: result.count,
        },
      });

      return reply.status(201).send(
        allowRate
          ? result
          : {
              unit: { ...result.unit, ratePerKg: null },
              units: result.units.map((u) => ({ ...u, ratePerKg: null })),
              ledger: { ...result.ledger, ratePerKg: null },
              count: result.count,
            }
      );
    }
  );

  // 4. Outward Issue (Dept / Job allocation across 1 or N rolls with PostgreSQL FOR UPDATE lock)
  app.post(
    '/api/v1/inventory/outward',
    { preHandler: [app.authenticate, requirePermission('OUTWARD_CREATE')] },
    async (request, reply) => {
      const parsed = outwardEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const lines =
        d.items && d.items.length > 0
          ? d.items
          : [
              {
                stockUnitId: d.stockUnitId!,
                issueKg: d.issueKg!,
                issueMtr: d.issueMtr,
                issueNos: d.issueNos,
                balanceRoll: d.balanceRoll,
              },
            ];

      const requestedIds = lines.map((l) => l.stockUnitId);
      if (new Set(requestedIds).size !== requestedIds.length) {
        return reply.status(400).send({ error: 'Duplicate roll selected in outward issue list.' });
      }

      const entryDate = d.entryDate ? new Date(d.entryDate) : new Date();

      const txResult = await prisma.$transaction(async (tx) => {
        const sortedIds = [...requestedIds].sort();
        // Deterministic row-level lock ordering prevents deadlocks across concurrent multi-roll issues
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            roll_no: string;
            item_id: string;
            remaining_net_kg: string;
            remaining_mtr: string;
            remaining_nos: number;
            status: string;
            rate_per_kg: string | null;
          }>
        >`
          SELECT id, roll_no, item_id, remaining_net_kg::text, remaining_mtr::text, remaining_nos, status::text, rate_per_kg::text
          FROM stock_units
          WHERE id IN (${Prisma.join(sortedIds)})
          ORDER BY id ASC
          FOR UPDATE
        `;

        const rowMap = new Map(lockedRows.map((r) => [r.id, r]));
        const validated = [];

        for (const line of lines) {
          const unit = rowMap.get(line.stockUnitId);
          if (!unit) {
            return { errorStatus: 404, errorMsg: 'Roll / Lot not found' as string };
          }
          if (unit.status === 'CONSUMED' || unit.status === 'REJECTED') {
            return {
              errorStatus: 409,
              errorMsg: `Roll ${unit.roll_no} is already ${unit.status}`,
            };
          }

          const remKg = Number(unit.remaining_net_kg);
          const remMtr = Number(unit.remaining_mtr);
          const remNos = Number(unit.remaining_nos);

          if (line.issueKg > remKg + 0.0001) {
            return {
              errorStatus: 409,
              errorMsg: `Insufficient stock on ${unit.roll_no}. Available: ${remKg} kg`,
            };
          }

          const newRemKg = Math.max(0, Number((remKg - line.issueKg).toFixed(3)));
          if (!line.balanceRoll && newRemKg > 0.001) {
            return {
              errorStatus: 400,
              errorMsg: `${unit.roll_no}: Balance Roll is set to NO — please issue full remaining ${remKg} kg (or toggle Balance Left = YES).`,
            };
          }

          const newRemMtr = Math.max(0, Number((remMtr - line.issueMtr).toFixed(2)));
          const newRemNos = Math.max(0, remNos - line.issueNos);
          const newStatus: 'CONSUMED' | 'PARTIAL' =
            newRemKg <= 0.0001 || !line.balanceRoll ? 'CONSUMED' : 'PARTIAL';

          validated.push({ unit, line, newRemKg, newRemMtr, newRemNos, newStatus });
        }

        const updatedUnits = [];
        const createdLedgers = [];

        for (const v of validated) {
          const updatedUnit = await tx.stockUnit.update({
            where: { id: v.unit.id },
            data: {
              remainingNetKg: v.newRemKg,
              remainingMtr: v.newRemMtr,
              remainingNos: v.newRemNos,
              balanceRoll: v.newStatus !== 'CONSUMED',
              status: v.newStatus,
            },
            include: {
              item: { select: { id: true, skuCode: true, displayName: true } },
            },
          });

          const itemTotalAgg = await tx.stockUnit.aggregate({
            where: { itemId: v.unit.item_id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
            _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
          });

          const ledger = await tx.stockLedger.create({
            data: {
              movementType: 'OUTWARD_ISSUE',
              entryDate,
              itemId: v.unit.item_id,
              stockUnitId: v.unit.id,
              departmentCode: d.departmentCode,
              jobName: d.jobName,
              usedIn: d.usedIn || null,
              deltaNetKg: -v.line.issueKg,
              closingNetKg: Number(itemTotalAgg._sum.remainingNetKg ?? 0),
              deltaMtr: -v.line.issueMtr,
              closingMtr: Number(itemTotalAgg._sum.remainingMtr ?? 0),
              deltaNos: -v.line.issueNos,
              closingNos: Number(itemTotalAgg._sum.remainingNos ?? 0),
              balanceRoll: v.newStatus !== 'CONSUMED',
              ratePerKg: v.unit.rate_per_kg ? Number(v.unit.rate_per_kg) : null,
              remarks: d.remarks ?? null,
              createdById: request.user.userId,
            },
          });

          updatedUnits.push(updatedUnit);
          createdLedgers.push(ledger);
        }

        return {
          updatedUnit: updatedUnits[0],
          updatedUnits,
          ledger: createdLedgers[0],
          ledgers: createdLedgers,
          count: updatedUnits.length,
        };
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      const totalIssuedKg = Number(lines.reduce((s, l) => s + l.issueKg, 0).toFixed(3));
      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'OUTWARD_ISSUE',
        entityType: 'STOCK_UNIT',
        entityId: txResult.updatedUnit.id,
        after: {
          rollNo:
            txResult.count > 1
              ? `${txResult.updatedUnit.rollNo} (+${txResult.count - 1} more)`
              : txResult.updatedUnit.rollNo,
          issuedKg: totalIssuedKg,
          rollCount: txResult.count,
          remainingKg: Number(txResult.updatedUnit.remainingNetKg),
          dept: d.departmentCode,
          jobName: d.jobName,
        },
      });

      return replyWithRateMask(reply, request.user, txResult);
    }
  );

  // 4b. Production Balance Roll Return (Internal Floor Return -> updates original Roll(s) or creates RET unit(s) + RETURN StockLedger)
  app.post(
    '/api/v1/inventory/return',
    { preHandler: [app.authenticate, requirePermission('INWARD_CREATE'), requireModule('STORE')] },
    async (request, reply) => {
      const parsed = balanceReturnEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const entryDate = d.entryDate ? new Date(d.entryDate) : new Date();
      const dateTag = entryDate.toISOString().slice(0, 10).replace(/-/g, '');

      const resolveReturnWeights = (line: { grossKg: number; coreKg: number; netKg?: number }) => {
        const netOnly = (line.netKg ?? 0) > 0 && line.grossKg === 0 && line.coreKg === 0;
        const netKg = Number((netOnly ? line.netKg! : line.grossKg - line.coreKg).toFixed(3));
        const grossKg = netOnly ? netKg : line.grossKg;
        const coreKg = netOnly ? 0 : line.coreKg;
        return { netKg, grossKg, coreKg };
      };

      const unitLines =
        d.items && d.items.length > 0
          ? d.items
          : d.stockUnitId
            ? [
                {
                  stockUnitId: d.stockUnitId,
                  grossKg: d.grossKg,
                  coreKg: d.coreKg,
                  netKg: d.netKg,
                  mtr: d.mtr,
                  nosCount: d.nosCount,
                },
              ]
            : null;

      if (unitLines) {
        const seenIds = new Set<string>();
        for (const line of unitLines) {
          if (seenIds.has(line.stockUnitId)) {
            return reply.status(400).send({ error: 'Duplicate roll selected in the same return batch.' });
          }
          seenIds.add(line.stockUnitId);
          const { netKg } = resolveReturnWeights(line);
          if (netKg <= 0) {
            return reply.status(400).send({ error: 'Return weight must be greater than Core Kg' });
          }
        }
      }

      const itemRolls = !unitLines
        ? d.rolls && d.rolls.length > 0
          ? d.rolls.map((r) => {
              const w = resolveSplitUnitWeights(r);
              return {
                rollNo: r.rollNo?.trim().toUpperCase() || undefined,
                netKg: w.netKg,
                grossKg: w.grossKg,
                coreKg: w.coreKg,
                mtr: Number((r.mtr ?? 0).toFixed(2)),
                nosCount: 1,
              };
            })
          : (() => {
              const { netKg, grossKg, coreKg } = resolveReturnWeights(d);
              return [
                {
                  rollNo: d.rollNo?.trim().toUpperCase() || undefined,
                  netKg,
                  grossKg,
                  coreKg,
                  mtr: Number((d.mtr ?? 0).toFixed(2)),
                  nosCount: Math.max(1, d.nosCount || 1),
                },
              ];
            })()
        : null;

      if (itemRolls) {
        for (const r of itemRolls) {
          if (r.netKg <= 0) {
            return reply.status(400).send({ error: 'Gross Kg must be greater than Core Kg' });
          }
        }
        const customRollNos = itemRolls.map((r) => r.rollNo).filter((v): v is string => Boolean(v));
        if (new Set(customRollNos).size !== customRollNos.length) {
          return reply.status(400).send({ error: 'Duplicate Roll / Lot No entered in return batch.' });
        }
      }

      const txResult = await prisma.$transaction(async (tx) => {
        const updatedUnits = [];
        const createdLedgers = [];
        let totalReturnedKg = 0;

        if (unitLines) {
          const sortedIds = [...unitLines.map((l) => l.stockUnitId)].sort();
          const lockedRows = await tx.$queryRaw<
            Array<{
              id: string;
              roll_no: string;
              item_id: string;
              initial_net_kg: string;
              remaining_net_kg: string;
              remaining_mtr: string;
              remaining_nos: number;
              rate_per_kg: string | null;
              status: string;
            }>
          >`SELECT id, roll_no, item_id, initial_net_kg::text, remaining_net_kg::text, remaining_mtr::text, remaining_nos, rate_per_kg::text, status::text
            FROM stock_units
            WHERE id IN (${Prisma.join(sortedIds)})
            ORDER BY id ASC
            FOR UPDATE`;

          const rowMap = new Map(lockedRows.map((r) => [r.id, r]));
          const itemIds = [...new Set(lockedRows.map((r) => r.item_id))];
          const items = itemIds.length
            ? await tx.item.findMany({ where: { id: { in: itemIds } } })
            : [];
          const itemMap = new Map(items.map((it) => [it.id, it]));

          const validated = [];
          for (const line of unitLines) {
            const unit = rowMap.get(line.stockUnitId);
            if (!unit) {
              return { errorStatus: 404, errorMsg: 'Original Roll / Lot not found' as string };
            }
            if (unit.status === 'REJECTED') {
              return {
                errorStatus: 409,
                errorMsg: `Roll ${unit.roll_no} is REJECTED and cannot accept returns`,
              };
            }

            const { netKg, grossKg, coreKg } = resolveReturnWeights(line);
            const initNet = Number(unit.initial_net_kg);
            const remNet = Number(unit.remaining_net_kg);
            const issuedNet = Math.max(0, Number((initNet - remNet).toFixed(3)));
            if (netKg > issuedNet + 0.001) {
              return {
                errorStatus: 409,
                errorMsg: `Return weight (${netKg} kg) exceeds issued weight (${issuedNet} kg) on roll ${unit.roll_no}.`,
              };
            }

            const item = itemMap.get(unit.item_id);
            const attrs = (item?.attributes ?? {}) as Record<string, unknown>;
            const gmsPerMtr = Number(attrs.gmsPerMtr || 0);
            let computedMtr = Number((line.mtr ?? 0).toFixed(2));
            if (d.mtrMode === 'AUTO' && gmsPerMtr > 0) {
              computedMtr = Number(((netKg * 1000) / gmsPerMtr).toFixed(2));
            }

            const newRemKg = Number((remNet + netKg).toFixed(3));
            const newRemMtr = Number((Number(unit.remaining_mtr) + computedMtr).toFixed(2));
            const prevNos = Number(unit.remaining_nos);
            const nextNos =
              unit.status === 'CONSUMED'
                ? Math.max(1, line.nosCount || 1)
                : Math.max(prevNos, line.nosCount || 1);
            const deltaNos = Math.max(0, nextNos - prevNos);
            const carriedRate = unit.rate_per_kg ? Number(unit.rate_per_kg) : null;

            validated.push({
              unit,
              netKg,
              grossKg,
              coreKg,
              computedMtr,
              newRemKg,
              newRemMtr,
              nextNos,
              deltaNos,
              carriedRate,
            });
          }

          for (const v of validated) {
            await tx.stockUnit.update({
              where: { id: v.unit.id },
              data: {
                remainingNetKg: v.newRemKg,
                remainingMtr: v.newRemMtr,
                remainingNos: v.nextNos,
                balanceRoll: true,
                status: 'PARTIAL',
              },
            });

            const updatedUnit = await tx.stockUnit.findUniqueOrThrow({
              where: { id: v.unit.id },
              include: {
                item: { select: { id: true, skuCode: true, displayName: true } },
              },
            });

            const itemTotalAgg = await tx.stockUnit.aggregate({
              where: { itemId: v.unit.item_id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
              _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
            });

            const ledger = await tx.stockLedger.create({
              data: {
                movementType: 'RETURN',
                entryDate,
                itemId: v.unit.item_id,
                stockUnitId: v.unit.id,
                vendorId: null,
                departmentCode: d.departmentCode,
                jobName: d.jobName,
                usedIn: 'PRODUCTION_BALANCE_RETURN',
                challanNo: d.jobName,
                grossKg: v.grossKg,
                coreKg: v.coreKg,
                deltaNetKg: v.netKg,
                closingNetKg: Number(itemTotalAgg._sum.remainingNetKg ?? v.newRemKg),
                deltaMtr: v.computedMtr,
                closingMtr: Number(itemTotalAgg._sum.remainingMtr ?? v.newRemMtr),
                deltaNos: v.deltaNos,
                closingNos: Number(itemTotalAgg._sum.remainingNos ?? v.nextNos),
                balanceRoll: true,
                ratePerKg: v.carriedRate,
                remarks: d.remarks ?? null,
                createdById: request.user.userId,
              },
            });

            updatedUnits.push(updatedUnit);
            createdLedgers.push(ledger);
            totalReturnedKg += v.netKg;
          }
        } else if (itemRolls) {
          const item = await tx.item.findUnique({ where: { id: d.itemId! } });
          if (!item || !item.isActive) {
            return { errorStatus: 404, errorMsg: 'Item not found or inactive' as string };
          }
          const attrs = (item.attributes ?? {}) as Record<string, unknown>;
          const gmsPerMtr = Number(attrs.gmsPerMtr || 0);

          const customRollNos = itemRolls.map((r) => r.rollNo).filter((v): v is string => Boolean(v));
          if (customRollNos.length > 0) {
            const existingRoll = await tx.stockUnit.findFirst({
              where: { rollNo: { in: customRollNos } },
              select: { rollNo: true },
            });
            if (existingRoll) {
              return { errorStatus: 409, errorMsg: `Roll / Lot No already exists: ${existingRoll.rollNo}` };
            }
          }

          const latestRatedUnit = await tx.stockUnit.findFirst({
            where: { itemId: item.id, ratePerKg: { not: null } },
            orderBy: { inwardDate: 'desc' },
            select: { ratePerKg: true },
          });
          const carriedRate = latestRatedUnit?.ratePerKg ? Number(latestRatedUnit.ratePerKg) : null;

          const usedAutoNos = new Set<string>(customRollNos);
          const randBatchTag = Math.floor(1000 + Math.random() * 9000);

          for (let idx = 0; idx < itemRolls.length; idx += 1) {
            const r = itemRolls[idx];
            let rollNo = r.rollNo;
            if (!rollNo) {
              rollNo =
                itemRolls.length > 1
                  ? `RET-${dateTag}-${randBatchTag}-${idx + 1}`
                  : `RET-${dateTag}-${randBatchTag}`;
              while (usedAutoNos.has(rollNo)) {
                rollNo = `RET-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}-${idx + 1}`;
              }
              const dbCollision = await tx.stockUnit.findUnique({ where: { rollNo } });
              if (dbCollision) {
                rollNo = `RET-${dateTag}-${Math.floor(10000 + Math.random() * 89999)}-${idx + 1}`;
              }
              usedAutoNos.add(rollNo);
            }

            let computedMtr = r.mtr;
            if (d.mtrMode === 'AUTO' && gmsPerMtr > 0) {
              computedMtr = Number(((r.netKg * 1000) / gmsPerMtr).toFixed(2));
            }

            const createdUnit = await tx.stockUnit.create({
              data: {
                rollNo,
                itemId: item.id,
                vendorId: null,
                companyName: `RETURN: ${d.departmentCode}`,
                challanNo: d.jobName,
                inwardDate: entryDate,
                grossKg: r.grossKg,
                coreKg: r.coreKg,
                initialNetKg: r.netKg,
                remainingNetKg: r.netKg,
                initialMtr: computedMtr,
                remainingMtr: computedMtr,
                initialNos: r.nosCount,
                remainingNos: r.nosCount,
                mtrMode: d.mtrMode,
                balanceRoll: true,
                ratePerKg: carriedRate,
                status: 'PARTIAL',
                isOpening: false,
              },
              include: {
                item: { select: { id: true, skuCode: true, displayName: true } },
              },
            });

            const itemTotalAgg = await tx.stockUnit.aggregate({
              where: { itemId: item.id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
              _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
            });

            const ledger = await tx.stockLedger.create({
              data: {
                movementType: 'RETURN',
                entryDate,
                itemId: item.id,
                stockUnitId: createdUnit.id,
                vendorId: null,
                departmentCode: d.departmentCode,
                jobName: d.jobName,
                usedIn: 'PRODUCTION_BALANCE_RETURN',
                challanNo: d.jobName,
                grossKg: r.grossKg,
                coreKg: r.coreKg,
                deltaNetKg: r.netKg,
                closingNetKg: Number(itemTotalAgg._sum.remainingNetKg ?? r.netKg),
                deltaMtr: computedMtr,
                closingMtr: Number(itemTotalAgg._sum.remainingMtr ?? computedMtr),
                deltaNos: r.nosCount,
                closingNos: Number(itemTotalAgg._sum.remainingNos ?? r.nosCount),
                balanceRoll: true,
                ratePerKg: carriedRate,
                remarks: d.remarks ?? null,
                createdById: request.user.userId,
              },
            });

            updatedUnits.push(createdUnit);
            createdLedgers.push(ledger);
            totalReturnedKg += r.netKg;
          }
        }

        return {
          updatedUnit: updatedUnits[0],
          updatedUnits,
          ledger: createdLedgers[0],
          ledgers: createdLedgers,
          totalReturnedKg: Number(totalReturnedKg.toFixed(3)),
        };
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'PRODUCTION_BALANCE_RETURN',
        entityType: 'STOCK_UNIT',
        entityId: txResult.updatedUnit.id,
        after: {
          count: txResult.updatedUnits.length,
          rollNos: txResult.updatedUnits.map((u) => u.rollNo),
          returnedKg: txResult.totalReturnedKg,
          remainingKg: Number(txResult.updatedUnit.remainingNetKg),
          dept: d.departmentCode,
          jobName: d.jobName,
        },
      });

      return replyWithRateMask(reply, request.user, {
        updatedUnit: txResult.updatedUnit,
        updatedUnits: txResult.updatedUnits,
        ledger: txResult.ledger,
        ledgers: txResult.ledgers,
        count: txResult.updatedUnits.length,
      });
    }
  );

  // 5. Movement Ledger History
  app.get(
    '/api/v1/inventory/ledger',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule('STORE')] },
    async (request, reply) => {
      const { movementType, categoryCode, departmentCode, from, to, q, limit } = request.query as {
        movementType?:
          | 'OPENING'
          | 'INWARD'
          | 'OUTWARD_ISSUE'
          | 'RETURN'
          | 'ADJUSTMENT'
          | 'PRODUCTION_CONSUME'
          | 'PRODUCTION_OUTPUT'
          | 'WASTAGE';
        categoryCode?: string;
        departmentCode?: string;
        from?: string;
        to?: string;
        q?: string;
        limit?: string;
      };

      const { fromDate, toDate } = parseIsoDateRange(from, to);
      const entryDateFilter =
        fromDate || toDate
          ? {
              entryDate: {
                ...(fromDate ? { gte: fromDate } : {}),
                ...(toDate ? { lte: toDate } : {}),
              },
            }
          : {};

      const take = Math.min(Number(limit ?? 150) || 150, 2000);
      const search = q?.trim();

      const entries = await prisma.stockLedger.findMany({
        where: {
          ...(movementType ? { movementType } : {}),
          ...(departmentCode && departmentCode !== 'ALL'
            ? { departmentCode: departmentCode as never }
            : {}),
          ...(categoryCode && categoryCode !== 'ALL'
            ? { item: { category: { code: categoryCode } } }
            : {}),
          ...entryDateFilter,
          ...(search
            ? {
                OR: [
                  { jobName: { contains: search, mode: 'insensitive' } },
                  { usedIn: { contains: search, mode: 'insensitive' } },
                  { challanNo: { contains: search, mode: 'insensitive' } },
                  { stockUnit: { rollNo: { contains: search, mode: 'insensitive' } } },
                  { item: { displayName: { contains: search, mode: 'insensitive' } } },
                  { item: { skuCode: { contains: search, mode: 'insensitive' } } },
                  { item: { poItems: { some: { descriptionOverride: { contains: search, mode: 'insensitive' } } } } },
                  { stockUnit: { poReceipts: { some: { poItem: { descriptionOverride: { contains: search, mode: 'insensitive' } } } } } },
                ],
              }
            : {}),
        },
        include: {
          item: {
            select: {
              skuCode: true,
              displayName: true,
              aliases: true,
              attributes: true,
              category: { select: { code: true, name: true } },
            },
          },
          stockUnit: {
            select: {
              rollNo: true,
              status: true,
              inwardDocument: {
                select: {
                  id: true,
                  invoiceNumber: true,
                  fileName: true,
                  mimeType: true,
                },
              },
              poReceipts: {
                select: {
                  invoiceDetail: true,
                  po: { select: { poNumber: true } },
                  poItem: { select: { descriptionOverride: true } },
                },
                take: 1,
              },
            },
          },
          vendor: { select: { name: true } },
          createdBy: { select: { empCode: true, name: true } },
        },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        take,
      });

      return replyWithRateMask(reply, request.user, { entries });
    }
  );

  // 5b. Delete a Movement Ledger entry & reverse StockUnit / OpeningStock / running closing balances
  app.delete(
    '/api/v1/inventory/ledger/:id',
    { preHandler: [app.authenticate, requirePermission('STOCK_ADJUST'), requireModule('STORE')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        return reply.status(400).send({ error: 'Invalid ledger entry ID' });
      }

      const res = await deleteStockLedgerEntry({
        prismaClient: prisma,
        ledgerId: id,
        userTier: request.user.tier,
        userId: request.user.userId,
      });

      if ('errorStatus' in res) {
        return reply.status(res.errorStatus).send({ error: res.errorMsg });
      }
      return reply.send(res);
    }
  );

  // 6. Daily / Monthly / Yearly Stock Report (Opening -> Inward -> Outward -> Closing)
  app.get(
    '/api/v1/inventory/reports',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule(['STORE', 'OVERVIEW'])] },
    async (request, reply) => {
      const q = request.query as {
        periodType?: string;
        date?: string;
        month?: string;
        year?: string;
        yearMode?: string;
        from?: string;
        to?: string;
        categoryCode?: string;
        group?: string;
        q?: string;
        scope?: string;
        valuationType?: string;
        valuationFromDate?: string;
      };

      const resolved = resolveReportPeriod({
        periodType: q.periodType,
        date: q.date,
        month: q.month,
        year: q.year,
        yearMode: q.yearMode,
        from: q.from,
        to: q.to,
      });
      if (!resolved.ok) {
        return reply.status(400).send({ error: resolved.error });
      }

      const scope =
        q.scope === 'WITH_STOCK_OR_ACTIVITY' || q.scope === 'MOVEMENTS_ONLY'
          ? q.scope
          : 'ALL';

      const parsedValType = q.valuationType ? valuationTypeSchema.safeParse(q.valuationType) : null;
      const report = await generateStockReport({
        period: resolved.value,
        categoryCode: q.categoryCode,
        group: q.group,
        q: q.q,
        scope,
        allowRates: canUserViewRates(request.user),
        valuationType: parsedValType?.success ? parsedValType.data : 'LATEST_PURCHASE_PRICE',
        valuationFromDate:
          q.valuationFromDate && /^\d{4}-\d{2}-\d{2}$/.test(q.valuationFromDate)
            ? q.valuationFromDate
            : undefined,
      });

      return reply.send(report);
    }
  );
}
