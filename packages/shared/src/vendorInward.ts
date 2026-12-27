import { round2 } from './customerPo.js';

export interface ParsedPackagingInfo {
  unitCount: number | null;
  packSizeKg: number | null;
  totalKg: number | null;
}

/**
 * Parses vendor invoice packing notations such as "10 X 210.0", "20 X 8", or "9 R/B/P".
 */
export function parseVendorPackagingSpec(
  rawPkg?: string | null,
  billedQtyKg?: number | null
): ParsedPackagingInfo {
  const s = (rawPkg || '').trim().toUpperCase();
  if (!s) {
    return { unitCount: null, packSizeKg: null, totalKg: billedQtyKg ?? null };
  }

  // Pattern: "10 X 210.0" or "20 X 8" (compare both factors against billedQtyKg to tell packSize vs count!)
  const mul = s.match(/^(\d+(?:\.\d+)?)\s*[X×*]\s*(\d+(?:\.\d+)?)/);
  if (mul) {
    const a = Number(mul[1]);
    const b = Number(mul[2]);
    if (a > 0 && b > 0) {
      const aInt = Number.isInteger(a);
      const bInt = Number.isInteger(b);
      let unitCount: number;
      let packSizeKg: number;

      // In Indian chemical/ink invoices:
      // - Jagriti: "10 X 210.0" (10 drums x 210 kg) -> smaller integer when b has decimal or larger pack
      // - Revex Ink: "20 X 8" (20 kg bucket x 8 buckets) -> smaller count = 8, packSize = 20
      if (!bInt && aInt) {
        unitCount = a;
        packSizeKg = b;
      } else if (!aInt && bInt) {
        unitCount = b;
        packSizeKg = a;
      } else if (a <= b && (billedQtyKg ? Math.abs(a * b - billedQtyKg) <= 5 : true)) {
        // Check common standard drum/bucket weights (180, 200, 205, 210, 25, 20, 50)
        if ([180, 185, 200, 205, 210, 220, 250].includes(b) && a <= 40) {
          unitCount = a;
          packSizeKg = b;
        } else if ([20, 25, 30, 50, 180, 200, 210].includes(a) && b < a) {
          unitCount = b;
          packSizeKg = a;
        } else if (a > 12 && b <= 15) {
          unitCount = b;
          packSizeKg = a;
        } else {
          unitCount = a;
          packSizeKg = b;
        }
      } else {
        unitCount = Math.min(a, b);
        packSizeKg = Math.max(a, b);
      }

      return {
        unitCount: Math.max(1, Math.round(unitCount)),
        packSizeKg: round2(packSizeKg),
        totalKg: round2(a * b),
      };
    }
  }

  // Pattern: "9", "9 R/B/P", "6 ROLLS", "8 DRUMS"
  const countOnly = s.match(/^(\d+)\s*(?:R\/B\/P|ROLLS?|DRUMS?|BAGS?|CONES?|REELS?|NOS|PCS|BUCKETS?)?$/);
  if (countOnly) {
    const cnt = Number(countOnly[1]);
    if (cnt > 0) {
      return {
        unitCount: cnt,
        packSizeKg: billedQtyKg && billedQtyKg > 0 ? round2(billedQtyKg / cnt) : null,
        totalKg: billedQtyKg ?? null,
      };
    }
  }

  return { unitCount: null, packSizeKg: null, totalKg: billedQtyKg ?? null };
}

/**
 * Canonical lookup key for vendor-specific item labels / alias memory.
 */
export function normalizeVendorItemKey(rawDesc: string): string {
  return rawDesc
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .slice(0, 120);
}

export interface VendorInvoiceMathAuditResult {
  computedTaxable: number;
  computedGst: number;
  computedGrandTotal: number;
  maxDelta: number;
  hasMismatch: boolean;
  warnings: string[];
}

export function resolveSplitUnitWeights(r: {
  grossKg?: number | null;
  coreKg?: number | null;
  netKg?: number | null;
}): { grossKg: number; coreKg: number; netKg: number } {
  const rawG = Number(r.grossKg) || 0;
  const rawC = Number(r.coreKg) || 0;
  const rawN = Number(r.netKg) || 0;
  if (rawN > 0) {
    if (rawG > 0 && rawG >= rawC) {
      return {
        grossKg: Number(rawG.toFixed(3)),
        coreKg: Number(rawC.toFixed(3)),
        netKg: Number(rawN.toFixed(3)),
      };
    }
    return {
      grossKg: Number(rawN.toFixed(3)),
      coreKg: 0,
      netKg: Number(rawN.toFixed(3)),
    };
  }
  const derivedNet = Math.max(0, Number((rawG - rawC).toFixed(3)));
  return {
    grossKg: Number(rawG.toFixed(3)),
    coreKg: Number(rawC.toFixed(3)),
    netKg: derivedNet,
  };
}

/**
 * Generates N individual unit weights cleanly matching totalKg (or packSizeKg each when totalKg == 0).
 */
export function distributeWeightAcrossUnits(
  totalKg: number,
  count: number,
  packSizeKg?: number | null
): number[] {
  const n = Math.max(1, Math.min(200, Math.round(count)));
  const cleanTotal = Number((Number(totalKg) || 0).toFixed(3));
  const cleanPack = Number((Number(packSizeKg) || 0).toFixed(3));

  if (cleanPack > 0 && (cleanTotal <= 0 || Math.abs(cleanPack * n - cleanTotal) <= 0.05)) {
    return Array.from({ length: n }, () => cleanPack);
  }
  if (cleanTotal > 0) {
    const each = Number((cleanTotal / n).toFixed(3));
    return Array.from({ length: n }, (_, idx) =>
      idx === n - 1 ? Number((cleanTotal - each * (n - 1)).toFixed(3)) : each
    );
  }
  return Array.from({ length: n }, () => 0);
}

export interface StockReportExportUnit {
  rollNo: string;
  remainingNetKg: number | string;
  remainingMtr?: number | string | null;
  remainingNos?: number | null;
}

export interface StockReportExportRow {
  keyNumber: number;
  categoryName: string;
  skuCode: string;
  displayName: string;
  openingKg: number;
  inwardKg: number;
  productionInKg: number;
  outwardKg: number;
  productionConsumeKg: number;
  closingKg: number;
  openingMtr: number;
  closingMtr: number;
  openingNos: number;
  closingNos: number;
  openingLocked: boolean;
  avgRatePerKg?: number | null;
  closingValueInr?: number | null;
  closingRolls?: ReadonlyArray<StockReportExportUnit>;
}

/**
 * Builds tabular CSV rows for Stock Reports with separate numbered Roll/Drum headings and columns.
 */
export function buildStockReportCsvRows(params: {
  periodLabel: string;
  startDate: string;
  endDate: string;
  rows: ReadonlyArray<StockReportExportRow>;
  summary: {
    itemCount: number;
    totalOpeningKg: number;
    totalInwardKg: number;
    totalProductionInKg: number;
    totalOutwardKg: number;
    totalProductionConsumeKg: number;
    totalClosingKg: number;
    totalOpeningMtr: number;
    totalClosingMtr: number;
    totalOpeningNos: number;
    totalClosingNos: number;
    totalClosingValueInr: number | null;
  };
  includeRates: boolean;
}): Array<Array<string | number>> {
  const { periodLabel, startDate, endDate, rows, summary, includeRates } = params;
  const maxUnits = Math.min(
    100,
    rows.reduce((mx, r) => Math.max(mx, r.closingRolls?.length ?? 0), 0)
  );

  const rollHeaders: string[] = [];
  for (let i = 1; i <= maxUnits; i += 1) {
    rollHeaders.push(
      `Roll/Drum ${i} No`,
      `Roll/Drum ${i} Net (Kg)`,
      `Roll/Drum ${i} Mtr / Nos`
    );
  }

  const headers: Array<string | number> = [
    'KEY #',
    'Category',
    'SKU Code',
    'Specification / Item',
    'Opening Stock (Kg)',
    'Purchase Inward (+Kg)',
    'Balance Return (+Kg)',
    'Store / Dispatch Outward (-Kg)',
    'Prod Use (-Kg)',
    'Closing Stock (Kg)',
    'Opening (Mtr)',
    'Closing (Mtr)',
    'Opening (Nos/Rolls)',
    'Closing (Nos/Rolls/Drums)',
    'Opening Locked',
    ...(includeRates ? ['Avg Rate (INR/Kg)', 'Closing Value (INR)'] : []),
    ...rollHeaders,
  ];

  const dataRows: Array<Array<string | number>> = rows.map((r) => {
    const rollCells: Array<string | number> = [];
    for (let idx = 0; idx < maxUnits; idx += 1) {
      const u = r.closingRolls?.[idx];
      if (!u) {
        rollCells.push('', '', '');
      } else {
        const mtrVal = Number(u.remainingMtr || 0);
        const nosVal = Number(u.remainingNos || 0);
        const mtrOrNos =
          mtrVal > 0 ? `${mtrVal} m` : nosVal > 0 ? `${nosVal} nos` : '';
        rollCells.push(u.rollNo, round2(Number(u.remainingNetKg) || 0), mtrOrNos);
      }
    }

    return [
      r.keyNumber,
      r.categoryName,
      r.skuCode,
      r.displayName,
      r.openingKg,
      r.inwardKg,
      r.productionInKg,
      r.outwardKg,
      r.productionConsumeKg,
      r.closingKg,
      r.openingMtr,
      r.closingMtr,
      r.openingNos,
      r.closingNos,
      r.openingLocked ? 'YES' : 'NO',
      ...(includeRates ? [r.avgRatePerKg ?? '', r.closingValueInr ?? ''] : []),
      ...rollCells,
    ];
  });

  const rollTotalCells: Array<string | number> = [];
  for (let idx = 0; idx < maxUnits; idx += 1) {
    const colSum = Number(
      rows
        .reduce((sum, r) => sum + (Number(r.closingRolls?.[idx]?.remainingNetKg) || 0), 0)
        .toFixed(3)
    );
    rollTotalCells.push('', colSum > 0 ? colSum : '', '');
  }

  const totalRow: Array<string | number> = [
    '',
    'TOTAL',
    `${summary.itemCount} items`,
    '',
    summary.totalOpeningKg,
    summary.totalInwardKg,
    summary.totalProductionInKg,
    summary.totalOutwardKg,
    summary.totalProductionConsumeKg,
    summary.totalClosingKg,
    summary.totalOpeningMtr,
    summary.totalClosingMtr,
    summary.totalOpeningNos,
    summary.totalClosingNos,
    '',
    ...(includeRates ? ['', summary.totalClosingValueInr ?? ''] : []),
    ...rollTotalCells,
  ];

  return [
    [`JPS Cloud ERP — ${periodLabel}`, `Range: ${startDate} to ${endDate}`],
    headers,
    ...dataRows,
    totalRow,
  ];
}

export function computeVendorInvoiceMathAudit(
  items: ReadonlyArray<{
    sNo: number;
    include?: boolean;
    netKg: number;
    ratePerKg: number;
    gstRate?: number;
  }>,
  extras?: {
    freightAmount?: number | null;
    extractedGrandTotal?: number | null;
  }
): VendorInvoiceMathAuditResult {
  let computedTaxable = 0;
  let computedGst = 0;
  const warnings: string[] = [];

  for (const row of items) {
    if (row.include === false) continue;
    const qty = Number(row.netKg) || 0;
    const rate = Number(row.ratePerKg) || 0;
    const gstPct = Number(row.gstRate ?? 18) || 0;
    const tax = round2(qty * rate);
    const gst = round2((tax * gstPct) / 100);
    computedTaxable = round2(computedTaxable + tax);
    computedGst = round2(computedGst + gst);
  }

  const freight = round2(Number(extras?.freightAmount) || 0);
  const freightGst = freight > 0 && computedTaxable > 0 ? round2((freight * (computedGst / computedTaxable))) : 0;
  const computedGrandTotal = round2(computedTaxable + freight + computedGst + freightGst);

  let maxDelta = 0;
  const extGrand = Number(extras?.extractedGrandTotal) || 0;
  if (extGrand > 0 && computedGrandTotal > 0) {
    const delta = round2(Math.abs(computedGrandTotal - extGrand));
    if (delta > Math.max(15, extGrand * 0.015)) {
      maxDelta = delta;
      warnings.push(
        `Invoice total check: computed ₹${computedGrandTotal.toLocaleString('en-IN')} vs document ₹${extGrand.toLocaleString('en-IN')}`
      );
    }
  }

  return {
    computedTaxable,
    computedGst,
    computedGrandTotal,
    maxDelta,
    hasMismatch: warnings.length > 0,
    warnings,
  };
}
