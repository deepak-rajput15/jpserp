import { Prisma } from '@prisma/client';
import { VALUATION_META_BY_CODE, type ValuationType } from '@jps/shared';
import { prisma } from './prisma.js';
import { computeItemValuationsBatch, toCompactValuation } from './itemValuation.js';

export type ReportPeriodType = 'DAILY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
export type YearMode = 'CALENDAR' | 'FY';

export interface ResolvedPeriod {
  periodType: ReportPeriodType;
  yearMode: YearMode;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  label: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const YEAR_RE = /^\d{4}$/;

export function getIstTodayYmd(now = new Date()): string {
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function formatHumanDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function resolveReportPeriod(input: {
  periodType?: string;
  date?: string;
  month?: string;
  year?: string;
  yearMode?: string;
  from?: string;
  to?: string;
}): { ok: true; value: ResolvedPeriod } | { ok: false; error: string } {
  const today = getIstTodayYmd();
  const rawType = (input.periodType || 'MONTHLY').toUpperCase();
  const yearMode: YearMode = (input.yearMode || 'CALENDAR').toUpperCase() === 'FY' ? 'FY' : 'CALENDAR';

  if (rawType === 'DAILY') {
    const d = (input.date || today).trim();
    if (!DATE_RE.test(d)) {
      return { ok: false, error: 'Invalid date format (expected YYYY-MM-DD)' };
    }
    return {
      ok: true,
      value: {
        periodType: 'DAILY',
        yearMode,
        startDate: d,
        endDate: d,
        label: `Daily Stock Report — ${formatHumanDate(d)}`,
      },
    };
  }

  if (rawType === 'MONTHLY') {
    const m = (input.month || today.slice(0, 7)).trim();
    if (!MONTH_RE.test(m)) {
      return { ok: false, error: 'Invalid month format (expected YYYY-MM)' };
    }
    const [yNum, mNum] = m.split('-').map(Number);
    if (mNum < 1 || mNum > 12) {
      return { ok: false, error: 'Month must be between 01 and 12' };
    }
    const lastDay = String(daysInMonth(yNum, mNum)).padStart(2, '0');
    return {
      ok: true,
      value: {
        periodType: 'MONTHLY',
        yearMode,
        startDate: `${m}-01`,
        endDate: `${m}-${lastDay}`,
        label: `Monthly Stock Report — ${formatMonthLabel(m)}`,
      },
    };
  }

  if (rawType === 'YEARLY') {
    const yStr = (input.year || today.slice(0, 4)).trim();
    if (!YEAR_RE.test(yStr)) {
      return { ok: false, error: 'Invalid year format (expected YYYY)' };
    }
    const yNum = Number(yStr);
    if (yearMode === 'FY') {
      const nextY = yNum + 1;
      const fyShort = String(nextY).slice(-2);
      return {
        ok: true,
        value: {
          periodType: 'YEARLY',
          yearMode: 'FY',
          startDate: `${yNum}-04-01`,
          endDate: `${nextY}-03-31`,
          label: `Financial Year Stock Report — FY ${yNum}-${fyShort} (Apr ${yNum} – Mar ${nextY})`,
        },
      };
    }
    return {
      ok: true,
      value: {
        periodType: 'YEARLY',
        yearMode: 'CALENDAR',
        startDate: `${yNum}-01-01`,
        endDate: `${yNum}-12-31`,
        label: `Yearly Stock Report — ${yNum} (Jan – Dec)`,
      },
    };
  }

  if (rawType === 'CUSTOM') {
    const from = (input.from || today.slice(0, 8) + '01').trim();
    const to = (input.to || today).trim();
    if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
      return { ok: false, error: 'Invalid custom date range (expected YYYY-MM-DD)' };
    }
    if (from > to) {
      return { ok: false, error: '"From Date" cannot be after "To Date"' };
    }
    return {
      ok: true,
      value: {
        periodType: 'CUSTOM',
        yearMode,
        startDate: from,
        endDate: to,
        label: `Stock Statement — ${formatHumanDate(from)} to ${formatHumanDate(to)}`,
      },
    };
  }

  return { ok: false, error: 'periodType must be DAILY, MONTHLY, YEARLY or CUSTOM' };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function listDateKeysBetween(startYmd: string, endYmd: string): string[] {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const out: string[] = [];
  while (cur.getTime() <= end.getTime() && out.length <= 400) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

function listMonthKeysBetween(startYmd: string, endYmd: string): string[] {
  let [y, m] = startYmd.slice(0, 7).split('-').map(Number);
  const [ey, em] = endYmd.slice(0, 7).split('-').map(Number);
  const out: string[] = [];
  while ((y < ey || (y === ey && m <= em)) && out.length <= 36) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

export async function generateStockReport(params: {
  period: ResolvedPeriod;
  categoryCode?: string;
  group?: string;
  q?: string;
  scope?: 'ALL' | 'WITH_STOCK_OR_ACTIVITY' | 'MOVEMENTS_ONLY';
  allowRates: boolean;
  valuationType?: ValuationType;
  valuationFromDate?: string;
}) {
  const {
    period,
    categoryCode,
    group,
    q,
    scope = 'ALL',
    allowRates,
    valuationType = 'LATEST_PURCHASE_PRICE',
    valuationFromDate,
  } = params;
  const GROUP_ALIASES: Record<string, string> = {
    RAW_MATERIAL: 'RM',
    FINISHED_GOODS: 'FG',
  };
  const normalizedGroup = group && group !== 'ALL' ? (GROUP_ALIASES[group] || group) : group;
  const { startDate, endDate } = period;
  const searchLower = q?.trim().toLowerCase() || '';

  // Note: entry_date is timestamp without time zone storing UTC -> convert to IST calendar date
  const rawItems = await prisma.$queryRaw<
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
      opening_locked: boolean;
      live_kg: string;
      live_mtr: string;
      live_nos: bigint;
      avg_rate: string | null;
      carried_before_kg: string;
      init_opening_kg: string;
      inward_kg: string;
      prod_in_kg: string;
      outward_kg: string;
      prod_consume_kg: string;
      carried_before_mtr: string;
      init_opening_mtr: string;
      inward_mtr: string;
      prod_in_mtr: string;
      outward_mtr: string;
      prod_consume_mtr: string;
      carried_before_nos: bigint;
      init_opening_nos: bigint;
      inward_nos: bigint;
      prod_in_nos: bigint;
      outward_nos: bigint;
      prod_consume_nos: bigint;
      txn_count: bigint;
    }>
  >`
    WITH sl_agg AS (
      SELECT
        sl.item_id,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date < ${startDate}::date THEN sl.delta_net_kg ELSE 0 END) AS carried_before_kg,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'OPENING' THEN sl.delta_net_kg ELSE 0 END) AS init_opening_kg,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'INWARD' THEN sl.delta_net_kg ELSE 0 END) AS inward_kg,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND (sl.movement_type IN ('PRODUCTION_OUTPUT', 'WASTAGE', 'RETURN') OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_net_kg > 0)) THEN sl.delta_net_kg ELSE 0 END) AS prod_in_kg,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'OUTWARD_ISSUE' AND COALESCE(sl.department_code::text, '') NOT IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING') THEN ABS(sl.delta_net_kg) ELSE 0 END) AS outward_kg,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND (sl.movement_type = 'PRODUCTION_CONSUME' OR (sl.movement_type = 'OUTWARD_ISSUE' AND sl.department_code::text IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING')) OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_net_kg < 0)) THEN ABS(sl.delta_net_kg) ELSE 0 END) AS prod_consume_kg,

        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date < ${startDate}::date THEN sl.delta_mtr ELSE 0 END) AS carried_before_mtr,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'OPENING' THEN sl.delta_mtr ELSE 0 END) AS init_opening_mtr,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'INWARD' THEN sl.delta_mtr ELSE 0 END) AS inward_mtr,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND (sl.movement_type IN ('PRODUCTION_OUTPUT', 'WASTAGE', 'RETURN') OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_mtr > 0)) THEN sl.delta_mtr ELSE 0 END) AS prod_in_mtr,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'OUTWARD_ISSUE' AND COALESCE(sl.department_code::text, '') NOT IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING') THEN ABS(sl.delta_mtr) ELSE 0 END) AS outward_mtr,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND (sl.movement_type = 'PRODUCTION_CONSUME' OR (sl.movement_type = 'OUTWARD_ISSUE' AND sl.department_code::text IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING')) OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_mtr < 0)) THEN ABS(sl.delta_mtr) ELSE 0 END) AS prod_consume_mtr,

        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date < ${startDate}::date THEN sl.delta_nos ELSE 0 END) AS carried_before_nos,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'OPENING' THEN sl.delta_nos ELSE 0 END) AS init_opening_nos,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'INWARD' THEN sl.delta_nos ELSE 0 END) AS inward_nos,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND (sl.movement_type IN ('PRODUCTION_OUTPUT', 'WASTAGE', 'RETURN') OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_nos > 0)) THEN sl.delta_nos ELSE 0 END) AS prod_in_nos,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND sl.movement_type = 'OUTWARD_ISSUE' AND COALESCE(sl.department_code::text, '') NOT IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING') THEN ABS(sl.delta_nos) ELSE 0 END) AS outward_nos,
        SUM(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date AND (sl.movement_type = 'PRODUCTION_CONSUME' OR (sl.movement_type = 'OUTWARD_ISSUE' AND sl.department_code::text IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING')) OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_nos < 0)) THEN ABS(sl.delta_nos) ELSE 0 END) AS prod_consume_nos,

        COUNT(CASE WHEN (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date THEN 1 END) AS txn_count
      FROM stock_ledgers sl
      WHERE sl.movement_type <> 'WASTAGE' OR sl.stock_unit_id IS NOT NULL
      GROUP BY sl.item_id
    ),
    live_agg AS (
      SELECT
        su.item_id,
        SUM(su.remaining_net_kg) AS live_kg,
        SUM(su.remaining_mtr) AS live_mtr,
        SUM(su.remaining_nos) AS live_nos,
        MAX(su.rate_per_kg) FILTER (WHERE su.rate_per_kg IS NOT NULL AND su.rate_per_kg > 0) AS unit_rate
      FROM stock_units su
      WHERE su.status IN ('IN_STOCK', 'PARTIAL')
      GROUP BY su.item_id
    ),
    rate_agg AS (
      SELECT DISTINCT ON (ivr.item_id)
        ivr.item_id,
        ivr.rate_per_unit
      FROM item_vendor_rates ivr
      WHERE ivr.rate_per_unit > 0
      ORDER BY ivr.item_id, ivr.updated_at DESC
    )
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
      (os.locked_at IS NOT NULL) AS opening_locked,
      COALESCE(la.live_kg, 0)::text AS live_kg,
      COALESCE(la.live_mtr, 0)::text AS live_mtr,
      COALESCE(la.live_nos, 0)::bigint AS live_nos,
      COALESCE(la.unit_rate, ra.rate_per_unit)::text AS avg_rate,
      COALESCE(sa.carried_before_kg, 0)::text AS carried_before_kg,
      COALESCE(sa.init_opening_kg, 0)::text AS init_opening_kg,
      COALESCE(sa.inward_kg, 0)::text AS inward_kg,
      COALESCE(sa.prod_in_kg, 0)::text AS prod_in_kg,
      COALESCE(sa.outward_kg, 0)::text AS outward_kg,
      COALESCE(sa.prod_consume_kg, 0)::text AS prod_consume_kg,
      COALESCE(sa.carried_before_mtr, 0)::text AS carried_before_mtr,
      COALESCE(sa.init_opening_mtr, 0)::text AS init_opening_mtr,
      COALESCE(sa.inward_mtr, 0)::text AS inward_mtr,
      COALESCE(sa.prod_in_mtr, 0)::text AS prod_in_mtr,
      COALESCE(sa.outward_mtr, 0)::text AS outward_mtr,
      COALESCE(sa.prod_consume_mtr, 0)::text AS prod_consume_mtr,
      COALESCE(sa.carried_before_nos, 0)::bigint AS carried_before_nos,
      COALESCE(sa.init_opening_nos, 0)::bigint AS init_opening_nos,
      COALESCE(sa.inward_nos, 0)::bigint AS inward_nos,
      COALESCE(sa.prod_in_nos, 0)::bigint AS prod_in_nos,
      COALESCE(sa.outward_nos, 0)::bigint AS outward_nos,
      COALESCE(sa.prod_consume_nos, 0)::bigint AS prod_consume_nos,
      COALESCE(sa.txn_count, 0)::bigint AS txn_count
    FROM items i
    JOIN categories c ON c.id = i.category_id
    LEFT JOIN opening_stocks os ON os.item_id = i.id
    LEFT JOIN sl_agg sa ON sa.item_id = i.id
    LEFT JOIN live_agg la ON la.item_id = i.id
    LEFT JOIN rate_agg ra ON ra.item_id = i.id
    WHERE i.is_active = true
    ORDER BY c.key_number ASC, i.display_name ASC
  `;

  const valuationMap =
    allowRates && rawItems.length > 0
      ? await computeItemValuationsBatch(
          prisma,
          rawItems.map((r) => r.item_id),
          {
            valuationType,
            fromDate: valuationFromDate,
          }
        )
      : null;

  const allMapped = rawItems
    .map((r) => {
      const openingKg = round3(Number(r.carried_before_kg) + Number(r.init_opening_kg));
      const inwardKg = round3(Number(r.inward_kg));
      const productionInKg = round3(Number(r.prod_in_kg));
      const outwardKg = round3(Number(r.outward_kg));
      const productionConsumeKg = round3(Number(r.prod_consume_kg));
      const closingKg = round3(openingKg + inwardKg + productionInKg - outwardKg - productionConsumeKg);

      const openingMtr = round2(Number(r.carried_before_mtr) + Number(r.init_opening_mtr));
      const inwardMtr = round2(Number(r.inward_mtr));
      const productionInMtr = round2(Number(r.prod_in_mtr));
      const outwardMtr = round2(Number(r.outward_mtr));
      const productionConsumeMtr = round2(Number(r.prod_consume_mtr));
      const closingMtr = round2(openingMtr + inwardMtr + productionInMtr - outwardMtr - productionConsumeMtr);

      const openingNos = Number(r.carried_before_nos) + Number(r.init_opening_nos);
      const inwardNos = Number(r.inward_nos);
      const productionInNos = Number(r.prod_in_nos);
      const outwardNos = Number(r.outward_nos);
      const productionConsumeNos = Number(r.prod_consume_nos);
      const closingNos = openingNos + inwardNos + productionInNos - outwardNos - productionConsumeNos;

      const itemVal = valuationMap?.get(r.item_id) ?? null;
      const fallbackRate = r.avg_rate ? Number(r.avg_rate) : null;
      const resolvedRate =
        itemVal != null ? itemVal.selectedRate : fallbackRate && fallbackRate > 0 ? round2(fallbackRate) : null;
      const avgRatePerKg = allowRates && resolvedRate != null && resolvedRate > 0 ? round2(resolvedRate) : null;
      const closingValueInr =
        avgRatePerKg != null ? round2(Math.max(0, closingKg) * avgRatePerKg) : null;

      return {
        itemId: r.item_id,
        skuCode: r.sku_code,
        displayName: r.display_name,
        aliases: r.aliases ?? [],
        poDescriptions: r.po_descriptions ?? [],
        baseUom: r.base_uom,
        secondaryUom: r.secondary_uom,
        minStockAlert: Number(r.min_stock_alert),
        categoryCode: r.category_code,
        categoryName: r.category_name,
        categoryGroup: r.category_group,
        keyNumber: r.key_number,
        openingLocked: r.opening_locked,
        openingKg,
        inwardKg,
        productionInKg,
        outwardKg,
        productionConsumeKg,
        closingKg,
        liveKg: round3(Number(r.live_kg)),
        openingMtr,
        inwardMtr,
        productionInMtr,
        outwardMtr,
        productionConsumeMtr,
        closingMtr,
        openingNos,
        inwardNos,
        productionInNos,
        outwardNos,
        productionConsumeNos,
        closingNos,
        txnCount: Number(r.txn_count),
        avgRatePerKg,
        valuationRate: avgRatePerKg,
        valuationSource: allowRates ? itemVal?.selectedSource ?? null : null,
        valuation: allowRates ? toCompactValuation(itemVal) : null,
        closingValueInr,
      };
    })
    .filter((row) => {
      if (categoryCode && categoryCode !== 'ALL' && row.categoryCode !== categoryCode) return false;
      if (normalizedGroup && normalizedGroup !== 'ALL' && row.categoryGroup !== normalizedGroup) return false;
      if (
        searchLower &&
        !row.displayName.toLowerCase().includes(searchLower) &&
        !row.skuCode.toLowerCase().includes(searchLower) &&
        !(row.aliases ?? []).some((a) => a.toLowerCase().includes(searchLower)) &&
        !(row.poDescriptions ?? []).some((d) => d.toLowerCase().includes(searchLower))
      ) {
        return false;
      }
      if (scope === 'WITH_STOCK_OR_ACTIVITY') {
        const anyVal =
          Math.abs(row.openingKg) > 0.001 ||
          Math.abs(row.inwardKg) > 0.001 ||
          Math.abs(row.productionInKg) > 0.001 ||
          Math.abs(row.outwardKg) > 0.001 ||
          Math.abs(row.productionConsumeKg) > 0.001 ||
          Math.abs(row.closingKg) > 0.001 ||
          row.openingNos !== 0 ||
          row.closingNos !== 0;
        if (!anyVal) return false;
      } else if (scope === 'MOVEMENTS_ONLY') {
        const hasPeriodActivity =
          row.inwardKg > 0 ||
          row.productionInKg > 0 ||
          row.outwardKg > 0 ||
          row.productionConsumeKg > 0 ||
          row.txnCount > 0;
        if (!hasPeriodActivity) return false;
      }
      return true;
    });

  // Totals summary across matching items
  const summary = allMapped.reduce(
    (acc, r) => {
      acc.itemCount += 1;
      acc.totalOpeningKg = round3(acc.totalOpeningKg + r.openingKg);
      acc.totalInwardKg = round3(acc.totalInwardKg + r.inwardKg);
      acc.totalProductionInKg = round3(acc.totalProductionInKg + r.productionInKg);
      acc.totalOutwardKg = round3(acc.totalOutwardKg + r.outwardKg);
      acc.totalProductionConsumeKg = round3(acc.totalProductionConsumeKg + r.productionConsumeKg);
      acc.totalClosingKg = round3(acc.totalClosingKg + r.closingKg);
      acc.totalOpeningMtr = round2(acc.totalOpeningMtr + r.openingMtr);
      acc.totalClosingMtr = round2(acc.totalClosingMtr + r.closingMtr);
      acc.totalOpeningNos += r.openingNos;
      acc.totalClosingNos += r.closingNos;
      if (allowRates && r.closingValueInr != null) {
        acc.totalClosingValueInr = round2((acc.totalClosingValueInr ?? 0) + r.closingValueInr);
      }
      return acc;
    },
    {
      itemCount: 0,
      totalOpeningKg: 0,
      totalInwardKg: 0,
      totalProductionInKg: 0,
      totalOutwardKg: 0,
      totalProductionConsumeKg: 0,
      totalClosingKg: 0,
      totalOpeningMtr: 0,
      totalClosingMtr: 0,
      totalOpeningNos: 0,
      totalClosingNos: 0,
      totalClosingValueInr: allowRates ? (0 as number | null) : (null as number | null),
    }
  );

  // Category-wise rollup
  const catMap = new Map<
    string,
    {
      keyNumber: number;
      categoryCode: string;
      categoryName: string;
      categoryGroup: string;
      itemCount: number;
      openingKg: number;
      inwardKg: number;
      productionInKg: number;
      outwardKg: number;
      productionConsumeKg: number;
      closingKg: number;
      closingValueInr: number | null;
    }
  >();
  for (const r of allMapped) {
    const existing = catMap.get(r.categoryCode) ?? {
      keyNumber: r.keyNumber,
      categoryCode: r.categoryCode,
      categoryName: r.categoryName,
      categoryGroup: r.categoryGroup,
      itemCount: 0,
      openingKg: 0,
      inwardKg: 0,
      productionInKg: 0,
      outwardKg: 0,
      productionConsumeKg: 0,
      closingKg: 0,
      closingValueInr: allowRates ? 0 : null,
    };
    existing.itemCount += 1;
    existing.openingKg = round3(existing.openingKg + r.openingKg);
    existing.inwardKg = round3(existing.inwardKg + r.inwardKg);
    existing.productionInKg = round3(existing.productionInKg + r.productionInKg);
    existing.outwardKg = round3(existing.outwardKg + r.outwardKg);
    existing.productionConsumeKg = round3(existing.productionConsumeKg + r.productionConsumeKg);
    existing.closingKg = round3(existing.closingKg + r.closingKg);
    if (allowRates && r.closingValueInr != null) {
      existing.closingValueInr = round2((existing.closingValueInr ?? 0) + r.closingValueInr);
    }
    catMap.set(r.categoryCode, existing);
  }
  const categorySummary = Array.from(catMap.values()).sort((a, b) => a.keyNumber - b.keyNumber);

  // Timeline Breakdown (Month-wise for Yearly / >65 day Custom, Day-wise for Monthly / <=65 day Custom)
  const matchedItemIds = allMapped.map((r) => r.itemId);
  const useMonthlyBuckets =
    period.periodType === 'YEARLY' ||
    (period.periodType === 'CUSTOM' && listDateKeysBetween(startDate, endDate).length > 65);

  const bucketKeys =
    period.periodType === 'DAILY'
      ? [startDate]
      : useMonthlyBuckets
        ? listMonthKeysBetween(startDate, endDate)
        : listDateKeysBetween(startDate, endDate);

  let timeline: Array<{
    bucket: string;
    label: string;
    openingKg: number;
    inwardKg: number;
    productionInKg: number;
    outwardKg: number;
    productionConsumeKg: number;
    closingKg: number;
    txnCount: number;
  }> = [];

  if (matchedItemIds.length > 0 && bucketKeys.length > 0) {
    const idArraySql = Prisma.join(matchedItemIds.map((id) => Prisma.sql`${id}`));

    const beforeRows = await prisma.$queryRaw<Array<{ carried_kg: string }>>`
      SELECT COALESCE(SUM(sl.delta_net_kg), 0)::text AS carried_kg
      FROM stock_ledgers sl
      WHERE sl.item_id IN (${idArraySql})
        AND (sl.movement_type <> 'WASTAGE' OR sl.stock_unit_id IS NOT NULL)
        AND (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date < ${startDate}::date
    `;
    let runningBalance = round3(Number(beforeRows[0]?.carried_kg ?? 0));

    const bucketExpr = useMonthlyBuckets
      ? Prisma.sql`to_char((sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM')`
      : Prisma.sql`to_char((sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')`;

    const bucketRows = await prisma.$queryRaw<
      Array<{
        bucket: string;
        init_opening_kg: string;
        inward_kg: string;
        prod_in_kg: string;
        outward_kg: string;
        prod_consume_kg: string;
        txn_count: bigint;
      }>
    >`
      SELECT
        ${bucketExpr} AS bucket,
        COALESCE(SUM(CASE WHEN sl.movement_type = 'OPENING' THEN sl.delta_net_kg ELSE 0 END), 0)::text AS init_opening_kg,
        COALESCE(SUM(CASE WHEN sl.movement_type = 'INWARD' THEN sl.delta_net_kg ELSE 0 END), 0)::text AS inward_kg,
        COALESCE(SUM(CASE WHEN sl.movement_type IN ('PRODUCTION_OUTPUT', 'WASTAGE', 'RETURN') OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_net_kg > 0) THEN sl.delta_net_kg ELSE 0 END), 0)::text AS prod_in_kg,
        COALESCE(SUM(CASE WHEN sl.movement_type = 'OUTWARD_ISSUE' AND COALESCE(sl.department_code::text, '') NOT IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING') THEN ABS(sl.delta_net_kg) ELSE 0 END), 0)::text AS outward_kg,
        COALESCE(SUM(CASE WHEN sl.movement_type = 'PRODUCTION_CONSUME' OR (sl.movement_type = 'OUTWARD_ISSUE' AND sl.department_code::text IN ('EXTRUSION_LOOMS', 'LAMINATION_PRINTING', 'CUTTING_STITCHING')) OR (sl.movement_type = 'ADJUSTMENT' AND sl.delta_net_kg < 0) THEN ABS(sl.delta_net_kg) ELSE 0 END), 0)::text AS prod_consume_kg,
        COUNT(*)::bigint AS txn_count
      FROM stock_ledgers sl
      WHERE sl.item_id IN (${idArraySql})
        AND (sl.movement_type <> 'WASTAGE' OR sl.stock_unit_id IS NOT NULL)
        AND (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const bucketMap = new Map(bucketRows.map((b) => [b.bucket, b]));
    timeline = bucketKeys.map((key) => {
      const b = bucketMap.get(key);
      const initOpening = b ? round3(Number(b.init_opening_kg)) : 0;
      const inwardKg = b ? round3(Number(b.inward_kg)) : 0;
      const productionInKg = b ? round3(Number(b.prod_in_kg)) : 0;
      const outwardKg = b ? round3(Number(b.outward_kg)) : 0;
      const productionConsumeKg = b ? round3(Number(b.prod_consume_kg)) : 0;
      const openingKg = round3(runningBalance + initOpening);
      const closingKg = round3(openingKg + inwardKg + productionInKg - outwardKg - productionConsumeKg);
      runningBalance = closingKg;

      const label = useMonthlyBuckets
        ? new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1)).toLocaleDateString(
            'en-IN',
            { month: 'short', year: 'numeric', timeZone: 'UTC' }
          )
        : formatHumanDate(key);

      return {
        bucket: key,
        label,
        openingKg,
        inwardKg,
        productionInKg,
        outwardKg,
        productionConsumeKg,
        closingKg,
        txnCount: b ? Number(b.txn_count) : 0,
      };
    });
  }

  // Movements list for the period (especially helpful in Daily / Monthly / Custom drill-down)
  let periodMovements: Array<{
    id: string;
    movementType: string;
    entryDate: string;
    istDate: string;
    skuCode: string;
    displayName: string;
    categoryName: string;
    rollNo: string | null;
    challanNo: string | null;
    departmentCode: string | null;
    jobName: string | null;
    vendorName: string | null;
    deltaNetKg: number;
    closingNetKg: number;
    deltaMtr: number;
    deltaNos: number;
    remarks: string | null;
    createdByName: string | null;
  }> = [];

  const closingRollsMap = new Map<
    string,
    Array<{
      id: string;
      rollNo: string;
      remainingNetKg: number;
      remainingMtr: number;
      remainingNos: number;
    }>
  >();

  if (matchedItemIds.length > 0) {
    const idArraySql = Prisma.join(matchedItemIds.map((id) => Prisma.sql`${id}`));

    const unitClosingRows = await prisma.$queryRaw<
      Array<{
        item_id: string;
        stock_unit_id: string;
        roll_no: string;
        unit_net_kg: string;
        unit_mtr: string;
        unit_nos: bigint;
      }>
    >`
      SELECT
        sl.item_id,
        su.id AS stock_unit_id,
        su.roll_no,
        SUM(sl.delta_net_kg)::text AS unit_net_kg,
        SUM(sl.delta_mtr)::text AS unit_mtr,
        GREATEST(SUM(sl.delta_nos), 0)::bigint AS unit_nos
      FROM stock_ledgers sl
      JOIN stock_units su ON su.id = sl.stock_unit_id
      WHERE sl.item_id IN (${idArraySql})
        AND (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date <= ${endDate}::date
      GROUP BY sl.item_id, su.id, su.roll_no
      HAVING SUM(sl.delta_net_kg) > 0.001
    `;

    for (const ur of unitClosingRows) {
      const list = closingRollsMap.get(ur.item_id) ?? [];
      list.push({
        id: ur.stock_unit_id,
        rollNo: ur.roll_no,
        remainingNetKg: round3(Number(ur.unit_net_kg)),
        remainingMtr: round2(Number(ur.unit_mtr)),
        remainingNos: Number(ur.unit_nos),
      });
      closingRollsMap.set(ur.item_id, list);
    }
    for (const list of closingRollsMap.values()) {
      list.sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
    }

    const mRows = await prisma.$queryRaw<
      Array<{
        id: string;
        movement_type: string;
        entry_date: Date;
        ist_date: string;
        sku_code: string;
        display_name: string;
        category_name: string;
        roll_no: string | null;
        challan_no: string | null;
        department_code: string | null;
        job_name: string | null;
        vendor_name: string | null;
        delta_net_kg: string;
        closing_net_kg: string;
        delta_mtr: string;
        delta_nos: number;
        remarks: string | null;
        created_by_name: string | null;
      }>
    >`
      SELECT
        sl.id,
        sl.movement_type::text AS movement_type,
        sl.entry_date,
        to_char((sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD') AS ist_date,
        i.sku_code,
        i.display_name,
        c.name AS category_name,
        su.roll_no,
        sl.challan_no,
        sl.department_code::text AS department_code,
        sl.job_name,
        p.name AS vendor_name,
        sl.delta_net_kg::text,
        sl.closing_net_kg::text,
        sl.delta_mtr::text,
        sl.delta_nos,
        sl.remarks,
        u.name AS created_by_name
      FROM stock_ledgers sl
      JOIN items i ON i.id = sl.item_id
      JOIN categories c ON c.id = i.category_id
      LEFT JOIN stock_units su ON su.id = sl.stock_unit_id
      LEFT JOIN parties p ON p.id = sl.vendor_id
      LEFT JOIN users u ON u.id = sl.created_by_id
      WHERE sl.item_id IN (${idArraySql})
        AND (sl.movement_type <> 'WASTAGE' OR sl.stock_unit_id IS NOT NULL)
        AND (sl.entry_date AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${startDate}::date AND ${endDate}::date
      ORDER BY sl.entry_date DESC, sl.created_at DESC
      LIMIT 300
    `;

    periodMovements = mRows.map((m) => ({
      id: m.id,
      movementType: m.movement_type,
      entryDate: m.entry_date.toISOString(),
      istDate: m.ist_date,
      skuCode: m.sku_code,
      displayName: m.display_name,
      categoryName: m.category_name,
      rollNo: m.roll_no,
      challanNo: m.challan_no,
      departmentCode: m.department_code,
      jobName: m.job_name,
      vendorName: m.vendor_name,
      deltaNetKg: round3(Number(m.delta_net_kg)),
      closingNetKg: round3(Number(m.closing_net_kg)),
      deltaMtr: round2(Number(m.delta_mtr)),
      deltaNos: m.delta_nos,
      remarks: m.remarks,
      createdByName: m.created_by_name,
    }));
  }

  const enrichedRows = allMapped.map((r) => ({
    ...r,
    closingRolls: closingRollsMap.get(r.itemId) ?? [],
  }));

  const valMeta = VALUATION_META_BY_CODE.get(valuationType);
  return {
    period,
    timelineUnit: useMonthlyBuckets ? ('MONTH' as const) : ('DAY' as const),
    valuationMeta: allowRates
      ? {
          valuationType,
          label: valMeta?.label ?? 'Latest purchase price',
          shortLabel: valMeta?.shortLabel ?? 'Latest Price',
          fromDate: valuationFromDate ?? null,
        }
      : null,
    summary,
    categorySummary,
    rows: enrichedRows,
    timeline,
    periodMovements,
  };
}
