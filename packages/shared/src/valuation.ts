import { z } from 'zod';

export const VALUATION_TYPES = [
  'FROM_BEGINNING_AVG',
  'LATEST_PURCHASE_PRICE',
  'PRESENT_MARKET_PRICE',
  'THIS_MONTH_AVG',
  'QUARTERLY_AVG',
  'ANNUAL_AVG',
  'FROM_DATE_AVG',
  'LOWEST',
  'HIGHEST',
] as const;

export type ValuationType = (typeof VALUATION_TYPES)[number];

export interface ValuationTypeMeta {
  code: ValuationType;
  label: string;
  shortLabel: string;
  tag: string;
  description: string;
  needsDate?: boolean;
  isManual?: boolean;
}

export const VALUATION_TYPE_META: readonly ValuationTypeMeta[] = [
  {
    code: 'LATEST_PURCHASE_PRICE',
    label: 'Latest purchase price',
    shortLabel: 'Latest Price',
    tag: 'Latest',
    description: 'Most recent purchase/GRN or non-cancelled PO rate',
  },
  {
    code: 'FROM_BEGINNING_AVG',
    label: 'From beginning average',
    shortLabel: 'All-Time Avg',
    tag: 'All Avg',
    description: 'Weighted average of all purchase rates from start',
  },
  {
    code: 'PRESENT_MARKET_PRICE',
    label: 'Present market price (manual feed)',
    shortLabel: 'Market Price',
    tag: 'Market',
    description: 'Manually entered current market rate for this item',
    isManual: true,
  },
  {
    code: 'THIS_MONTH_AVG',
    label: 'This month average',
    shortLabel: 'This Month Avg',
    tag: 'Month Avg',
    description: 'Weighted average of purchases in current IST month',
  },
  {
    code: 'QUARTERLY_AVG',
    label: 'Qtrly average',
    shortLabel: 'Qtrly Avg',
    tag: 'Qtr Avg',
    description: 'Weighted average of purchases in current quarter',
  },
  {
    code: 'ANNUAL_AVG',
    label: 'Annual average',
    shortLabel: 'Annual Avg',
    tag: 'FY Avg',
    description: 'Weighted average of purchases in current FY (Apr–Mar)',
  },
  {
    code: 'FROM_DATE_AVG',
    label: 'From particular date average',
    shortLabel: 'From Date Avg',
    tag: 'Date Avg',
    description: 'Weighted average of purchases from chosen date onwards',
    needsDate: true,
  },
  {
    code: 'LOWEST',
    label: 'Lowest',
    shortLabel: 'Lowest',
    tag: 'Min',
    description: 'Lowest recorded historical purchase rate',
  },
  {
    code: 'HIGHEST',
    label: 'Highest',
    shortLabel: 'Highest',
    tag: 'Max',
    description: 'Highest recorded historical purchase rate',
  },
] as const;

export const VALUATION_META_BY_CODE = new Map<ValuationType, ValuationTypeMeta>(
  VALUATION_TYPE_META.map((m) => [m.code, m])
);

export const valuationTypeSchema = z.enum(VALUATION_TYPES);

export const updateMarketPriceSchema = z.object({
  presentMarketPrice: z.number().finite().min(0).max(10_000_000).nullable(),
  remarks: z.string().max(240).trim().optional(),
});

export interface PriceObservation {
  rate: number;
  qty: number;
  dateYmd: string; // YYYY-MM-DD (IST)
  source: 'GRN' | 'PO' | 'VENDOR_RATE' | 'OPENING';
  ref?: string | null;
}

export interface ItemValuationMetric {
  value: number | null;
  count: number;
  source: string | null;
  dateRange: string | null;
  refDate: string | null;
}

export interface ItemValuationSummary {
  itemId: string;
  selectedType: ValuationType;
  selectedRate: number | null;
  selectedSource: string | null;
  presentMarketPrice: number | null;
  marketPriceUpdatedAt: string | null;
  fromDate: string;
  observationsCount: number;
  values: Record<ValuationType, ItemValuationMetric>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getValuationIstToday(now = new Date()): string {
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function shiftYmdDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function getValuationPeriodBounds(nowIstYmd: string) {
  const y = Number(nowIstYmd.slice(0, 4));
  const m = Number(nowIstYmd.slice(5, 7));

  const monthStart = `${y}-${String(m).padStart(2, '0')}-01`;

  // Standard 3-month quarter boundaries (Apr–Jun, Jul–Sep, Oct–Dec, Jan–Mar)
  const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
  const qStart = `${y}-${String(qStartMonth).padStart(2, '0')}-01`;
  const fyQLabel =
    qStartMonth === 4 ? 'Q1' : qStartMonth === 7 ? 'Q2' : qStartMonth === 10 ? 'Q3' : 'Q4';

  // Indian Financial Year: Apr 1 to Mar 31
  const fyStartYear = m >= 4 ? y : y - 1;
  const fyStart = `${fyStartYear}-04-01`;
  const fyEnd = `${fyStartYear + 1}-03-31`;
  const fyLabel = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;

  return {
    today: nowIstYmd,
    monthStart,
    qStart,
    quarterLabel: `${fyQLabel} (${qStart} → ${nowIstYmd})`,
    fyStart,
    fyEnd,
    fyLabel,
  };
}

function computeWeightedAvg(obs: PriceObservation[], dateRange: string | null): ItemValuationMetric {
  const valid = obs.filter((o) => Number.isFinite(o.rate) && o.rate > 0);
  if (valid.length === 0) {
    return { value: null, count: 0, source: null, dateRange, refDate: null };
  }
  const hasQty = valid.some((o) => Number.isFinite(o.qty) && o.qty > 0);
  let rate: number;
  if (hasQty) {
    let wSum = 0;
    let qSum = 0;
    for (const o of valid) {
      const w = o.qty > 0 ? o.qty : 1;
      wSum += o.rate * w;
      qSum += w;
    }
    rate = qSum > 0 ? wSum / qSum : 0;
  } else {
    rate = valid.reduce((s, o) => s + o.rate, 0) / valid.length;
  }
  const sources = Array.from(new Set(valid.map((o) => o.source))).join('+');
  const sortedDates = valid.map((o) => o.dateYmd).sort();
  return {
    value: round2(rate),
    count: valid.length,
    source: sources,
    dateRange: dateRange || `${sortedDates[0]} → ${sortedDates[sortedDates.length - 1]}`,
    refDate: sortedDates[sortedDates.length - 1] ?? null,
  };
}

/**
 * Prefer actual GRN stock_unit observations; fall back to PO lines, then vendor rate cards,
 * then opening balances when no GRN/PO prices exist in the primary pool.
 */
function pickPrimaryPool(allObs: PriceObservation[]): PriceObservation[] {
  const valid = allObs.filter((o) => Number.isFinite(o.rate) && o.rate > 0);
  const grnAndPo = valid.filter((o) => o.source === 'GRN' || o.source === 'PO');
  if (grnAndPo.length > 0) return grnAndPo;
  const withOpening = valid.filter((o) => o.source === 'OPENING');
  if (withOpening.length > 0) return withOpening;
  return valid.filter((o) => o.source === 'VENDOR_RATE');
}

export function computeValuationFromObservations(params: {
  itemId: string;
  observations: PriceObservation[];
  presentMarketPrice: number | null;
  marketPriceUpdatedAt: string | null;
  selectedType?: ValuationType;
  fromDate?: string | null;
  nowIstYmd?: string;
}): ItemValuationSummary {
  const nowIstYmd =
    params.nowIstYmd && DATE_RE.test(params.nowIstYmd) ? params.nowIstYmd : getValuationIstToday();
  const bounds = getValuationPeriodBounds(nowIstYmd);
  const effectiveFromDate =
    params.fromDate && DATE_RE.test(params.fromDate.trim())
      ? params.fromDate.trim()
      : shiftYmdDays(nowIstYmd, -30);

  const selectedType: ValuationType =
    params.selectedType && VALUATION_META_BY_CODE.has(params.selectedType)
      ? params.selectedType
      : 'LATEST_PURCHASE_PRICE';

  const primaryPool = pickPrimaryPool(params.observations);
  const sortedNewest = [...primaryPool].sort((a, b) => b.dateYmd.localeCompare(a.dateYmd));

  // If no GRN/PO/Opening rows fall inside a period, keep value null (honest empty period)
  const monthObs = primaryPool.filter((o) => o.dateYmd >= bounds.monthStart && o.dateYmd <= bounds.today);
  const qtrObs = primaryPool.filter((o) => o.dateYmd >= bounds.qStart && o.dateYmd <= bounds.today);
  const fyObs = primaryPool.filter((o) => o.dateYmd >= bounds.fyStart && o.dateYmd <= bounds.fyEnd);
  const fromDateObs = primaryPool.filter((o) => o.dateYmd >= effectiveFromDate);

  let latestMetric: ItemValuationMetric = { value: null, count: 0, source: null, dateRange: null, refDate: null };
  if (sortedNewest.length > 0) {
    // Prefer latest GRN/PO over opening/vendor on the same day
    const latestDate = sortedNewest[0].dateYmd;
    const rank = (s: PriceObservation['source']) =>
      s === 'GRN' ? 3 : s === 'PO' ? 2 : s === 'OPENING' ? 1 : 0;
    const best = sortedNewest
      .filter((o) => o.dateYmd === latestDate)
      .sort((a, b) => rank(b.source) - rank(a.source))[0];
    latestMetric = {
      value: round2(best.rate),
      count: sortedNewest.length,
      source: best.source,
      dateRange: best.ref ? `${best.ref}` : best.dateYmd,
      refDate: best.dateYmd,
    };
  }

  let lowestMetric: ItemValuationMetric = { value: null, count: 0, source: null, dateRange: null, refDate: null };
  let highestMetric: ItemValuationMetric = { value: null, count: 0, source: null, dateRange: null, refDate: null };
  if (primaryPool.length > 0) {
    let minObs = primaryPool[0];
    let maxObs = primaryPool[0];
    for (const o of primaryPool) {
      if (o.rate < minObs.rate) minObs = o;
      if (o.rate > maxObs.rate) maxObs = o;
    }
    lowestMetric = {
      value: round2(minObs.rate),
      count: primaryPool.length,
      source: minObs.source,
      dateRange: minObs.dateYmd,
      refDate: minObs.dateYmd,
    };
    highestMetric = {
      value: round2(maxObs.rate),
      count: primaryPool.length,
      source: maxObs.source,
      dateRange: maxObs.dateYmd,
      refDate: maxObs.dateYmd,
    };
  }

  const mktNum =
    params.presentMarketPrice != null && Number.isFinite(params.presentMarketPrice) && params.presentMarketPrice >= 0
      ? round2(params.presentMarketPrice)
      : null;

  const marketMetric: ItemValuationMetric = {
    value: mktNum,
    count: mktNum != null ? 1 : 0,
    source: mktNum != null ? 'MANUAL_MARKET' : null,
    dateRange: params.marketPriceUpdatedAt ? params.marketPriceUpdatedAt.slice(0, 10) : null,
    refDate: params.marketPriceUpdatedAt ? params.marketPriceUpdatedAt.slice(0, 10) : null,
  };

  const values: Record<ValuationType, ItemValuationMetric> = {
    FROM_BEGINNING_AVG: computeWeightedAvg(primaryPool, null),
    LATEST_PURCHASE_PRICE: latestMetric,
    PRESENT_MARKET_PRICE: marketMetric,
    THIS_MONTH_AVG: computeWeightedAvg(monthObs, `${bounds.monthStart} → ${bounds.today}`),
    QUARTERLY_AVG: computeWeightedAvg(qtrObs, bounds.quarterLabel),
    ANNUAL_AVG: computeWeightedAvg(fyObs, `${bounds.fyLabel} (${bounds.fyStart} → ${bounds.fyEnd})`),
    FROM_DATE_AVG: computeWeightedAvg(fromDateObs, `${effectiveFromDate} → ${bounds.today}`),
    LOWEST: lowestMetric,
    HIGHEST: highestMetric,
  };

  const picked = values[selectedType];

  return {
    itemId: params.itemId,
    selectedType,
    selectedRate: picked.value,
    selectedSource: picked.source,
    presentMarketPrice: mktNum,
    marketPriceUpdatedAt: params.marketPriceUpdatedAt,
    fromDate: effectiveFromDate,
    observationsCount: primaryPool.length,
    values,
  };
}
