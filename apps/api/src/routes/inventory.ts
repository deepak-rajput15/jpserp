import type { FastifyInstance } from 'fastify';
import {
  balanceReturnEntrySchema,
  canUserViewRates,
  inwardEntrySchema,
  outwardEntrySchema,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { generateStockReport, resolveReportPeriod } from '../lib/stockReport.js';
import { replyWithRateMask, requireModule, requirePermission } from '../plugins/auth.js';

export async function inventoryRoutes(app: FastifyInstance) {
  // 1. Live Stock Summary Matrix across items (Opening + Inward - Outward = Current Closing)
  app.get(
    '/api/v1/inventory/stock',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule('STORE')] },
    async (request, reply) => {
      const { categoryCode, group, q, onlyWithStock } = request.query as {
        categoryCode?: string;
        group?: string;
        q?: string;
        onlyWithStock?: string;
      };

      const rows = await prisma.$queryRaw<
        Array<{
          item_id: string;
          sku_code: string;
          display_name: string;
          aliases: string[];
          po_descriptions: string[];
          base_uom: string;
          secondary_uom: string | null;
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
          i.min_stock_alert::text,
          c.code AS category_code,
          c.name AS category_name,
          c.group::text AS category_group,
          c.key_number,
          COALESCE(os.net_kg, 0)::text AS opening_net_kg,
          COALESCE((
            SELECT SUM(sl.delta_net_kg) FROM stock_ledgers sl
            WHERE sl.item_id = i.id AND sl.movement_type = 'INWARD'
          ), 0)::text AS inward_net_kg,
          COALESCE((
            SELECT SUM(sl.delta_net_kg) FROM stock_ledgers sl
            WHERE sl.item_id = i.id AND sl.movement_type = 'RETURN'
          ), 0)::text AS return_net_kg,
          COALESCE((
            SELECT SUM(ABS(sl.delta_net_kg)) FROM stock_ledgers sl
            WHERE sl.item_id = i.id AND sl.movement_type = 'OUTWARD_ISSUE'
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

      return reply.send({ stock: filtered });
    }
  );

  // 2. Active & Historical Roll / Drum / Lot Units
  app.get(
    '/api/v1/inventory/units',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule(['STORE', 'PRODUCTION', 'DISPATCH'])] },
    async (request, reply) => {
      const { categoryCode, itemId, status, q, limit } = request.query as {
        categoryCode?: string;
        itemId?: string;
        status?: 'ACTIVE' | 'ALL' | 'IN_STOCK' | 'PARTIAL' | 'CONSUMED';
        q?: string;
        limit?: string;
      };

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

      return replyWithRateMask(reply, request.user, { units });
    }
  );

  // 3. Inward Entry (GRN -> creates StockUnit + appends INWARD StockLedger)
  app.post(
    '/api/v1/inventory/inward',
    { preHandler: [app.authenticate, requirePermission('INWARD_CREATE')] },
    async (request, reply) => {
      const parsed = inwardEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      if (d.grossKg <= d.coreKg) {
        return reply.status(400).send({ error: 'Gross Kg must be greater than Core Kg' });
      }

      const item = await prisma.item.findUnique({
        where: { id: d.itemId },
        include: { category: true },
      });
      if (!item || !item.isActive) {
        return reply.status(404).send({ error: 'Item not found or inactive' });
      }

      const netKg = Number((d.grossKg - d.coreKg).toFixed(3));
      const attrs = (item.attributes ?? {}) as Record<string, unknown>;
      const gmsPerMtr = Number(attrs.gmsPerMtr || 0);
      let computedMtr = d.mtr;
      if (d.mtrMode === 'AUTO' && gmsPerMtr > 0) {
        computedMtr = Number(((netKg * 1000) / gmsPerMtr).toFixed(2));
      }

      const entryDate = d.entryDate ? new Date(d.entryDate) : new Date();
      const dateTag = entryDate.toISOString().slice(0, 10).replace(/-/g, '');
      const rollNo =
        d.rollNo?.trim().toUpperCase() ||
        `RL-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}`;

      const existingRoll = await prisma.stockUnit.findUnique({ where: { rollNo } });
      if (existingRoll) {
        return reply.status(409).send({ error: `Roll / Lot No already exists: ${rollNo}` });
      }

      const allowRate = canUserViewRates(request.user);
      const safeRate = allowRate && d.ratePerKg != null ? d.ratePerKg : null;

      const result = await prisma.$transaction(async (tx) => {
        const unit = await tx.stockUnit.create({
          data: {
            rollNo,
            itemId: item.id,
            vendorId: d.vendorId ?? null,
            companyName: d.companyName || null,
            challanNo: d.challanNo || null,
            inwardDate: entryDate,
            grossKg: d.grossKg,
            coreKg: d.coreKg,
            initialNetKg: netKg,
            remainingNetKg: netKg,
            initialMtr: computedMtr,
            remainingMtr: computedMtr,
            initialNos: d.nosCount,
            remainingNos: d.nosCount,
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

        const itemTotalAgg = await tx.stockUnit.aggregate({
          where: { itemId: item.id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
          _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
        });

        const ledger = await tx.stockLedger.create({
          data: {
            movementType: 'INWARD',
            entryDate,
            itemId: item.id,
            stockUnitId: unit.id,
            vendorId: d.vendorId ?? null,
            challanNo: d.challanNo || null,
            grossKg: d.grossKg,
            coreKg: d.coreKg,
            deltaNetKg: netKg,
            closingNetKg: Number(itemTotalAgg._sum.remainingNetKg ?? netKg),
            deltaMtr: computedMtr,
            closingMtr: Number(itemTotalAgg._sum.remainingMtr ?? computedMtr),
            deltaNos: d.nosCount,
            closingNos: Number(itemTotalAgg._sum.remainingNos ?? d.nosCount),
            balanceRoll: d.balanceRoll,
            ratePerKg: safeRate,
            remarks: d.remarks ?? null,
            createdById: request.user.userId,
          },
        });

        return { unit, ledger };
      });

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'INWARD_CREATE',
        entityType: 'STOCK_UNIT',
        entityId: result.unit.id,
        after: { rollNo: result.unit.rollNo, itemSku: item.skuCode, netKg, mtr: computedMtr },
      });

      return reply.status(201).send(
        allowRate
          ? result
          : {
              unit: { ...result.unit, ratePerKg: null },
              ledger: { ...result.ledger, ratePerKg: null },
            }
      );
    }
  );

  // 4. Outward Issue (Dept / Job allocation with PostgreSQL SELECT ... FOR UPDATE lock)
  app.post(
    '/api/v1/inventory/outward',
    { preHandler: [app.authenticate, requirePermission('OUTWARD_CREATE')] },
    async (request, reply) => {
      const parsed = outwardEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;
      const entryDate = d.entryDate ? new Date(d.entryDate) : new Date();

      const txResult = await prisma.$transaction(async (tx) => {
        // Row-level lock prevents two storekeepers from issuing the same roll concurrently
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
          WHERE id = ${d.stockUnitId}
          FOR UPDATE
        `;

        if (lockedRows.length === 0) {
          return { errorStatus: 404, errorMsg: 'Roll / Lot not found' as string };
        }

        const unit = lockedRows[0];
        if (unit.status === 'CONSUMED' || unit.status === 'REJECTED') {
          return {
            errorStatus: 409,
            errorMsg: `Roll ${unit.roll_no} is already ${unit.status}`,
          };
        }

        const remKg = Number(unit.remaining_net_kg);
        const remMtr = Number(unit.remaining_mtr);
        const remNos = Number(unit.remaining_nos);

        if (d.issueKg > remKg + 0.0001) {
          return {
            errorStatus: 409,
            errorMsg: `Insufficient stock on ${unit.roll_no}. Available: ${remKg} kg`,
          };
        }

        const newRemKg = Math.max(0, Number((remKg - d.issueKg).toFixed(3)));
        if (!d.balanceRoll && newRemKg > 0.001) {
          return {
            errorStatus: 400,
            errorMsg: `Balance Roll is set to NO — please issue full remaining ${remKg} kg (or toggle Balance Roll = YES).`,
          };
        }

        const newRemMtr = Math.max(0, Number((remMtr - d.issueMtr).toFixed(2)));
        const newRemNos = Math.max(0, remNos - d.issueNos);
        const newStatus = newRemKg <= 0.0001 || !d.balanceRoll ? 'CONSUMED' : 'PARTIAL';

        const updatedUnit = await tx.stockUnit.update({
          where: { id: unit.id },
          data: {
            remainingNetKg: newRemKg,
            remainingMtr: newRemMtr,
            remainingNos: newRemNos,
            balanceRoll: newStatus !== 'CONSUMED',
            status: newStatus,
          },
          include: {
            item: { select: { id: true, skuCode: true, displayName: true } },
          },
        });

        const itemTotalAgg = await tx.stockUnit.aggregate({
          where: { itemId: unit.item_id, status: { in: ['IN_STOCK', 'PARTIAL'] } },
          _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
        });

        const ledger = await tx.stockLedger.create({
          data: {
            movementType: 'OUTWARD_ISSUE',
            entryDate,
            itemId: unit.item_id,
            stockUnitId: unit.id,
            departmentCode: d.departmentCode,
            jobName: d.jobName,
            usedIn: d.usedIn || null,
            deltaNetKg: -d.issueKg,
            closingNetKg: Number(itemTotalAgg._sum.remainingNetKg ?? 0),
            deltaMtr: -d.issueMtr,
            closingMtr: Number(itemTotalAgg._sum.remainingMtr ?? 0),
            deltaNos: -d.issueNos,
            closingNos: Number(itemTotalAgg._sum.remainingNos ?? 0),
            balanceRoll: newStatus !== 'CONSUMED',
            ratePerKg: unit.rate_per_kg ? Number(unit.rate_per_kg) : null,
            remarks: d.remarks ?? null,
            createdById: request.user.userId,
          },
        });

        return { updatedUnit, ledger };
      });

      if ('errorStatus' in txResult) {
        return reply.status(txResult.errorStatus as number).send({ error: txResult.errorMsg });
      }

      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'OUTWARD_ISSUE',
        entityType: 'STOCK_UNIT',
        entityId: txResult.updatedUnit.id,
        after: {
          rollNo: txResult.updatedUnit.rollNo,
          issuedKg: d.issueKg,
          remainingKg: Number(txResult.updatedUnit.remainingNetKg),
          dept: d.departmentCode,
          jobName: d.jobName,
        },
      });

      return replyWithRateMask(reply, request.user, txResult);
    }
  );

  // 4b. Production Balance Roll Return (Internal Floor Return -> updates original Roll or creates RET unit + RETURN StockLedger)
  app.post(
    '/api/v1/inventory/return',
    { preHandler: [app.authenticate, requirePermission('INWARD_CREATE'), requireModule('STORE')] },
    async (request, reply) => {
      const parsed = balanceReturnEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
      }
      const d = parsed.data;

      if (d.grossKg <= d.coreKg) {
        return reply.status(400).send({ error: 'Gross Kg must be greater than Core Kg' });
      }

      const netKg = Number((d.grossKg - d.coreKg).toFixed(3));
      const entryDate = d.entryDate ? new Date(d.entryDate) : new Date();
      const dateTag = entryDate.toISOString().slice(0, 10).replace(/-/g, '');

      const txResult = await prisma.$transaction(async (tx) => {
        let targetUnitId: string;
        let targetItemId: string;
        let computedMtr = d.mtr;
        let carriedRate: number | null = null;
        let deltaNos = Math.max(1, d.nosCount || 1);

        if (d.stockUnitId) {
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
            FROM stock_units WHERE id = ${d.stockUnitId} FOR UPDATE`;

          if (lockedRows.length === 0) {
            return { errorStatus: 404, errorMsg: 'Original Roll / Lot not found' as string };
          }
          const unit = lockedRows[0];
          if (unit.status === 'REJECTED') {
            return { errorStatus: 409, errorMsg: `Roll ${unit.roll_no} is REJECTED and cannot accept returns` };
          }

          const initNet = Number(unit.initial_net_kg);
          const remNet = Number(unit.remaining_net_kg);
          const issuedNet = Math.max(0, Number((initNet - remNet).toFixed(3)));
          if (netKg > issuedNet + 0.001) {
            return {
              errorStatus: 409,
              errorMsg: `Return weight (${netKg} kg) exceeds issued weight (${issuedNet} kg) on roll ${unit.roll_no}.`,
            };
          }

          const item = await tx.item.findUnique({ where: { id: unit.item_id } });
          const attrs = (item?.attributes ?? {}) as Record<string, unknown>;
          const gmsPerMtr = Number(attrs.gmsPerMtr || 0);
          if (d.mtrMode === 'AUTO' && gmsPerMtr > 0) {
            computedMtr = Number(((netKg * 1000) / gmsPerMtr).toFixed(2));
          }

          const newRemKg = Number((remNet + netKg).toFixed(3));
          const newRemMtr = Number((Number(unit.remaining_mtr) + computedMtr).toFixed(2));
          const prevNos = Number(unit.remaining_nos);
          const nextNos =
            unit.status === 'CONSUMED'
              ? Math.max(1, d.nosCount || 1)
              : Math.max(prevNos, d.nosCount || 1);
          deltaNos = Math.max(0, nextNos - prevNos);
          carriedRate = unit.rate_per_kg ? Number(unit.rate_per_kg) : null;

          await tx.stockUnit.update({
            where: { id: unit.id },
            data: {
              remainingNetKg: newRemKg,
              remainingMtr: newRemMtr,
              remainingNos: nextNos,
              balanceRoll: true,
              status: 'PARTIAL',
            },
          });

          targetUnitId = unit.id;
          targetItemId = unit.item_id;
        } else {
          const item = await tx.item.findUnique({ where: { id: d.itemId! } });
          if (!item || !item.isActive) {
            return { errorStatus: 404, errorMsg: 'Item not found or inactive' as string };
          }
          const attrs = (item.attributes ?? {}) as Record<string, unknown>;
          const gmsPerMtr = Number(attrs.gmsPerMtr || 0);
          if (d.mtrMode === 'AUTO' && gmsPerMtr > 0) {
            computedMtr = Number(((netKg * 1000) / gmsPerMtr).toFixed(2));
          }

          const rollNo =
            d.rollNo?.trim().toUpperCase() ||
            `RET-${dateTag}-${Math.floor(1000 + Math.random() * 9000)}`;
          const existingRoll = await tx.stockUnit.findUnique({ where: { rollNo } });
          if (existingRoll) {
            return { errorStatus: 409, errorMsg: `Roll / Lot No already exists: ${rollNo}` };
          }

          const latestRatedUnit = await tx.stockUnit.findFirst({
            where: { itemId: item.id, ratePerKg: { not: null } },
            orderBy: { inwardDate: 'desc' },
            select: { ratePerKg: true },
          });
          carriedRate = latestRatedUnit?.ratePerKg ? Number(latestRatedUnit.ratePerKg) : null;

          const createdUnit = await tx.stockUnit.create({
            data: {
              rollNo,
              itemId: item.id,
              vendorId: null,
              companyName: `RETURN: ${d.departmentCode}`,
              challanNo: d.jobName,
              inwardDate: entryDate,
              grossKg: d.grossKg,
              coreKg: d.coreKg,
              initialNetKg: netKg,
              remainingNetKg: netKg,
              initialMtr: computedMtr,
              remainingMtr: computedMtr,
              initialNos: deltaNos,
              remainingNos: deltaNos,
              mtrMode: d.mtrMode,
              balanceRoll: true,
              ratePerKg: carriedRate,
              status: 'PARTIAL',
              isOpening: false,
            },
          });

          targetUnitId = createdUnit.id;
          targetItemId = item.id;
        }

        const updatedUnit = await tx.stockUnit.findUniqueOrThrow({
          where: { id: targetUnitId },
          include: {
            item: { select: { id: true, skuCode: true, displayName: true } },
          },
        });

        const itemTotalAgg = await tx.stockUnit.aggregate({
          where: { itemId: targetItemId, status: { in: ['IN_STOCK', 'PARTIAL'] } },
          _sum: { remainingNetKg: true, remainingMtr: true, remainingNos: true },
        });

        const ledger = await tx.stockLedger.create({
          data: {
            movementType: 'RETURN',
            entryDate,
            itemId: targetItemId,
            stockUnitId: targetUnitId,
            vendorId: null,
            departmentCode: d.departmentCode,
            jobName: d.jobName,
            usedIn: 'PRODUCTION_BALANCE_RETURN',
            challanNo: d.jobName,
            grossKg: d.grossKg,
            coreKg: d.coreKg,
            deltaNetKg: netKg,
            closingNetKg: Number(itemTotalAgg._sum.remainingNetKg ?? netKg),
            deltaMtr: computedMtr,
            closingMtr: Number(itemTotalAgg._sum.remainingMtr ?? computedMtr),
            deltaNos,
            closingNos: Number(itemTotalAgg._sum.remainingNos ?? deltaNos),
            balanceRoll: true,
            ratePerKg: carriedRate,
            remarks: d.remarks ?? null,
            createdById: request.user.userId,
          },
        });

        return { updatedUnit, ledger };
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
          rollNo: txResult.updatedUnit.rollNo,
          returnedKg: netKg,
          remainingKg: Number(txResult.updatedUnit.remainingNetKg),
          dept: d.departmentCode,
          jobName: d.jobName,
        },
      });

      return replyWithRateMask(reply, request.user, txResult);
    }
  );

  // 5. Movement Ledger History
  app.get(
    '/api/v1/inventory/ledger',
    { preHandler: [app.authenticate, requirePermission('INVENTORY_READ'), requireModule('STORE')] },
    async (request, reply) => {
      const { movementType, categoryCode, departmentCode, q, limit } = request.query as {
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
        q?: string;
        limit?: string;
      };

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
              category: { select: { code: true, name: true } },
            },
          },
          stockUnit: {
            select: {
              rollNo: true,
              status: true,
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

      const report = await generateStockReport({
        period: resolved.value,
        categoryCode: q.categoryCode,
        group: q.group,
        q: q.q,
        scope,
        allowRates: canUserViewRates(request.user),
      });

      return reply.send(report);
    }
  );
}
