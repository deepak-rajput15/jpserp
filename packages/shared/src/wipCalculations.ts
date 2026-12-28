export type WipBrandGroup = 'FORTUNE' | 'KB' | 'DAAWAT' | 'MISC' | 'GENERAL';

export interface WipFgChainPair {
  chainCode: string;
  title: string;
  wipKeyNumber: number;
  wipCategoryCode: string;
  wipLabel: string;
  fgKeyNumber: number;
  fgCategoryCode: string;
  fgLabel: string;
  highlight?: 'YELLOW' | 'GREEN' | 'ORANGE' | 'NONE';
  notes: string;
}

/**
 * Mirrors the exact WIP <-> FG pairing from the MANOJ FILE KEY master index:
 * Left side (Roll / Fabric WIP) -> Right side (Finished Bags FG) + Jobwork/Scrap.
 */
export const WIP_FG_CHAIN_PAIRS: ReadonlyArray<WipFgChainPair> = [
  {
    chainCode: 'UNLAM',
    title: 'Unlaminated Fabric → Unlam Bags',
    wipKeyNumber: 13,
    wipCategoryCode: 'UNLAM_FABRIC',
    wipLabel: '13. UNLAM FABRIC (+ 14. Purchase)',
    fgKeyNumber: 18,
    fgCategoryCode: 'UNLAM_BAGS',
    fgLabel: '18. UNLAM BAGS',
    highlight: 'YELLOW',
    notes: 'FABRIC CONSOLIDATE (29.8.25 OK) looms, stock & granule recipe',
  },
  {
    chainCode: 'LAM',
    title: 'PP Laminated Fabric → Lam Bags',
    wipKeyNumber: 15,
    wipCategoryCode: 'LAM_FABRIC',
    wipLabel: '15. LAM FABRIC',
    fgKeyNumber: 19,
    fgCategoryCode: 'LAM_BAGS',
    fgLabel: '19. LAM BAGS',
    highlight: 'ORANGE',
    notes: 'PP/HDPE coating lamination without BOPP film',
  },
  {
    chainCode: 'FILM',
    title: 'Film Laminated Fabric → Film Bags',
    wipKeyNumber: 16,
    wipCategoryCode: 'FILM_LAM_FABRIC',
    wipLabel: '16. FILM LAM FABRIC',
    fgKeyNumber: 20,
    fgCategoryCode: 'FILM_BAGS',
    fgLabel: '20. FILM BAGS',
    highlight: 'GREEN',
    notes: 'NEW WIP & BOPP ORDER SHEET multi-layer BOPP bags flow',
  },
  {
    chainCode: 'PAPER',
    title: 'Paper Laminated Fabric → Kraft Paper Bags',
    wipKeyNumber: 17,
    wipCategoryCode: 'PAPER_LAM_FABRIC',
    wipLabel: '17. PAPER LAM FABRIC',
    fgKeyNumber: 21,
    fgCategoryCode: 'KP_LAM_BAGS',
    fgLabel: '21. KRAFT PAPER LAM BAGS',
    highlight: 'ORANGE',
    notes: 'Kraft paper laminated woven sacks',
  },
];

export const SECONDARY_WIP_FG_KEYS: ReadonlyArray<{
  keyNumber: number;
  code: string;
  label: string;
  group: 'WIP, FG' | 'FG';
  note: string;
}> = [
  { keyNumber: 14, code: 'UNLAM_FABRIC_PURCHASE', label: '14. UNLAM FABRIC (PURCHASE)', group: 'WIP, FG', note: 'Purchased unlaminated fabric rolls' },
  { keyNumber: 10, code: 'LAMINATED_FABRIC_PARTY_KP', label: '10. LAMINATED FABRIC WITH PARTY KRAFT PAPER', group: 'FG', note: 'Party KP lamination jobwork FG' },
  { keyNumber: 11, code: 'LAMINATION_ON_KP', label: '11. LAMINATION ON KRAFT PAPER', group: 'FG', note: 'Direct coating on kraft paper FG' },
  { keyNumber: 12, code: 'WASTAGE', label: '12. WASTAGE', group: 'FG', note: 'Film, fabric & paper scrap / reprocessable waste' },
  { keyNumber: 9, code: 'TAPES_STRIPS', label: '9. TAPES/STRIPS', group: 'WIP, FG', note: 'Extruded tapes/strips (secondary / XXX)' },
];

export interface BagBomSpecInput {
  widthMm: number;
  heightMm: number;
  coil: number;
  sizeMm?: number;
  layer1Gsm: number;
  inkGsm: number;
  adh1Gsm: number;
  layer2Gsm: number;
  adh2Gsm: number;
  layer3Gsm: number;
  fabWidthInch: number;
  fabHeightInch: number;
  fabDenier: number;
  fabMesh: number;
  fabGsmOverride?: number | null;
}

export interface BagBomComputedMetrics {
  sizeMm: number;
  ptdGm: number;
  ptdGmPerMtr: number;
  metGm: number;
  metGmPerMtr: number;
  lamGm: number;
  lamGmPerMtr: number;
  fabGsm: number;
  fabGmPerMtr: number;
  fabGmsPerBag: number;
  film1KgPerBag: number;
  film2KgPerBag: number;
  fabMtrPerBag: number;
}

export function roundN(val: number, decimals = 3): number {
  if (!Number.isFinite(val)) return 0;
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

/**
 * Exact BOM weight/grammage formulas from NEW WIP.xlsx (FORTUNE, KB, DAAWAT, MISC).
 */
export function computeBagBomMetrics(bom: BagBomSpecInput): BagBomComputedMetrics {
  const widthMm = Math.max(0, Number(bom.widthMm) || 0);
  const heightMm = Math.max(0, Number(bom.heightMm) || 0);
  const coil = Math.max(1, Number(bom.coil) || 1);
  const sizeMm = bom.sizeMm && bom.sizeMm > 0 ? bom.sizeMm : widthMm * coil;

  const i = Math.max(0, Number(bom.layer1Gsm) || 0);
  const ink = Math.max(0, Number(bom.inkGsm) || 0);
  const adh1 = Math.max(0, Number(bom.adh1Gsm) || 0);
  const ii = Math.max(0, Number(bom.layer2Gsm) || 0);
  const adh2 = Math.max(0, Number(bom.adh2Gsm) || 0);
  const iii = Math.max(0, Number(bom.layer3Gsm) || 0);

  const ptdBase = i + ink;
  const metBase = ptdBase + adh1 + ii;
  const lamBase = metBase + adh2 + iii;

  const ptdGm = (ptdBase / 1_000_000) * widthMm * heightMm;
  const ptdGmPerMtr = (ptdBase / 1000) * sizeMm;

  const metGm = (metBase / 1_000_000) * widthMm * heightMm;
  const metGmPerMtr = (metBase / 1000) * sizeMm;

  const lamGm = (lamBase / 1_000_000) * widthMm * heightMm;
  const lamGmPerMtr = sizeMm > 0 ? (lamBase / 1000) * (sizeMm + 5) : 0;

  const fabW = Math.max(0, Number(bom.fabWidthInch) || 0);
  const fabH = Math.max(0, Number(bom.fabHeightInch) || 0);
  const fabDenier = Math.max(0, Number(bom.fabDenier) || 0);
  const fabMesh = Math.max(0, Number(bom.fabMesh) || 0);

  const fabGsm =
    bom.fabGsmOverride && Number(bom.fabGsmOverride) > 0
      ? Number(bom.fabGsmOverride)
      : (fabDenier * fabMesh * 39.37 * 2) / 9000;
  const fabGmPerMtr = fabGsm > 0 ? (fabGsm / 39.37) * 2 + 0.05 : 0;
  const fabGmsPerBag =
    fabW > 0 && fabH > 0 && fabGmPerMtr > 0 ? (fabW * fabH * fabGmPerMtr) / 39.4 + 0.38 : 0;

  const film1KgPerBag = ((i / 1_000_000) * widthMm * heightMm) / 1000;
  const film2KgPerBag = ((ii / 1_000_000) * widthMm * heightMm) / 1000;
  const fabMtrPerBag = heightMm > 0 ? heightMm / 1000 : fabH > 0 ? (fabH * 25.4) / 1000 : 0;

  return {
    sizeMm: roundN(sizeMm, 2),
    ptdGm: roundN(ptdGm, 4),
    ptdGmPerMtr: roundN(ptdGmPerMtr, 4),
    metGm: roundN(metGm, 4),
    metGmPerMtr: roundN(metGmPerMtr, 4),
    lamGm: roundN(lamGm, 4),
    lamGmPerMtr: roundN(lamGmPerMtr, 4),
    fabGsm: roundN(fabGsm, 4),
    fabGmPerMtr: roundN(fabGmPerMtr, 4),
    fabGmsPerBag: roundN(fabGmsPerBag, 4),
    film1KgPerBag: roundN(film1KgPerBag, 7),
    film2KgPerBag: roundN(film2KgPerBag, 7),
    fabMtrPerBag: roundN(fabMtrPerBag, 4),
  };
}

export interface BagWipCascadeInput extends BagBomSpecInput {
  autoOrderBalPcs: number;
  isManualOverride: boolean;
  manualOrderPcs?: number | null;
  extraBufferPcs: number;
  wipPntKg: number;
  wipMetPetKg: number;
  wipLamMtr: number;
  wipCsPcs: number;
  wipPbPcs: number;
  readyFgPcs: number;
}

export interface BagWipCascadeResult {
  metrics: BagBomComputedMetrics;
  autoOrderBalPcs: number;
  effectiveOrderBalPcs: number;
  extraBufferPcs: number;
  effectiveTargetPcs: number;
  wipPrintNos: number;
  wipMetNos: number;
  wipLamNos: number;
  wipCsNos: number;
  wipPbNos: number;
  readyFgPcs: number;
  totalWipAndReadyNos: number;
  rqdPetNos: number;
  rqdMpetNos: number;
  rqdFabNos: number;
  rqdPetKg: number;
  rqdMpetKg: number;
  rqdFabMtr: number;
  printMtr: number;
  fabMtr: number;
  makePetKg: number;
  makeMpetKg: number;
  makePrintMtr: number;
  makeFabMtr: number;
}

/**
 * Exact stage-wise WIP -> FG conversion & cascading order deficit calculation from NEW WIP.xlsx.
 */
export function computeBagWipCascade(input: BagWipCascadeInput): BagWipCascadeResult {
  const m = computeBagBomMetrics(input);

  const wipPrintNos = m.ptdGm > 0 ? (Math.max(0, input.wipPntKg) * 1000) / m.ptdGm : 0;
  const wipMetNos = m.metGm > 0 ? (Math.max(0, input.wipMetPetKg) * 1000) / m.metGm : 0;
  const wipLamNos = input.heightMm > 0 ? (Math.max(0, input.wipLamMtr) * 1000) / input.heightMm : 0;
  const wipCsNos = Math.max(0, input.wipCsPcs);
  const wipPbNos = Math.max(0, input.wipPbPcs);
  const readyFgPcs = Math.max(0, input.readyFgPcs);

  const totalWipAndReadyNos = wipPrintNos + wipMetNos + wipLamNos + wipCsNos + wipPbNos + readyFgPcs;

  const autoOrderBalPcs = Math.max(0, Math.round(input.autoOrderBalPcs || 0));
  const effectiveOrderBalPcs =
    input.isManualOverride && input.manualOrderPcs != null
      ? Math.max(0, Math.round(input.manualOrderPcs))
      : autoOrderBalPcs;
  const extraBufferPcs = Math.max(0, Math.round(input.extraBufferPcs || 0));
  const effectiveTargetPcs = effectiveOrderBalPcs + extraBufferPcs;

  const rqdPetNos = effectiveTargetPcs - readyFgPcs - wipPbNos - wipCsNos - wipLamNos - wipMetNos - wipPrintNos;
  const rqdMpetNos = effectiveTargetPcs - readyFgPcs - wipPbNos - wipCsNos - wipLamNos - wipMetNos;
  const rqdFabNos = effectiveTargetPcs - readyFgPcs - wipPbNos - wipCsNos - wipLamNos;

  const rqdPetKg = m.film1KgPerBag * rqdPetNos;
  const rqdMpetKg = m.film2KgPerBag * rqdMpetNos;
  const rqdFabMtr = (rqdFabNos * (input.heightMm || 0)) / 1000;
  const printMtr =
    input.layer1Gsm > 0 && m.sizeMm > 0 ? (rqdPetKg * 1000) / ((input.layer1Gsm / 1000) * m.sizeMm) : 0;

  return {
    metrics: m,
    autoOrderBalPcs,
    effectiveOrderBalPcs,
    extraBufferPcs,
    effectiveTargetPcs,
    wipPrintNos: Math.round(wipPrintNos),
    wipMetNos: Math.round(wipMetNos),
    wipLamNos: Math.round(wipLamNos),
    wipCsNos: Math.round(wipCsNos),
    wipPbNos: Math.round(wipPbNos),
    readyFgPcs: Math.round(readyFgPcs),
    totalWipAndReadyNos: Math.round(totalWipAndReadyNos),
    rqdPetNos: roundN(rqdPetNos, 2),
    rqdMpetNos: roundN(rqdMpetNos, 2),
    rqdFabNos: roundN(rqdFabNos, 2),
    rqdPetKg: roundN(rqdPetKg, 3),
    rqdMpetKg: roundN(rqdMpetKg, 3),
    rqdFabMtr: roundN(rqdFabMtr, 2),
    printMtr: roundN(printMtr, 2),
    fabMtr: roundN(rqdFabMtr, 2),
    makePetKg: roundN(Math.max(0, rqdPetKg), 3),
    makeMpetKg: roundN(Math.max(0, rqdMpetKg), 3),
    makePrintMtr: roundN(Math.max(0, printMtr), 2),
    makeFabMtr: roundN(Math.max(0, rqdFabMtr), 2),
  };
}

export interface BagRmCapInput {
  bom: BagBomSpecInput;
  wipPrintNos: number;
  wipMetNos: number;
  wipLamNos: number;
  wipCsNos: number;
  wipPbNos: number;
  readyFgPcs: number;
  freeFilm1Kg: number;
  freeFilm2Kg: number;
  freeFabricMtr: number;
  freeGranulesKg: number;
  fabWeightKgPerMtr: number;
  requiresFabric?: boolean;
}

export interface BagRmCapBound {
  component: 'FILM_1' | 'FILM_2' | 'FABRIC_AND_GRANULES';
  label: string;
  availablePoolDesc: string;
  maxAdditionalPcs: number;
  maxTotalTargetPcs: number;
  limiting: boolean;
}

export interface BagRmCapResult {
  maxAllowedTotalPcs: number;
  bounds: BagRmCapBound[];
}

/**
 * Computes maximum producible Bag PCS supported by existing WIP/Ready + available Store Raw Materials.
 */
export function computeBagRmOverrideCap(input: BagRmCapInput): BagRmCapResult {
  const m = computeBagBomMetrics(input.bom);
  const postLamNos = input.readyFgPcs + input.wipPbNos + input.wipCsNos + input.wipLamNos;
  const postMetNos = postLamNos + input.wipMetNos;
  const postPrintNos = postMetNos + input.wipPrintNos;

  const bounds: BagRmCapBound[] = [];

  if (input.bom.layer1Gsm > 0 && m.film1KgPerBag > 0) {
    const add = Math.floor(Math.max(0, input.freeFilm1Kg) / m.film1KgPerBag);
    bounds.push({
      component: 'FILM_1',
      label: 'Layer-I BOPP Film',
      availablePoolDesc: `${roundN(Math.max(0, input.freeFilm1Kg), 2)} kg`,
      maxAdditionalPcs: add,
      maxTotalTargetPcs: Math.floor(postPrintNos) + add,
      limiting: false,
    });
  }

  if (input.bom.layer2Gsm > 0 && m.film2KgPerBag > 0) {
    const add = Math.floor(Math.max(0, input.freeFilm2Kg) / m.film2KgPerBag);
    bounds.push({
      component: 'FILM_2',
      label: 'Layer-II Metal/2nd Film',
      availablePoolDesc: `${roundN(Math.max(0, input.freeFilm2Kg), 2)} kg`,
      maxAdditionalPcs: add,
      maxTotalTargetPcs: Math.floor(postMetNos) + add,
      limiting: false,
    });
  }

  const needsFab = input.requiresFabric ?? m.fabMtrPerBag > 0;
  if (needsFab && m.fabMtrPerBag > 0) {
    const qltyFactor =
      input.fabWeightKgPerMtr > 0
        ? input.fabWeightKgPerMtr
        : input.bom.fabWidthInch > 0 && m.fabGmPerMtr > 0
          ? (input.bom.fabWidthInch * m.fabGmPerMtr) / 1000
          : 0;
    const weavableMtr = qltyFactor > 0 ? Math.max(0, input.freeGranulesKg) / qltyFactor : 0;
    const totalFabAvailMtr = Math.max(0, input.freeFabricMtr) + weavableMtr;
    const add = Math.floor(totalFabAvailMtr / m.fabMtrPerBag);
    bounds.push({
      component: 'FABRIC_AND_GRANULES',
      label: 'Unlam Fabric + Granules',
      availablePoolDesc: `${roundN(Math.max(0, input.freeFabricMtr), 1)} mtr fabric + ${roundN(weavableMtr, 1)} mtr weavable (${roundN(Math.max(0, input.freeGranulesKg), 1)} kg granules)`,
      maxAdditionalPcs: add,
      maxTotalTargetPcs: Math.floor(postLamNos) + add,
      limiting: false,
    });
  }

  if (bounds.length === 0) {
    const floorCap = Math.floor(postPrintNos);
    return { maxAllowedTotalPcs: floorCap, bounds: [] };
  }

  let minCap = Infinity;
  for (const b of bounds) {
    if (b.maxTotalTargetPcs < minCap) minCap = b.maxTotalTargetPcs;
  }
  const maxAllowedTotalPcs = Number.isFinite(minCap) ? Math.max(0, minCap) : 0;
  for (const b of bounds) {
    b.limiting = b.maxTotalTargetPcs === maxAllowedTotalPcs;
  }

  return { maxAllowedTotalPcs, bounds };
}

export function validateBagManualOverride(params: {
  proposedTotalTargetPcs: number;
  autoOrderBalPcs: number;
  extraBufferPcs: number;
  rmCap: BagRmCapResult;
}): { ok: true } | { ok: false; error: string } {
  const { proposedTotalTargetPcs, autoOrderBalPcs, extraBufferPcs, rmCap } = params;
  // Reducing order target below confirmed Customer PO with zero extra buffer does not exceed existing PO demand.
  if (extraBufferPcs === 0 && proposedTotalTargetPcs <= autoOrderBalPcs) {
    return { ok: true };
  }
  if (proposedTotalTargetPcs <= rmCap.maxAllowedTotalPcs) {
    return { ok: true };
  }
  const limiting = rmCap.bounds.filter((b) => b.limiting);
  const limitSummary =
    limiting.length > 0
      ? limiting.map((b) => `${b.label} (${b.availablePoolDesc})`).join('; ')
      : 'no raw material stock mapped';
  return {
    ok: false,
    error: `Manual override (${proposedTotalTargetPcs.toLocaleString()} PCS) exceeds available Raw Material + WIP capacity (Max allowed: ${rmCap.maxAllowedTotalPcs.toLocaleString()} PCS). Limiting material: ${limitSummary}.`,
  };
}

export interface FabricConsolidateInput {
  widthInch: number;
  qlty: number; // gm per inch-meter (e.g. 2.74, 3.15, 3.6, 4.05)
  presentMtr: number;
  orderReqMtr: number;
  isManualOverride: boolean;
  manualReqMtr?: number | null;
  extraBufferMtr: number;
  runLooms: number;
  loomCapacityMtrPerDay: number;
  pctGranule: number;
  pctMod: number;
  pctAh: number;
  pctBp: number;
  pctTpt: number;
  pctElasto: number;
}

export interface FabricConsolidateComputed {
  effectiveReqMtr: number;
  plusMinusMtr: number;
  toMakeMtr: number;
  excessMtr: number;
  loomDays: number;
  holdAlarm: boolean;
  kgMake: number;
  recipeSumPct: number;
  granuleKg: number;
  modKg: number;
  ahKg: number;
  bpKg: number;
  tptKg: number;
  elastoKg: number;
}

/**
 * Exact formulas from FABRIC CONSOLIDATE.xlsx ('29.8.25 OK').
 */
export function computeFabricConsolidateRow(input: FabricConsolidateInput): FabricConsolidateComputed {
  const baseReqMtr =
    input.isManualOverride && input.manualReqMtr != null
      ? Math.max(0, input.manualReqMtr)
      : Math.max(0, input.orderReqMtr);
  const effectiveReqMtr = baseReqMtr + Math.max(0, input.extraBufferMtr);
  const plusMinusMtr = effectiveReqMtr - Math.max(0, input.presentMtr);
  const toMakeMtr = Math.max(0, plusMinusMtr);
  const excessMtr = Math.max(0, -plusMinusMtr);

  const capPerDay = input.loomCapacityMtrPerDay > 0 ? input.loomCapacityMtrPerDay : 2000;
  const loomDays = input.runLooms > 0 ? plusMinusMtr / input.runLooms / capPerDay : 0;
  const holdAlarm = input.runLooms > 0 && plusMinusMtr <= 0;

  const rawKg = (input.widthInch * input.qlty * plusMinusMtr) / 1000;
  const kgMake = Math.max(0, rawKg);

  const recipeSumPct =
    input.pctGranule + input.pctMod + input.pctAh + input.pctBp + input.pctTpt + input.pctElasto;

  const share = (pct: number) => (recipeSumPct > 0 ? (kgMake * pct) / recipeSumPct : 0);

  return {
    effectiveReqMtr: roundN(effectiveReqMtr, 2),
    plusMinusMtr: roundN(plusMinusMtr, 2),
    toMakeMtr: roundN(toMakeMtr, 2),
    excessMtr: roundN(excessMtr, 2),
    loomDays: roundN(loomDays, 2),
    holdAlarm,
    kgMake: roundN(kgMake, 3),
    recipeSumPct: roundN(recipeSumPct, 2),
    granuleKg: roundN(share(input.pctGranule), 3),
    modKg: roundN(share(input.pctMod), 3),
    ahKg: roundN(share(input.pctAh), 3),
    bpKg: roundN(share(input.pctBp), 3),
    tptKg: roundN(share(input.pctTpt), 3),
    elastoKg: roundN(share(input.pctElasto), 3),
  };
}

export function computeFabricManualOverrideCap(params: {
  presentMtr: number;
  widthInch: number;
  qlty: number;
  availableGranulesKg: number;
}): { maxAllowedTotalMtr: number; weavableMtr: number } {
  const kgPerMtr = (Math.max(0, params.widthInch) * Math.max(0, params.qlty)) / 1000;
  const weavableMtr = kgPerMtr > 0 ? Math.max(0, params.availableGranulesKg) / kgPerMtr : 0;
  return {
    weavableMtr: roundN(weavableMtr, 2),
    maxAllowedTotalMtr: roundN(Math.max(0, params.presentMtr) + weavableMtr, 2),
  };
}

export interface BoppScheduleCalcInput {
  filmSizeMm: number;
  circumMm: number;
  numBags: number;
  bufferPercent: number;
  rotoSpeedMpm: number;
  rotoShiftMtr: number;
  fabLamShiftMtr: number;
  filmMicron?: number;
  filmDensity?: number;
}

export function computeBoppScheduleMetrics(input: BoppScheduleCalcInput) {
  const micron = input.filmMicron ?? 15;
  const density = input.filmDensity ?? 0.905;
  const mtr = (Math.max(0, input.numBags) * Math.max(0, input.circumMm)) / 1000;
  const mtrWithBuffer = mtr * (1 + Math.max(0, input.bufferPercent) / 100);
  const gramPerBag = (micron * density * input.filmSizeMm * input.circumMm) / 1_000_000;
  const kgs = (gramPerBag * Math.max(0, input.numBags)) / 1000;
  const speed = input.rotoSpeedMpm > 0 ? input.rotoSpeedMpm : 115;
  const timeMinutes = mtrWithBuffer / speed;
  const rotoPerHour = (input.rotoShiftMtr > 0 ? input.rotoShiftMtr : 30000) / 8;
  const rotoHours = mtr / rotoPerHour;
  const fabLamPerHour = (input.fabLamShiftMtr > 0 ? input.fabLamShiftMtr : 60000) / 8;
  const fabLamHours = mtr / fabLamPerHour;

  return {
    mtr: roundN(mtr, 2),
    mtrWithBuffer: roundN(mtrWithBuffer, 2),
    gramPerBag: roundN(gramPerBag, 4),
    kgs: roundN(kgs, 3),
    timeMinutes: roundN(timeMinutes, 1),
    rotoHours: roundN(rotoHours, 2),
    fabLamHours: roundN(fabLamHours, 2),
  };
}
