import type { FastifyInstance } from 'fastify';
import {
  canUserViewRates,
  computeBagBomMetrics,
  computeBoppScheduleMetrics,
  roundN,
  updateBagWipOverrideSchema,
  updateBagWipStagesSchema,
  updateFabricPlanSchema,
  upsertBagBomSchema,
  upsertBoppScheduleSchema,
  validateBagManualOverride,
} from '@jps/shared';
import { prisma } from '../lib/prisma.js';
import { recordAuditLog } from '../lib/audit.js';
import { buildWipPlannerSnapshot, upsertBagBomSpecTx } from '../lib/wipEngine.js';
import { replyWithRateMask, requireAnyPermission, requireModule } from '../plugins/auth.js';

export async function wipPlanningRoutes(app: FastifyInstance) {
  const readGuard = [
    app.authenticate,
    requireModule(['OVERVIEW', 'PRODUCTION', 'DISPATCH']),
    requireAnyPermission('OVERVIEW_VIEW', 'PRODUCTION_READ', 'BAG_READ', 'CUSTOMER_PO_READ'),
  ];

  const writeGuard = [
    app.authenticate,
    requireModule(['OVERVIEW', 'PRODUCTION', 'DISPATCH']),
    requireAnyPermission('PRODUCTION_CREATE', 'BAG_CONVERT', 'PRODUCTION_VERIFY'),
  ];

  // 1. Photo-aligned WIP <-> FG Chain Overview + Key KPIs
  app.get('/api/v1/wip/overview', { preHandler: readGuard }, async (_request, reply) => {
    const snap = await buildWipPlannerSnapshot(prisma);

    const activeOrderRows = snap.bagRows.filter((r) => r.cascade.effectiveTargetPcs > 0);
    const manualOverrideBagCount = snap.bagRows.filter((r) => r.override.isManualOverride).length;
    const manualOverrideFabCount = snap.fabricRows.filter((r) => r.override.isManualOverride).length;

    const totalOrderBalPcs = snap.bagRows.reduce((s, r) => s + r.cascade.effectiveTargetPcs, 0);
    const totalAutoOrderPcs = snap.bagRows.reduce((s, r) => s + r.cascade.autoOrderBalPcs, 0);
    const totalWipAndReadyPcs = snap.bagRows.reduce((s, r) => s + r.cascade.totalWipAndReadyNos, 0);
    const totalMakePetKg = roundN(snap.bagRows.reduce((s, r) => s + r.cascade.makePetKg, 0), 2);
    const totalMakeMpetKg = roundN(snap.bagRows.reduce((s, r) => s + r.cascade.makeMpetKg, 0), 2);
    const totalMakeFabMtr = roundN(snap.bagRows.reduce((s, r) => s + r.cascade.makeFabMtr, 0), 2);
    const totalFabricToMakeMtr = roundN(snap.fabricRows.reduce((s, r) => s + r.computed.toMakeMtr, 0), 2);

    return reply.send({
      kpis: {
        totalBomSpecs: snap.bagRows.length,
        activeOrderRows: activeOrderRows.length,
        totalAutoOrderPcs,
        totalOrderBalPcs,
        totalWipAndReadyPcs,
        totalMakePetKg,
        totalMakeMpetKg,
        totalMakeFabMtr,
        totalFabricToMakeMtr,
        manualOverrideBagCount,
        manualOverrideFabCount,
      },
      chains: snap.chainOverview,
      secondaryKeys: snap.secondaryOverview,
      rmPools: snap.rmPools,
    });
  });

  // 2. NEW WIP Orders & Stage Cascade Matrix (FORTUNE / KB / DAAWAT / MISC / TO DO)
  app.get('/api/v1/wip/orders-matrix', { preHandler: readGuard }, async (request, reply) => {
    const { brandGroup, fgCategoryCode, filterMode, q, limit } = request.query as {
      brandGroup?: string;
      fgCategoryCode?: string;
      filterMode?: 'ALL' | 'ACTIVE_ORDERS' | 'TO_DO' | 'WITH_STOCK' | 'MANUAL_OVERRIDES';
      q?: string;
      limit?: string;
    };

    const snap = await buildWipPlannerSnapshot(prisma);
    let rows = snap.bagRows;

    if (brandGroup && brandGroup !== 'ALL') {
      rows = rows.filter((r) => r.brandGroup === brandGroup.toUpperCase());
    }
    if (fgCategoryCode && fgCategoryCode !== 'ALL') {
      rows = rows.filter((r) => r.categoryCode === fgCategoryCode);
    }

    const mode = filterMode || 'ACTIVE_ORDERS';
    if (mode === 'ACTIVE_ORDERS') {
      rows = rows.filter((r) => r.cascade.effectiveTargetPcs > 0 || r.cascade.totalWipAndReadyNos > 0);
    } else if (mode === 'TO_DO') {
      rows = rows.filter(
        (r) => r.cascade.makePrintMtr > 0 || r.cascade.makeMpetKg > 0 || r.cascade.makeFabMtr > 0
      );
    } else if (mode === 'WITH_STOCK') {
      rows = rows.filter((r) => r.cascade.totalWipAndReadyNos > 0);
    } else if (mode === 'MANUAL_OVERRIDES') {
      rows = rows.filter((r) => r.override.isManualOverride);
    }

    if (q && q.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.displayName.toLowerCase().includes(needle) ||
          r.skuCode.toLowerCase().includes(needle) ||
          (r.buyerItemCode || '').toLowerCase().includes(needle) ||
          (r.partyName || '').toLowerCase().includes(needle) ||
          (r.unlamFabricName || '').toLowerCase().includes(needle)
      );
    }

    const totals = rows.reduce(
      (acc, r) => {
        acc.autoOrderBalPcs += r.cascade.autoOrderBalPcs;
        acc.effectiveTargetPcs += r.cascade.effectiveTargetPcs;
        acc.totalWipAndReadyNos += r.cascade.totalWipAndReadyNos;
        acc.readyFgPcs += r.cascade.readyFgPcs;
        acc.wipPntKg += r.wipRaw.wipPntKg;
        acc.wipMetPetKg += r.wipRaw.wipMetPetKg;
        acc.wipLamMtr += r.wipRaw.wipLamMtr;
        acc.makePetKg += r.cascade.makePetKg;
        acc.makeMpetKg += r.cascade.makeMpetKg;
        acc.makeFabMtr += r.cascade.makeFabMtr;
        acc.makePrintMtr += r.cascade.makePrintMtr;
        return acc;
      },
      {
        autoOrderBalPcs: 0,
        effectiveTargetPcs: 0,
        totalWipAndReadyNos: 0,
        readyFgPcs: 0,
        wipPntKg: 0,
        wipMetPetKg: 0,
        wipLamMtr: 0,
        makePetKg: 0,
        makeMpetKg: 0,
        makeFabMtr: 0,
        makePrintMtr: 0,
      }
    );

    const take = Math.min(Number(limit ?? 500) || 500, 1500);
    return replyWithRateMask(reply, request.user, {
      totalMatched: rows.length,
      totals: {
        ...totals,
        wipPntKg: roundN(totals.wipPntKg, 2),
        wipMetPetKg: roundN(totals.wipMetPetKg, 2),
        wipLamMtr: roundN(totals.wipLamMtr, 2),
        makePetKg: roundN(totals.makePetKg, 2),
        makeMpetKg: roundN(totals.makeMpetKg, 2),
        makeFabMtr: roundN(totals.makeFabMtr, 2),
        makePrintMtr: roundN(totals.makePrintMtr, 2),
      },
      rmPools: snap.rmPools,
      rows: rows.slice(0, take),
    });
  });

  // 3. Manual Override / Extra Buffer on a Bag SKU (with MANUAL OVERRIDE tag & strict RM Cap!)
  app.put('/api/v1/wip/orders-matrix/:itemId/override', { preHandler: writeGuard }, async (request, reply) => {
    const { itemId } = request.params as { itemId: string };
    const parsed = updateBagWipOverrideSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      // Advisory transaction lock prevents concurrent manual overrides from double-claiming the same RM pool
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(910421001)`;

      const snap = await buildWipPlannerSnapshot(tx);
      const row = snap.bagRows.find((r) => r.itemId === itemId);
      if (!row) {
        return { errorStatus: 404 as const, payload: { error: 'Bag BOM Spec not found for this item' } };
      }

      if (d.clearOverride) {
        const updated = await tx.bagBomSpec.update({
          where: { itemId },
          data: {
            isManualOverride: false,
            manualOrderPcs: null,
            extraBufferPcs: 0,
            overrideReason: null,
            overrideById: null,
            overrideAt: null,
          },
        });
        return {
          ok: true as const,
          cleared: true as const,
          updated,
          before: {
            isManualOverride: row.override.isManualOverride,
            manualOrderPcs: row.override.manualOrderPcs,
            extraBufferPcs: row.override.extraBufferPcs,
          },
        };
      }

      const baseQty = d.manualOrderPcs != null ? d.manualOrderPcs : row.cascade.autoOrderBalPcs;
      const extraQty = d.extraBufferPcs ?? 0;
      const proposedTotal = baseQty + extraQty;

      const check = validateBagManualOverride({
        proposedTotalTargetPcs: proposedTotal,
        autoOrderBalPcs: row.cascade.autoOrderBalPcs,
        extraBufferPcs: extraQty,
        rmCap: row.rmCap,
      });
      if (!check.ok) {
        return {
          errorStatus: 400 as const,
          payload: {
            error: check.error,
            maxAllowedTotalPcs: row.rmCap.maxAllowedTotalPcs,
            bounds: row.rmCap.bounds,
          },
        };
      }

      const updated = await tx.bagBomSpec.update({
        where: { itemId },
        data: {
          isManualOverride: true,
          manualOrderPcs: d.manualOrderPcs != null ? d.manualOrderPcs : null,
          extraBufferPcs: extraQty,
          overrideReason: d.overrideReason || 'Manual quantity / buffer override',
          autoOrderSnapshotPcs: row.cascade.autoOrderBalPcs,
          overrideById: request.user.userId,
          overrideAt: new Date(),
        },
      });

      return {
        ok: true as const,
        cleared: false as const,
        updated,
        proposedTotal,
        maxAllowedTotalPcs: row.rmCap.maxAllowedTotalPcs,
        before: {
          autoOrderBalPcs: row.cascade.autoOrderBalPcs,
          manualOrderPcs: row.override.manualOrderPcs,
          extraBufferPcs: row.override.extraBufferPcs,
        },
      };
    });

    if ('errorStatus' in result && result.errorStatus !== undefined) {
      return reply.status(result.errorStatus).send(result.payload);
    }

    if (result.cleared) {
      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'WIP_MANUAL_OVERRIDE_CLEAR',
        entityType: 'BAG_BOM_SPEC',
        entityId: result.updated.id,
        before: result.before,
        after: { isManualOverride: false, manualOrderPcs: null, extraBufferPcs: 0 },
      });
      return reply.send({ ok: true, cleared: true });
    }

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'WIP_MANUAL_OVERRIDE_SET',
      entityType: 'BAG_BOM_SPEC',
      entityId: result.updated.id,
      before: result.before,
      after: {
        isManualOverride: true,
        manualOrderPcs: result.updated.manualOrderPcs,
        extraBufferPcs: result.updated.extraBufferPcs,
        proposedTotal: result.proposedTotal,
        maxAllowedTotalPcs: result.maxAllowedTotalPcs,
      },
    });

    return reply.send({ ok: true, spec: result.updated, maxAllowedTotalPcs: result.maxAllowedTotalPcs });
  });

  // 4. Update Stage-wise WIP Stock (PNT, MET PET, LAM MTR, CS, PB, optionally Ready FG)
  app.put('/api/v1/wip/orders-matrix/:itemId/wip-stages', { preHandler: writeGuard }, async (request, reply) => {
    const { itemId } = request.params as { itemId: string };
    const parsed = updateBagWipStagesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;

    const existing = await prisma.bagBomSpec.findUnique({ where: { itemId } });
    if (!existing) {
      return reply.status(404).send({ error: 'Bag BOM Spec not found' });
    }

    const updated = await prisma.bagBomSpec.update({
      where: { itemId },
      data: {
        ...(d.wipPntKg !== undefined ? { wipPntKg: d.wipPntKg } : {}),
        ...(d.wipMetPetKg !== undefined ? { wipMetPetKg: d.wipMetPetKg } : {}),
        ...(d.wipLamMtr !== undefined ? { wipLamMtr: d.wipLamMtr } : {}),
        ...(d.wipCsPcs !== undefined ? { wipCsPcs: d.wipCsPcs } : {}),
        ...(d.wipPbPcs !== undefined ? { wipPbPcs: d.wipPbPcs } : {}),
      },
    });

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'WIP_STAGE_BALANCE_UPDATE',
      entityType: 'BAG_BOM_SPEC',
      entityId: updated.id,
      before: {
        wipPntKg: Number(existing.wipPntKg),
        wipMetPetKg: Number(existing.wipMetPetKg),
        wipLamMtr: Number(existing.wipLamMtr),
        wipCsPcs: existing.wipCsPcs,
        wipPbPcs: existing.wipPbPcs,
      },
      after: {
        wipPntKg: Number(updated.wipPntKg),
        wipMetPetKg: Number(updated.wipMetPetKg),
        wipLamMtr: Number(updated.wipLamMtr),
        wipCsPcs: updated.wipCsPcs,
        wipPbPcs: updated.wipPbPcs,
        remarks: d.remarks || null,
      },
    });

    return reply.send({ ok: true, spec: updated });
  });

  // 5. Upsert FG Bag BOM Spec (assign multi-layer BOM & Unlam Fabric to any FG Bag Item)
  app.post('/api/v1/wip/boms', { preHandler: writeGuard }, async (request, reply) => {
    const parsed = upsertBagBomSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const item = await prisma.item.findUnique({ where: { id: d.itemId } });
    if (!item) return reply.status(404).send({ error: 'FG Bag item not found' });

    const metrics = computeBagBomMetrics(d);
    const spec = await upsertBagBomSpecTx(prisma, d.itemId, d, canUserViewRates(request.user));
    return replyWithRateMask(reply, request.user, { spec, metrics });
  });

  // 6. BOPP SUMMARY (Film Type x Width mm Required vs Store Stock)
  app.get('/api/v1/wip/bopp-summary', { preHandler: readGuard }, async (_request, reply) => {
    const snap = await buildWipPlannerSnapshot(prisma);
    const totals = snap.boppSummary.reduce(
      (acc, r) => {
        acc.totalRequiredKg += r.totalRequiredKg;
        acc.storeStockKg += r.storeStockKg;
        acc.deficitKg += r.deficitKg;
        return acc;
      },
      { totalRequiredKg: 0, storeStockKg: 0, deficitKg: 0 }
    );
    return reply.send({
      rows: snap.boppSummary,
      totals: {
        totalRequiredKg: roundN(totals.totalRequiredKg, 2),
        storeStockKg: roundN(totals.storeStockKg, 2),
        deficitKg: roundN(totals.deficitKg, 2),
      },
    });
  });

  // 7. FABRIC CONSOLIDATE (29.8.25 OK + FABRIC SUMMARY + Granule Recipe BOM)
  app.get('/api/v1/wip/fabric-consolidate', { preHandler: readGuard }, async (request, reply) => {
    const { filterMode, planningMode, q, limit } = request.query as {
      filterMode?: 'ALL' | 'DEFICIT' | 'ACTIVE_DEMAND' | 'WITH_STOCK' | 'MANUAL_OVERRIDES' | 'RUNNING_LOOMS';
      planningMode?: 'ALL' | 'PROGRAMMED' | 'MANUAL';
      q?: string;
      limit?: string;
    };

    const snap = await buildWipPlannerSnapshot(prisma);
    let rows = snap.fabricRows;

    if (planningMode && planningMode !== 'ALL') {
      rows = rows.filter((r) => r.planningMode === planningMode);
    }

    const mode = filterMode || 'ALL';
    if (mode === 'DEFICIT') {
      rows = rows.filter((r) => r.computed.toMakeMtr > 0);
    } else if (mode === 'ACTIVE_DEMAND') {
      rows = rows.filter((r) => r.computed.effectiveReqMtr > 0);
    } else if (mode === 'WITH_STOCK') {
      rows = rows.filter((r) => r.presentMtr > 0);
    } else if (mode === 'MANUAL_OVERRIDES') {
      rows = rows.filter((r) => r.override.isManualOverride);
    } else if (mode === 'RUNNING_LOOMS') {
      rows = rows.filter((r) => r.runLooms > 0);
    }

    if (q && q.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.displayName.toLowerCase().includes(needle) ||
          r.skuCode.toLowerCase().includes(needle) ||
          (r.partyLabel || '').toLowerCase().includes(needle) ||
          (r.personName || '').toLowerCase().includes(needle) ||
          (r.remark || '').toLowerCase().includes(needle)
      );
    }

    const summary = rows.reduce(
      (acc, r) => {
        acc.presentNetKg += r.presentNetKg;
        acc.presentMtr += r.presentMtr;
        acc.orderReqMtr += r.orderReqMtr;
        acc.effectiveReqMtr += r.computed.effectiveReqMtr;
        acc.toMakeMtr += r.computed.toMakeMtr;
        acc.excessMtr += r.computed.excessMtr;
        acc.kgMake += r.computed.kgMake;
        acc.runLooms += r.runLooms;
        return acc;
      },
      {
        presentNetKg: 0,
        presentMtr: 0,
        orderReqMtr: 0,
        effectiveReqMtr: 0,
        toMakeMtr: 0,
        excessMtr: 0,
        kgMake: 0,
        runLooms: 0,
      }
    );

    const take = Math.min(Number(limit ?? 500) || 500, 1000);
    return reply.send({
      totalMatched: rows.length,
      summary: {
        presentNetKg: roundN(summary.presentNetKg, 2),
        presentMtr: roundN(summary.presentMtr, 2),
        orderReqMtr: roundN(summary.orderReqMtr, 2),
        effectiveReqMtr: roundN(summary.effectiveReqMtr, 2),
        toMakeMtr: roundN(summary.toMakeMtr, 2),
        excessMtr: roundN(summary.excessMtr, 2),
        kgMake: roundN(summary.kgMake, 2),
        runLooms: summary.runLooms,
      },
      granuleSummary: snap.rmPools.granuleNeedTotals,
      granulesByPolymer: snap.rmPools.granulesByPolymer,
      rows: rows.slice(0, take),
    });
  });

  // 8. Update Fabric Planning Row (Manual Override + Extra Buffer capped by Granules+Fabric Stock!)
  app.put('/api/v1/wip/fabric-consolidate/:itemId/plan', { preHandler: writeGuard }, async (request, reply) => {
    const { itemId } = request.params as { itemId: string };
    const parsed = updateFabricPlanSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      // Same advisory lock serializes Fabric & Bag RM cap allocations atomically
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(910421001)`;

      const snap = await buildWipPlannerSnapshot(tx);
      const row = snap.fabricRows.find((r) => r.itemId === itemId);
      if (!row) {
        return { errorStatus: 404 as const, payload: { error: 'Fabric planning spec not found' } };
      }

      if (d.clearOverride) {
        const updated = await tx.fabricPlanningSpec.update({
          where: { itemId },
          data: {
            isManualOverride: false,
            manualReqMtr: null,
            extraBufferMtr: 0,
            overrideReason: null,
            overrideById: null,
            overrideAt: null,
            ...(d.runLooms !== undefined ? { runLooms: d.runLooms } : {}),
            ...(d.loomCapacityMtrPerDay !== undefined ? { loomCapacityMtrPerDay: d.loomCapacityMtrPerDay } : {}),
            ...(d.planningMode !== undefined ? { planningMode: d.planningMode } : {}),
            ...(d.personName !== undefined ? { personName: d.personName } : {}),
            ...(d.remark !== undefined ? { remark: d.remark } : {}),
          },
        });
        return { ok: true as const, cleared: true as const, updated };
      }

      const isReqChange = d.manualReqMtr !== undefined || d.extraBufferMtr > 0;
      const nextManualReq = d.manualReqMtr !== undefined ? d.manualReqMtr : row.override.manualReqMtr;
      const nextExtra = d.extraBufferMtr ?? row.override.extraBufferMtr;
      const baseReq = nextManualReq != null ? nextManualReq : row.orderReqMtr;
      const proposedTotalMtr = baseReq + nextExtra;

      if (isReqChange) {
        // Allow reducing below auto orderReqMtr with zero extra buffer, otherwise enforce RM Cap
        const allowsDownwardAdjust = nextExtra === 0 && proposedTotalMtr <= row.orderReqMtr;
        if (!allowsDownwardAdjust && proposedTotalMtr > row.rmCap.maxAllowedTotalMtr + 0.01) {
          return {
            errorStatus: 400 as const,
            payload: {
              error: `Manual Fabric override (${proposedTotalMtr.toLocaleString()} mtr) exceeds available Fabric + Plastic Granules capacity (Max allowed: ${row.rmCap.maxAllowedTotalMtr.toLocaleString()} mtr = ${row.presentMtr.toLocaleString()} mtr stock + ${row.rmCap.weavableMtr.toLocaleString()} mtr weavable from free granules).`,
              maxAllowedTotalMtr: row.rmCap.maxAllowedTotalMtr,
              weavableMtr: row.rmCap.weavableMtr,
            },
          };
        }
      }

      const updated = await tx.fabricPlanningSpec.update({
        where: { itemId },
        data: {
          ...(isReqChange
            ? {
                isManualOverride: true,
                manualReqMtr: nextManualReq,
                extraBufferMtr: nextExtra,
                overrideReason: d.overrideReason || 'Manual fabric requirement override',
                autoOrderSnapshotMtr: row.orderReqMtr,
                overrideById: request.user.userId,
                overrideAt: new Date(),
              }
            : {}),
          ...(d.runLooms !== undefined ? { runLooms: d.runLooms } : {}),
          ...(d.loomCapacityMtrPerDay !== undefined ? { loomCapacityMtrPerDay: d.loomCapacityMtrPerDay } : {}),
          ...(d.planningMode !== undefined ? { planningMode: d.planningMode } : {}),
          ...(d.personName !== undefined ? { personName: d.personName } : {}),
          ...(d.remark !== undefined ? { remark: d.remark } : {}),
          ...(d.pctGranule !== undefined ? { pctGranule: d.pctGranule } : {}),
          ...(d.pctMod !== undefined ? { pctMod: d.pctMod } : {}),
          ...(d.pctAh !== undefined ? { pctAh: d.pctAh } : {}),
          ...(d.pctBp !== undefined ? { pctBp: d.pctBp } : {}),
          ...(d.pctTpt !== undefined ? { pctTpt: d.pctTpt } : {}),
          ...(d.pctElasto !== undefined ? { pctElasto: d.pctElasto } : {}),
        },
      });

      return {
        ok: true as const,
        cleared: false as const,
        isReqChange,
        updated,
        maxAllowedTotalMtr: row.rmCap.maxAllowedTotalMtr,
      };
    });

    if ('errorStatus' in result && result.errorStatus !== undefined) {
      return reply.status(result.errorStatus).send(result.payload);
    }

    if (result.cleared) {
      await recordAuditLog(prisma, {
        userId: request.user.userId,
        action: 'FABRIC_MANUAL_OVERRIDE_CLEAR',
        entityType: 'FABRIC_PLANNING_SPEC',
        entityId: result.updated.id,
        after: { isManualOverride: false },
      });
      return reply.send({ ok: true, spec: result.updated });
    }

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: result.isReqChange ? 'FABRIC_MANUAL_OVERRIDE_SET' : 'FABRIC_PLAN_UPDATE',
      entityType: 'FABRIC_PLANNING_SPEC',
      entityId: result.updated.id,
      after: {
        isManualOverride: result.updated.isManualOverride,
        manualReqMtr: result.updated.manualReqMtr,
        extraBufferMtr: result.updated.extraBufferMtr,
        runLooms: result.updated.runLooms,
      },
    });

    return reply.send({ ok: true, spec: result.updated, maxAllowedTotalMtr: result.maxAllowedTotalMtr });
  });

  // 9. BOPP ORDER SHEET Schedule CRUD + Sync from NEW WIP
  app.get('/api/v1/wip/bopp-schedule', { preHandler: readGuard }, async (_request, reply) => {
    const entries = await prisma.boppScheduleEntry.findMany({
      include: {
        bagItem: { select: { id: true, skuCode: true, displayName: true } },
      },
      orderBy: [{ priority: 'asc' }, { orderDate: 'asc' }, { serialNo: 'asc' }],
    });

    // Sequential machine scheduling (ROTO 3,750 mtr/hr + 1 hr CYL, FABRIC LAM 7,500 mtr/hr + 24 hr cure)
    let cursorMs = Date.now();
    const enriched = entries.map((e) => {
      const m = computeBoppScheduleMetrics({
        filmSizeMm: Number(e.filmSizeMm),
        circumMm: Number(e.circumMm),
        numBags: e.numBags,
        bufferPercent: Number(e.bufferPercent),
        rotoSpeedMpm: Number(e.rotoSpeedMpm),
        rotoShiftMtr: Number(e.rotoShiftMtr),
        fabLamShiftMtr: Number(e.fabLamShiftMtr),
      });

      const rotoStart = new Date(cursorMs);
      const rotoFinish = new Date(cursorMs + (m.rotoHours + 1) * 3600 * 1000);
      const fabLamStart = new Date(rotoFinish.getTime() + 24 * 3600 * 1000);
      const fabLamFinish = new Date(fabLamStart.getTime() + m.fabLamHours * 3600 * 1000);
      cursorMs = rotoFinish.getTime();

      return {
        id: e.id,
        serialNo: e.serialNo,
        orderDate: e.orderDate ? e.orderDate.toISOString().slice(0, 10) : null,
        bagItemId: e.bagItemId,
        bagItem: e.bagItem,
        jobName: e.jobName,
        marketingRemark: e.marketingRemark,
        filmSizeMm: Number(e.filmSizeMm),
        circumMm: Number(e.circumMm),
        filmSpec: e.filmSpec,
        numBags: e.numBags,
        extraThanOrder: e.extraThanOrder,
        bufferPercent: Number(e.bufferPercent),
        cylReady: e.cylReady,
        pressureOk: e.pressureOk,
        inkType: e.inkType,
        priority: e.priority,
        postProcessStage: e.postProcessStage,
        readyStatus: e.readyStatus,
        metrics: m,
        schedule: {
          rotoStartAt: rotoStart.toISOString(),
          rotoFinishAt: rotoFinish.toISOString(),
          fabLamStartAt: fabLamStart.toISOString(),
          fabLamFinishAt: fabLamFinish.toISOString(),
        },
      };
    });

    const totals = enriched.reduce(
      (acc, r) => {
        acc.totalBags += r.numBags;
        acc.totalMtrWithBuffer += r.metrics.mtrWithBuffer;
        acc.totalKg += r.metrics.kgs;
        acc.totalMinutes += r.metrics.timeMinutes;
        return acc;
      },
      { totalBags: 0, totalMtrWithBuffer: 0, totalKg: 0, totalMinutes: 0 }
    );
    const totalHours = roundN(totals.totalMinutes / 60 + enriched.length, 2); // +1 hr job setup per job
    const totalDays = roundN(totalHours / 16, 2); // 2 x 8hr shifts = 16 hrs/day

    return reply.send({
      entries: enriched,
      summary: {
        jobCount: enriched.length,
        totalBags: totals.totalBags,
        totalMtrWithBuffer: roundN(totals.totalMtrWithBuffer, 0),
        totalKg: roundN(totals.totalKg, 2),
        totalMinutes: roundN(totals.totalMinutes, 1),
        totalHours,
        totalDays,
      },
    });
  });

  app.post('/api/v1/wip/bopp-schedule', { preHandler: writeGuard }, async (request, reply) => {
    const parsed = upsertBoppScheduleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const d = parsed.data;
    const count = await prisma.boppScheduleEntry.count();
    const created = await prisma.boppScheduleEntry.create({
      data: {
        serialNo: count + 1,
        orderDate: d.orderDate ? new Date(d.orderDate) : new Date(),
        bagItemId: d.bagItemId ?? null,
        jobName: d.jobName,
        marketingRemark: d.marketingRemark ?? null,
        filmSizeMm: d.filmSizeMm,
        circumMm: d.circumMm,
        filmSpec: d.filmSpec,
        numBags: d.numBags,
        extraThanOrder: d.extraThanOrder,
        bufferPercent: d.bufferPercent,
        cylReady: d.cylReady,
        pressureOk: d.pressureOk,
        inkType: d.inkType,
        priority: d.priority,
        rotoSpeedMpm: d.rotoSpeedMpm,
        rotoShiftMtr: d.rotoShiftMtr,
        fabLamShiftMtr: d.fabLamShiftMtr,
        postProcessStage: d.postProcessStage ?? null,
        readyStatus: d.readyStatus ?? null,
      },
    });
    return reply.status(201).send({ entry: created });
  });

  app.delete('/api/v1/wip/bopp-schedule/:id', { preHandler: writeGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.boppScheduleEntry.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ error: 'BOPP schedule entry not found' });
    }
    await prisma.boppScheduleEntry.delete({ where: { id } });
    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'BOPP_SCHEDULE_DELETE',
      entityType: 'BOPP_SCHEDULE',
      entityId: id,
      before: { jobName: existing.jobName, numBags: existing.numBags, serialNo: existing.serialNo },
    });
    return reply.send({ ok: true });
  });

  // Auto-sync pending print jobs from NEW WIP into BOPP ORDER SHEET
  app.post('/api/v1/wip/bopp-schedule/sync-from-wip', { preHandler: writeGuard }, async (request, reply) => {
    const snap = await buildWipPlannerSnapshot(prisma);
    const existing = await prisma.boppScheduleEntry.findMany({ select: { bagItemId: true } });
    const existingBagIds = new Set(existing.map((e) => e.bagItemId).filter(Boolean));

    const pendingPrintBags = snap.bagRows.filter(
      (b) =>
        b.bom.layer1Gsm > 0 &&
        b.bom.widthMm > 0 &&
        b.bom.heightMm > 0 &&
        b.cascade.rqdPetNos > 0 &&
        !existingBagIds.has(b.itemId)
    );

    let serial = (await prisma.boppScheduleEntry.count()) + 1;
    let added = 0;
    for (const b of pendingPrintBags) {
      const bagsNeeded = Math.round(b.cascade.rqdPetNos);
      if (bagsNeeded <= 0) continue;
      await prisma.boppScheduleEntry.create({
        data: {
          serialNo: serial++,
          orderDate: new Date(),
          bagItemId: b.itemId,
          jobName: b.displayName,
          marketingRemark: b.override.isManualOverride ? 'MANUAL OVERRIDE' : b.poNumbers.join(', ') || b.brandGroup,
          filmSizeMm: b.bom.widthMm,
          circumMm: b.bom.heightMm,
          filmSpec: `15 ${b.bom.filmType}`,
          numBags: bagsNeeded,
          extraThanOrder: b.override.extraBufferPcs,
          priority: b.serialNo ?? 50,
        },
      });
      added++;
    }

    await recordAuditLog(prisma, {
      userId: request.user.userId,
      action: 'BOPP_SCHEDULE_SYNC_FROM_WIP',
      entityType: 'BOPP_SCHEDULE',
      entityId: 'SYNC',
      after: { added },
    });

    return reply.send({ ok: true, added });
  });
}
