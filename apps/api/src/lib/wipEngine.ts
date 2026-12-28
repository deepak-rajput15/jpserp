import type { Prisma, PrismaClient } from '@prisma/client';
import {
  WIP_FG_CHAIN_PAIRS,
  SECONDARY_WIP_FG_KEYS,
  computeBagBomMetrics,
  computeBagRmOverrideCap,
  computeBagWipCascade,
  computeFabricConsolidateRow,
  computeFabricManualOverrideCap,
  roundN,
  type BagBomSpecInput,
  type BagRmCapResult,
  type BagWipCascadeResult,
  type FabricConsolidateComputed,
  type boppBagSpecPayloadSchema,
} from '@jps/shared';
import type { z } from 'zod';

type DbTx = PrismaClient | Prisma.TransactionClient;

/**
 * Shared atomic upserter for BOPP / Bag BOM specs (18 onboarding keys + WIP baselines).
 * Shared by Master Product onboarding (`POST/PATCH /api/v1/items`) and WIP BOM linking (`POST /api/v1/wip/boms`).
 */
export async function upsertBagBomSpecTx(
  db: DbTx,
  itemId: string,
  d: z.infer<typeof boppBagSpecPayloadSchema>,
  canViewRates: boolean
) {
  const baseData = {
    brandGroup: d.brandGroup,
    partyId: d.partyId ?? null,
    buyerItemCode: d.buyerItemCode ?? null,
    packSizeKg: d.packSizeKg ?? null,
    bagWeightKg: d.bagWeightKg,
    widthMm: d.widthMm,
    heightMm: d.heightMm,
    coil: d.coil,
    filmType: d.filmType,
    metalType: d.metalType,
    layer1Gsm: d.layer1Gsm,
    inkGsm: d.inkGsm,
    adh1Gsm: d.adh1Gsm,
    layer2Gsm: d.layer2Gsm,
    adh2Gsm: d.adh2Gsm,
    layer3Gsm: d.layer3Gsm,
    lamSizeMm: d.lamSizeMm ?? null,
    lamGaugeGsm: d.lamGaugeGsm ?? null,
    lamColour: d.lamColour ?? null,
    unlamFabricItemId: d.unlamFabricItemId ?? null,
    paperItemId: d.paperItemId ?? null,
    fabWidthInch: d.fabWidthInch,
    fabHeightInch: d.fabHeightInch,
    fabDenier: d.fabDenier,
    fabMesh: d.fabMesh,
    fabColor: d.fabColor ?? null,
    fabSpecNote: d.fabSpecNote ?? null,
    nivadSpec: d.nivadSpec ?? null,
    threadColor: d.threadColor ?? null,
    pattaColor: d.pattaColor ?? null,
    linerSize: d.linerSize ?? null,
    linerWeightGms: d.linerWeightGms,
    cylinderSpec: d.cylinderSpec ?? null,
    cylinderCount: d.cylinderCount ?? 0,
    cylinderStatus: d.cylinderStatus ?? 'PENDING',
    centreSeal: Boolean(d.centreSeal),
    centreSealSpec: d.centreSealSpec ?? null,
    pinchBottom: Boolean(d.pinchBottom),
    pinchBottomSpec: d.pinchBottomSpec ?? null,
    gussetSpec: d.gussetSpec ?? null,
    stitchingTop: d.stitchingTop ?? null,
    stitchingBottom: d.stitchingBottom ?? null,
    costMethod: d.costMethod ?? null,
    poTolerancePct: d.poTolerancePct ?? 10,
    poRefBatch: d.poRefBatch ?? null,
    ...(d.wipPntKg !== undefined ? { wipPntKg: d.wipPntKg } : {}),
    ...(d.wipMetPetKg !== undefined ? { wipMetPetKg: d.wipMetPetKg } : {}),
    ...(d.wipLamMtr !== undefined ? { wipLamMtr: d.wipLamMtr } : {}),
    ...(d.wipCsPcs !== undefined ? { wipCsPcs: d.wipCsPcs } : {}),
    ...(d.wipPbPcs !== undefined ? { wipPbPcs: d.wipPbPcs } : {}),
    ...(canViewRates
      ? {
          ...(d.freightCost !== undefined ? { freightCost: d.freightCost } : {}),
          ...(d.overheadCost !== undefined ? { overheadCost: d.overheadCost } : {}),
          ...(d.discountPct !== undefined ? { discountPct: d.discountPct } : {}),
        }
      : {}),
  };

  return db.bagBomSpec.upsert({
    where: { itemId },
    update: baseData,
    create: {
      itemId,
      ...baseData,
    },
  });
}

export function normalizeFilmTypeKey(raw: string | null | undefined): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'NONE') return 'NONE';
  if (s === 'M' || s.includes('MATT')) return 'MATT';
  if (s === 'G' || s.includes('GLOSSY')) return 'GLOSSY';
  if (s === 'W' || s.includes('WINDOW')) return 'WINDOW';
  if (s.includes('METAL')) return 'METAL';
  if (s.includes('HOLO')) return 'HOLOGRAPH';
  if (s.includes('PET')) return 'PET';
  return s;
}

function filmPoolKey(filmType: string, widthMm: number): string {
  return `${normalizeFilmTypeKey(filmType)}::${Math.round(Number(widthMm) || 0)}`;
}

export interface WipMatrixRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  categoryCode: string;
  categoryName: string;
  brandGroup: string;
  serialNo: number | null;
  partyId: string | null;
  partyName: string | null;
  buyerItemCode: string | null;
  packSizeKg: number | null;
  bagWeightKg: number;
  unlamFabricItemId: string | null;
  unlamFabricName: string | null;
  unlamFabricSku: string | null;
  poNumbers: string[];
  bom: {
    widthMm: number;
    heightMm: number;
    coil: number;
    filmType: string;
    metalType: string;
    layer1Gsm: number;
    inkGsm: number;
    adh1Gsm: number;
    layer2Gsm: number;
    adh2Gsm: number;
    layer3Gsm: number;
    lamSizeMm: number | null;
    lamGaugeGsm: number | null;
    lamColour: string | null;
    fabWidthInch: number;
    fabHeightInch: number;
    fabDenier: number;
    fabMesh: number;
    fabColor: string | null;
    fabSpecNote: string | null;
    nivadSpec: string | null;
    threadColor: string | null;
    pattaColor: string | null;
    linerSize: string | null;
    linerWeightGms: number;
    cylinderSpec: string | null;
    cylinderCount: number;
    cylinderStatus: string;
    centreSeal: boolean;
    centreSealSpec: string | null;
    pinchBottom: boolean;
    pinchBottomSpec: string | null;
    gussetSpec: string | null;
    stitchingTop: string | null;
    stitchingBottom: string | null;
    freightCost: number | null;
    overheadCost: number | null;
    discountPct: number | null;
    costMethod: string | null;
    poTolerancePct: number;
    poRefBatch: string | null;
  };
  wipRaw: {
    wipPntKg: number;
    wipMetPetKg: number;
    wipLamMtr: number;
    wipCsPcs: number;
    wipPbPcs: number;
    readyFgPcs: number;
  };
  override: {
    isManualOverride: boolean;
    manualOrderPcs: number | null;
    extraBufferPcs: number;
    overrideReason: string | null;
    autoOrderSnapshotPcs: number;
    overrideByName: string | null;
    overrideByCode: string | null;
    overrideAt: string | null;
  };
  cascade: BagWipCascadeResult;
  rmCap: BagRmCapResult;
}

export interface FabricConsolidateRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  serialNo: number | null;
  keyBadge: string | null;
  partyLabel: string | null;
  planningMode: string;
  status: string;
  personName: string | null;
  remark: string | null;
  widthInch: number;
  polymer: string;
  qlty: number;
  color: string;
  form: string;
  presentGrossKg: number;
  presentCoreKg: number;
  presentNetKg: number;
  presentMtr: number;
  orderReqMtr: number;
  excelRefManualMtr: number | null;
  excelRefExtraMtr: number | null;
  override: {
    isManualOverride: boolean;
    manualReqMtr: number | null;
    extraBufferMtr: number;
    overrideReason: string | null;
    autoOrderSnapshotMtr: number;
    overrideByName: string | null;
    overrideByCode: string | null;
    overrideAt: string | null;
  };
  runLooms: number;
  loomCapacityMtrPerDay: number;
  recipe: {
    pctGranule: number;
    pctMod: number;
    pctAh: number;
    pctBp: number;
    pctTpt: number;
    pctElasto: number;
  };
  computed: FabricConsolidateComputed;
  rmCap: {
    weavableMtr: number;
    maxAllowedTotalMtr: number;
  };
}

export interface BoppSummaryRow {
  filmType: string;
  widthMm: number;
  micron: number;
  kbKg: number;
  fortuneKg: number;
  daawatKg: number;
  miscKg: number;
  generalKg: number;
  totalRequiredKg: number;
  storeStockKg: number;
  deficitKg: number;
}

export async function buildWipPlannerSnapshot(prisma: PrismaClient) {
  const [
    bomSpecs,
    fabricSpecs,
    activeOrderItems,
    activeUnits,
    categories,
    allItemsByCat,
  ] = await Promise.all([
    prisma.bagBomSpec.findMany({
      include: {
        item: { select: { id: true, skuCode: true, displayName: true, category: { select: { code: true, name: true } } } },
        party: { select: { id: true, name: true } },
        unlamFabricItem: { select: { id: true, skuCode: true, displayName: true, attributes: true } },
        overrideBy: { select: { name: true, empCode: true } },
      },
      orderBy: [{ brandGroup: 'asc' }, { serialNo: 'asc' }, { item: { displayName: 'asc' } }],
    }),
    prisma.fabricPlanningSpec.findMany({
      include: {
        item: { select: { id: true, skuCode: true, displayName: true, attributes: true } },
        overrideBy: { select: { name: true, empCode: true } },
      },
      orderBy: [{ serialNo: 'asc' }, { item: { displayName: 'asc' } }],
    }),
    prisma.customerOrderItem.findMany({
      where: {
        itemId: { not: null },
        order: { status: { in: ['CONFIRMED', 'IN_PRODUCTION', 'PARTIAL_DISPATCHED'] } },
      },
      select: {
        itemId: true,
        totalPcs: true,
        dispatchedPcs: true,
        order: { select: { poNumber: true } },
      },
    }),
    prisma.stockUnit.findMany({
      where: { status: { in: ['IN_STOCK', 'PARTIAL'] } },
      select: {
        itemId: true,
        grossKg: true,
        coreKg: true,
        remainingNetKg: true,
        remainingMtr: true,
        remainingNos: true,
        item: {
          select: {
            id: true,
            skuCode: true,
            displayName: true,
            attributes: true,
            category: { select: { keyNumber: true, code: true, name: true, group: true } },
          },
        },
      },
    }),
    prisma.category.findMany({
      orderBy: { keyNumber: 'asc' },
      select: { id: true, keyNumber: true, code: true, name: true, group: true },
    }),
    prisma.item.groupBy({
      by: ['categoryId'],
      where: { isActive: true },
      _count: { _all: true },
    }),
  ]);

  // 1. Aggregate Open Orders per itemId
  const orderBalByItem = new Map<string, { pcs: number; poNumbers: Set<string> }>();
  for (const oi of activeOrderItems) {
    if (!oi.itemId) continue;
    const rem = Math.max(0, Number(oi.totalPcs || 0) - Number(oi.dispatchedPcs || 0));
    if (rem <= 0) continue;
    const prev = orderBalByItem.get(oi.itemId) ?? { pcs: 0, poNumbers: new Set<string>() };
    prev.pcs += rem;
    if (oi.order?.poNumber) prev.poNumbers.add(oi.order.poNumber);
    orderBalByItem.set(oi.itemId, prev);
  }

  // 2. Aggregate Live StockUnits by itemId, categoryCode, and Film Pools
  const stockByItem = new Map<string, { grossKg: number; coreKg: number; netKg: number; mtr: number; nos: number; units: number }>();
  const stockByCategory = new Map<string, { netKg: number; mtr: number; nos: number; units: number }>();
  const filmStockByPool = new Map<string, number>();
  const filmTemplateStockByType = new Map<string, number>();
  let totalGranulesKg = 0;
  let totalPaperKg = 0;
  let totalUnlamFabricMtr = 0;
  const granulesByPolymer = new Map<string, number>();

  for (const u of activeUnits) {
    const netKg = Number(u.remainingNetKg || 0);
    const mtr = Number(u.remainingMtr || 0);
    const nos = Number(u.remainingNos || 0);
    const grossKg = Number(u.grossKg || 0);
    const coreKg = Number(u.coreKg || 0);
    const catCode = u.item.category.code;

    const itPrev = stockByItem.get(u.itemId) ?? { grossKg: 0, coreKg: 0, netKg: 0, mtr: 0, nos: 0, units: 0 };
    itPrev.grossKg += grossKg;
    itPrev.coreKg += coreKg;
    itPrev.netKg += netKg;
    itPrev.mtr += mtr;
    itPrev.nos += nos;
    itPrev.units += 1;
    stockByItem.set(u.itemId, itPrev);

    const catPrev = stockByCategory.get(catCode) ?? { netKg: 0, mtr: 0, nos: 0, units: 0 };
    catPrev.netKg += netKg;
    catPrev.mtr += mtr;
    catPrev.nos += nos;
    catPrev.units += 1;
    stockByCategory.set(catCode, catPrev);

    const attrs = (u.item.attributes && typeof u.item.attributes === 'object' ? u.item.attributes : {}) as Record<string, unknown>;
    if (catCode === 'PLASTIC_FILM') {
      const fType = normalizeFilmTypeKey(String(attrs.filmType || ''));
      const fSize = Math.round(Number(attrs.sizeMm || 0));
      if (fSize > 0) {
        const key = filmPoolKey(fType, fSize);
        filmStockByPool.set(key, (filmStockByPool.get(key) ?? 0) + netKg);
      } else {
        filmTemplateStockByType.set(fType, (filmTemplateStockByType.get(fType) ?? 0) + netKg);
      }
    } else if (catCode === 'PLASTIC_GRANULES') {
      totalGranulesKg += netKg;
      const poly = String(attrs.polymer || 'OTHER').toUpperCase();
      granulesByPolymer.set(poly, (granulesByPolymer.get(poly) ?? 0) + netKg);
    } else if (catCode === 'PAPER') {
      totalPaperKg += netKg;
    } else if (catCode === 'UNLAM_FABRIC' || catCode === 'UNLAM_FABRIC_PURCHASE') {
      totalUnlamFabricMtr += mtr;
    }
  }

  // 3. First Pass: Compute Cascade for every BagBomSpec
  const bagPreliminary: Array<{
    row: (typeof bomSpecs)[number];
    bomInput: BagBomSpecInput;
    autoOrderBalPcs: number;
    poNumbers: string[];
    readyFgPcs: number;
    cascade: BagWipCascadeResult;
    film1Key: string | null;
    film2Key: string | null;
    fabKey: string | null;
    fabWeightKgPerMtr: number;
  }> = [];

  const committedFilmKgByPool = new Map<string, number>();
  const committedFabMtrByItem = new Map<string, number>();

  for (const row of bomSpecs) {
    const ord = orderBalByItem.get(row.itemId);
    const autoOrderBalPcs = ord?.pcs ?? 0;
    const readyFgPcs = Math.round(stockByItem.get(row.itemId)?.nos ?? 0);

    const bomInput: BagBomSpecInput = {
      widthMm: Number(row.widthMm),
      heightMm: Number(row.heightMm),
      coil: Number(row.coil) || 1,
      layer1Gsm: Number(row.layer1Gsm),
      inkGsm: Number(row.inkGsm),
      adh1Gsm: Number(row.adh1Gsm),
      layer2Gsm: Number(row.layer2Gsm),
      adh2Gsm: Number(row.adh2Gsm),
      layer3Gsm: Number(row.layer3Gsm),
      fabWidthInch: Number(row.fabWidthInch),
      fabHeightInch: Number(row.fabHeightInch),
      fabDenier: Number(row.fabDenier),
      fabMesh: Number(row.fabMesh),
    };

    const cascade = computeBagWipCascade({
      ...bomInput,
      autoOrderBalPcs,
      isManualOverride: row.isManualOverride,
      manualOrderPcs: row.manualOrderPcs,
      extraBufferPcs: row.extraBufferPcs,
      wipPntKg: Number(row.wipPntKg),
      wipMetPetKg: Number(row.wipMetPetKg),
      wipLamMtr: Number(row.wipLamMtr),
      wipCsPcs: row.wipCsPcs,
      wipPbPcs: row.wipPbPcs,
      readyFgPcs,
    });

    const f1Key =
      bomInput.layer1Gsm > 0 && bomInput.widthMm > 0
        ? filmPoolKey(row.filmType, bomInput.widthMm)
        : null;
    const f2Key =
      bomInput.layer2Gsm > 0 && bomInput.widthMm > 0
        ? filmPoolKey(row.metalType === 'W' ? 'WINDOW' : 'METAL', bomInput.widthMm)
        : null;

    if (f1Key && cascade.makePetKg > 0) {
      committedFilmKgByPool.set(f1Key, (committedFilmKgByPool.get(f1Key) ?? 0) + cascade.makePetKg);
    }
    if (f2Key && cascade.makeMpetKg > 0) {
      committedFilmKgByPool.set(f2Key, (committedFilmKgByPool.get(f2Key) ?? 0) + cascade.makeMpetKg);
    }
    if (row.unlamFabricItemId && cascade.makeFabMtr > 0) {
      committedFabMtrByItem.set(
        row.unlamFabricItemId,
        (committedFabMtrByItem.get(row.unlamFabricItemId) ?? 0) + cascade.makeFabMtr
      );
    }

    const ufAttrs = (row.unlamFabricItem?.attributes ?? {}) as Record<string, unknown>;
    const ufW = Number(ufAttrs.widthInch || bomInput.fabWidthInch || 0);
    const ufQ = Number(ufAttrs.denierWeight || cascade.metrics.fabGmPerMtr || 0);
    const fabWeightKgPerMtr = ufW > 0 && ufQ > 0 ? (ufW * ufQ) / 1000 : 0;

    bagPreliminary.push({
      row,
      bomInput,
      autoOrderBalPcs,
      poNumbers: ord ? Array.from(ord.poNumbers) : [],
      readyFgPcs,
      cascade,
      film1Key: f1Key,
      film2Key: f2Key,
      fabKey: row.unlamFabricItemId,
      fabWeightKgPerMtr,
    });
  }

  // 4. Compute Fabric Consolidate Rows (orderReqMtr comes LIVE from committedFabMtrByItem!)
  const fabricRowsPreliminary = fabricSpecs.map((fs) => {
    const attrs = (fs.item.attributes && typeof fs.item.attributes === 'object' ? fs.item.attributes : {}) as Record<string, unknown>;
    const widthInch = Number(attrs.widthInch || 0);
    const qlty = Number(attrs.denierWeight || 0);
    const polymer = String(attrs.polymer || 'PP');
    const color = String(attrs.styleColor || '');
    const form = String(attrs.form || 'TUBE');

    const stk = stockByItem.get(fs.itemId);
    const presentGrossKg = roundN(stk?.grossKg ?? 0, 2);
    const presentCoreKg = roundN(stk?.coreKg ?? 0, 2);
    const presentNetKg = roundN(stk?.netKg ?? 0, 2);
    const presentMtr = roundN(stk?.mtr ?? 0, 2);
    const orderReqMtr = roundN(committedFabMtrByItem.get(fs.itemId) ?? 0, 2);

    const computed = computeFabricConsolidateRow({
      widthInch,
      qlty,
      presentMtr,
      orderReqMtr,
      isManualOverride: fs.isManualOverride,
      manualReqMtr: fs.manualReqMtr != null ? Number(fs.manualReqMtr) : null,
      extraBufferMtr: Number(fs.extraBufferMtr || 0),
      runLooms: fs.runLooms,
      loomCapacityMtrPerDay: fs.loomCapacityMtrPerDay,
      pctGranule: Number(fs.pctGranule),
      pctMod: Number(fs.pctMod),
      pctAh: Number(fs.pctAh),
      pctBp: Number(fs.pctBp),
      pctTpt: Number(fs.pctTpt),
      pctElasto: Number(fs.pctElasto),
    });

    return {
      fs,
      widthInch,
      qlty,
      polymer,
      color,
      form,
      presentGrossKg,
      presentCoreKg,
      presentNetKg,
      presentMtr,
      orderReqMtr,
      computed,
    };
  });

  const totalCommittedGranulesKg = fabricRowsPreliminary.reduce((s, r) => s + r.computed.kgMake, 0);

  const fabricRows: FabricConsolidateRow[] = fabricRowsPreliminary.map((r) => {
    const otherGranulesKg = Math.max(0, totalCommittedGranulesKg - r.computed.kgMake);
    const freeGranulesKg = Math.max(0, totalGranulesKg - otherGranulesKg);
    const rmCap = computeFabricManualOverrideCap({
      presentMtr: r.presentMtr,
      widthInch: r.widthInch,
      qlty: r.qlty,
      availableGranulesKg: freeGranulesKg,
    });

    return {
      itemId: r.fs.itemId,
      skuCode: r.fs.item.skuCode,
      displayName: r.fs.item.displayName,
      serialNo: r.fs.serialNo,
      keyBadge: r.fs.keyBadge,
      partyLabel: r.fs.partyLabel,
      planningMode: r.fs.planningMode,
      status: r.fs.status,
      personName: r.fs.personName,
      remark: r.fs.remark,
      widthInch: r.widthInch,
      polymer: r.polymer,
      qlty: r.qlty,
      color: r.color,
      form: r.form,
      presentGrossKg: r.presentGrossKg,
      presentCoreKg: r.presentCoreKg,
      presentNetKg: r.presentNetKg,
      presentMtr: r.presentMtr,
      orderReqMtr: r.orderReqMtr,
      excelRefManualMtr: r.fs.excelRefManualMtr != null ? Number(r.fs.excelRefManualMtr) : null,
      excelRefExtraMtr: r.fs.excelRefExtraMtr != null ? Number(r.fs.excelRefExtraMtr) : null,
      override: {
        isManualOverride: r.fs.isManualOverride,
        manualReqMtr: r.fs.manualReqMtr != null ? Number(r.fs.manualReqMtr) : null,
        extraBufferMtr: Number(r.fs.extraBufferMtr || 0),
        overrideReason: r.fs.overrideReason,
        autoOrderSnapshotMtr: Number(r.fs.autoOrderSnapshotMtr || 0),
        overrideByName: r.fs.overrideBy?.name ?? null,
        overrideByCode: r.fs.overrideBy?.empCode ?? null,
        overrideAt: r.fs.overrideAt ? r.fs.overrideAt.toISOString() : null,
      },
      runLooms: r.fs.runLooms,
      loomCapacityMtrPerDay: r.fs.loomCapacityMtrPerDay,
      recipe: {
        pctGranule: Number(r.fs.pctGranule),
        pctMod: Number(r.fs.pctMod),
        pctAh: Number(r.fs.pctAh),
        pctBp: Number(r.fs.pctBp),
        pctTpt: Number(r.fs.pctTpt),
        pctElasto: Number(r.fs.pctElasto),
      },
      computed: r.computed,
      rmCap,
    };
  });

  // 5. Second Pass on Bag Rows: compute exact RM Override Cap for each Bag Item
  // Also allocate remaining granules pool cleanly after existing fabric commitments
  const bagRows: WipMatrixRow[] = bagPreliminary.map((p) => {
    const r = p.row;
    const f1Type = normalizeFilmTypeKey(r.filmType);
    const f2Type = r.metalType === 'W' ? 'WINDOW' : 'METAL';

    const totalFilm1PoolKg = p.film1Key
      ? (filmStockByPool.get(p.film1Key) ?? 0) + (filmTemplateStockByType.get(f1Type) ?? 0)
      : 0;
    const otherFilm1CommittedKg = p.film1Key
      ? Math.max(0, (committedFilmKgByPool.get(p.film1Key) ?? 0) - p.cascade.makePetKg)
      : 0;
    const freeFilm1Kg = Math.max(0, totalFilm1PoolKg - otherFilm1CommittedKg);

    const totalFilm2PoolKg = p.film2Key
      ? (filmStockByPool.get(p.film2Key) ?? 0) + (filmTemplateStockByType.get(f2Type) ?? 0)
      : 0;
    const otherFilm2CommittedKg = p.film2Key
      ? Math.max(0, (committedFilmKgByPool.get(p.film2Key) ?? 0) - p.cascade.makeMpetKg)
      : 0;
    const freeFilm2Kg = Math.max(0, totalFilm2PoolKg - otherFilm2CommittedKg);

    const fabPoolMtr = p.fabKey ? (stockByItem.get(p.fabKey)?.mtr ?? 0) : totalUnlamFabricMtr;
    const otherFabCommittedMtr = p.fabKey
      ? Math.max(0, (committedFabMtrByItem.get(p.fabKey) ?? 0) - p.cascade.makeFabMtr)
      : 0;
    const freeFabricMtr = Math.max(0, fabPoolMtr - otherFabCommittedMtr);

    const freeGranulesKg = Math.max(0, totalGranulesKg - totalCommittedGranulesKg);

    const rmCap = computeBagRmOverrideCap({
      bom: p.bomInput,
      wipPrintNos: p.cascade.wipPrintNos,
      wipMetNos: p.cascade.wipMetNos,
      wipLamNos: p.cascade.wipLamNos,
      wipCsNos: p.cascade.wipCsNos,
      wipPbNos: p.cascade.wipPbNos,
      readyFgPcs: p.cascade.readyFgPcs,
      freeFilm1Kg,
      freeFilm2Kg,
      freeFabricMtr,
      freeGranulesKg,
      fabWeightKgPerMtr: p.fabWeightKgPerMtr,
      requiresFabric: r.item.category.code !== 'TAPES_STRIPS',
    });

    return {
      itemId: r.itemId,
      skuCode: r.item.skuCode,
      displayName: r.item.displayName,
      categoryCode: r.item.category.code,
      categoryName: r.item.category.name,
      brandGroup: r.brandGroup,
      serialNo: r.serialNo,
      partyId: r.partyId,
      partyName: r.party?.name ?? null,
      buyerItemCode: r.buyerItemCode,
      packSizeKg: r.packSizeKg != null ? Number(r.packSizeKg) : null,
      bagWeightKg: Number(r.bagWeightKg),
      unlamFabricItemId: r.unlamFabricItemId,
      unlamFabricName: r.unlamFabricItem?.displayName ?? null,
      unlamFabricSku: r.unlamFabricItem?.skuCode ?? null,
      poNumbers: p.poNumbers,
      bom: {
        widthMm: Number(r.widthMm),
        heightMm: Number(r.heightMm),
        coil: Number(r.coil),
        filmType: r.filmType,
        metalType: r.metalType,
        layer1Gsm: Number(r.layer1Gsm),
        inkGsm: Number(r.inkGsm),
        adh1Gsm: Number(r.adh1Gsm),
        layer2Gsm: Number(r.layer2Gsm),
        adh2Gsm: Number(r.adh2Gsm),
        layer3Gsm: Number(r.layer3Gsm),
        lamSizeMm: r.lamSizeMm != null ? Number(r.lamSizeMm) : null,
        lamGaugeGsm: r.lamGaugeGsm != null ? Number(r.lamGaugeGsm) : null,
        lamColour: r.lamColour ?? null,
        fabWidthInch: Number(r.fabWidthInch),
        fabHeightInch: Number(r.fabHeightInch),
        fabDenier: Number(r.fabDenier),
        fabMesh: Number(r.fabMesh),
        fabColor: r.fabColor,
        fabSpecNote: r.fabSpecNote ?? null,
        nivadSpec: r.nivadSpec,
        threadColor: r.threadColor,
        pattaColor: r.pattaColor,
        linerSize: r.linerSize,
        linerWeightGms: Number(r.linerWeightGms),
        cylinderSpec: r.cylinderSpec ?? null,
        cylinderCount: r.cylinderCount ?? 0,
        cylinderStatus: r.cylinderStatus ?? 'PENDING',
        centreSeal: Boolean(r.centreSeal),
        centreSealSpec: r.centreSealSpec ?? null,
        pinchBottom: Boolean(r.pinchBottom),
        pinchBottomSpec: r.pinchBottomSpec ?? null,
        gussetSpec: r.gussetSpec ?? null,
        stitchingTop: r.stitchingTop ?? null,
        stitchingBottom: r.stitchingBottom ?? null,
        freightCost: r.freightCost != null ? Number(r.freightCost) : null,
        overheadCost: r.overheadCost != null ? Number(r.overheadCost) : null,
        discountPct: r.discountPct != null ? Number(r.discountPct) : null,
        costMethod: r.costMethod ?? null,
        poTolerancePct: r.poTolerancePct != null ? Number(r.poTolerancePct) : 10,
        poRefBatch: r.poRefBatch ?? null,
      },
      wipRaw: {
        wipPntKg: Number(r.wipPntKg),
        wipMetPetKg: Number(r.wipMetPetKg),
        wipLamMtr: Number(r.wipLamMtr),
        wipCsPcs: r.wipCsPcs,
        wipPbPcs: r.wipPbPcs,
        readyFgPcs: p.readyFgPcs,
      },
      override: {
        isManualOverride: r.isManualOverride,
        manualOrderPcs: r.manualOrderPcs,
        extraBufferPcs: r.extraBufferPcs,
        overrideReason: r.overrideReason,
        autoOrderSnapshotPcs: r.autoOrderSnapshotPcs,
        overrideByName: r.overrideBy?.name ?? null,
        overrideByCode: r.overrideBy?.empCode ?? null,
        overrideAt: r.overrideAt ? r.overrideAt.toISOString() : null,
      },
      cascade: p.cascade,
      rmCap,
    };
  });

  // 6. BOPP SUMMARY (grouped by filmType x widthMm)
  const boppBuckets = new Map<string, BoppSummaryRow>();
  const ensureBucket = (filmType: string, widthMm: number): BoppSummaryRow => {
    const f = normalizeFilmTypeKey(filmType);
    const w = Math.round(widthMm);
    const k = `${f}::${w}`;
    let row = boppBuckets.get(k);
    if (!row) {
      const storeStockKg = roundN(
        (filmStockByPool.get(filmPoolKey(f, w)) ?? 0) + (filmTemplateStockByType.get(f) ?? 0),
        3
      );
      row = {
        filmType: f,
        widthMm: w,
        micron: 15,
        kbKg: 0,
        fortuneKg: 0,
        daawatKg: 0,
        miscKg: 0,
        generalKg: 0,
        totalRequiredKg: 0,
        storeStockKg,
        deficitKg: 0,
      };
      boppBuckets.set(k, row);
    }
    return row;
  };

  for (const br of bagRows) {
    if (br.bom.widthMm <= 0) continue;
    const bg = br.brandGroup;
    if (br.bom.layer1Gsm > 0 && br.cascade.makePetKg > 0) {
      const bkt = ensureBucket(br.bom.filmType, br.bom.widthMm);
      if (bg === 'KB') bkt.kbKg += br.cascade.makePetKg;
      else if (bg === 'FORTUNE') bkt.fortuneKg += br.cascade.makePetKg;
      else if (bg === 'DAAWAT') bkt.daawatKg += br.cascade.makePetKg;
      else if (bg === 'MISC') bkt.miscKg += br.cascade.makePetKg;
      else bkt.generalKg += br.cascade.makePetKg;
    }
    if (br.bom.layer2Gsm > 0 && br.cascade.makeMpetKg > 0) {
      const mType = br.bom.metalType === 'W' ? 'WINDOW' : 'METAL';
      const bkt = ensureBucket(mType, br.bom.widthMm);
      if (bg === 'KB') bkt.kbKg += br.cascade.makeMpetKg;
      else if (bg === 'FORTUNE') bkt.fortuneKg += br.cascade.makeMpetKg;
      else if (bg === 'DAAWAT') bkt.daawatKg += br.cascade.makeMpetKg;
      else if (bg === 'MISC') bkt.miscKg += br.cascade.makeMpetKg;
      else bkt.generalKg += br.cascade.makeMpetKg;
    }
  }

  // Also ensure any stocked film widths show up in BOPP SUMMARY even if current order demand is 0
  for (const [k, stockKg] of filmStockByPool.entries()) {
    if (stockKg > 0) {
      const [f, wStr] = k.split('::');
      ensureBucket(f, Number(wStr));
    }
  }

  const boppSummary: BoppSummaryRow[] = Array.from(boppBuckets.values())
    .map((b) => {
      const totalRequiredKg = roundN(b.kbKg + b.fortuneKg + b.daawatKg + b.miscKg + b.generalKg, 3);
      return {
        ...b,
        kbKg: roundN(b.kbKg, 3),
        fortuneKg: roundN(b.fortuneKg, 3),
        daawatKg: roundN(b.daawatKg, 3),
        miscKg: roundN(b.miscKg, 3),
        generalKg: roundN(b.generalKg, 3),
        totalRequiredKg,
        deficitKg: roundN(Math.max(0, totalRequiredKg - b.storeStockKg), 3),
      };
    })
    .sort((a, b) => a.filmType.localeCompare(b.filmType) || a.widthMm - b.widthMm);

  // 7. Photo-aligned WIP <-> FG Chain Overview
  const itemCountByCatId = new Map(allItemsByCat.map((r) => [r.categoryId, r._count._all]));
  const catMetaByCode = new Map(categories.map((c) => [c.code, { ...c, itemCount: itemCountByCatId.get(c.id) ?? 0 }]));

  const chainOverview = WIP_FG_CHAIN_PAIRS.map((pair) => {
    const wipStk = stockByCategory.get(pair.wipCategoryCode) ?? { netKg: 0, mtr: 0, nos: 0, units: 0 };
    const fgStk = stockByCategory.get(pair.fgCategoryCode) ?? { netKg: 0, mtr: 0, nos: 0, units: 0 };

    const matchingBagRows = bagRows.filter((b) => b.categoryCode === pair.fgCategoryCode);
    const totalOrderBalPcs = matchingBagRows.reduce((s, b) => s + b.cascade.effectiveTargetPcs, 0);
    const totalWipAndReadyPcs = matchingBagRows.reduce((s, b) => s + b.cascade.totalWipAndReadyNos, 0);
    const pendingProducePcs = matchingBagRows.reduce((s, b) => s + Math.max(0, Math.round(b.cascade.rqdFabNos)), 0);

    // For FILM chain, include intermediate WIP stage totals from BagBomSpec
    const stageLamMtr =
      pair.wipCategoryCode === 'FILM_LAM_FABRIC'
        ? matchingBagRows.reduce((s, b) => s + b.wipRaw.wipLamMtr, 0) + wipStk.mtr
        : wipStk.mtr;

    return {
      ...pair,
      wipStats: {
        skuCount: catMetaByCode.get(pair.wipCategoryCode)?.itemCount ?? 0,
        stockUnits: wipStk.units,
        netKg: roundN(wipStk.netKg, 2),
        mtr: roundN(stageLamMtr, 2),
        nos: wipStk.nos,
      },
      fgStats: {
        skuCount: catMetaByCode.get(pair.fgCategoryCode)?.itemCount ?? 0,
        stockUnits: fgStk.units,
        netKg: roundN(fgStk.netKg, 2),
        readyPcs: fgStk.nos,
        orderBalPcs: totalOrderBalPcs,
        wipPlusReadyPcs: totalWipAndReadyPcs,
        pendingProducePcs,
      },
    };
  });

  const secondaryOverview = SECONDARY_WIP_FG_KEYS.map((sk) => {
    const stk = stockByCategory.get(sk.code) ?? { netKg: 0, mtr: 0, nos: 0, units: 0 };
    return {
      ...sk,
      skuCount: catMetaByCode.get(sk.code)?.itemCount ?? 0,
      stockUnits: stk.units,
      netKg: roundN(stk.netKg, 2),
      mtr: roundN(stk.mtr, 2),
      nos: stk.nos,
    };
  });

  // Granule pool summary for FABRIC CONSOLIDATE
  const granuleNeedTotals = fabricRows.reduce(
    (acc, r) => {
      acc.kgMake += r.computed.kgMake;
      acc.granuleKg += r.computed.granuleKg;
      acc.modKg += r.computed.modKg;
      acc.ahKg += r.computed.ahKg;
      acc.bpKg += r.computed.bpKg;
      acc.tptKg += r.computed.tptKg;
      acc.elastoKg += r.computed.elastoKg;
      return acc;
    },
    { kgMake: 0, granuleKg: 0, modKg: 0, ahKg: 0, bpKg: 0, tptKg: 0, elastoKg: 0 }
  );

  return {
    bagRows,
    fabricRows,
    boppSummary,
    chainOverview,
    secondaryOverview,
    rmPools: {
      totalFilmKg: roundN(stockByCategory.get('PLASTIC_FILM')?.netKg ?? 0, 2),
      totalUnlamFabricMtr: roundN(totalUnlamFabricMtr, 2),
      totalGranulesKg: roundN(totalGranulesKg, 2),
      totalPaperKg: roundN(totalPaperKg, 2),
      granulesByPolymer: Object.fromEntries(
        Array.from(granulesByPolymer.entries()).map(([k, v]) => [k, roundN(v, 2)])
      ),
      granuleNeedTotals: {
        kgMake: roundN(granuleNeedTotals.kgMake, 2),
        granuleKg: roundN(granuleNeedTotals.granuleKg, 2),
        modKg: roundN(granuleNeedTotals.modKg, 2),
        ahKg: roundN(granuleNeedTotals.ahKg, 2),
        bpKg: roundN(granuleNeedTotals.bpKg, 2),
        tptKg: roundN(granuleNeedTotals.tptKg, 2),
        elastoKg: roundN(granuleNeedTotals.elastoKg, 2),
        storeStockKg: roundN(totalGranulesKg, 2),
        deficitKg: roundN(Math.max(0, granuleNeedTotals.kgMake - totalGranulesKg), 2),
      },
    },
  };
}
