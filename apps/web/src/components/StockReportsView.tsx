import React, { useEffect, useMemo, useState } from 'react';
import {
  DEPARTMENT_LABELS,
  KEY_CATEGORIES,
  buildStockReportCsvRows,
  type DepartmentCode,
  type ValuationType,
} from '@jps/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Download,
  History,
  Layers,
  Lock,
  Package,
  Printer,
  RefreshCw,
  Search,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { ErpBanner, ErpSelect, erpControlClass } from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpExcelButton, ErpTableCard, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';
import { getCategoryUnitMeta } from './erp/PlasticFilmRollsEditor';
import { RollsDetailsTooltip, type RollTooltipEntry } from './erp/RollsDetailsTooltip';
import {
  ItemValuationCell,
  ValuationTypeSelector,
  getDefaultValuationFromDate,
} from './erp/ItemValuationKit';

type PeriodType = 'DAILY' | 'MONTHLY' | 'YEARLY' | 'CUSTOM';
type YearMode = 'CALENDAR' | 'FY';
type ScopeMode = 'WITH_STOCK_OR_ACTIVITY' | 'MOVEMENTS_ONLY' | 'ALL';
type ReportSubTab = 'items' | 'timeline' | 'categories' | 'movements';

interface StockReportItemRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  aliases: string[];
  poDescriptions?: string[];
  baseUom: string;
  secondaryUom: string | null;
  minStockAlert: number;
  categoryCode: string;
  categoryName: string;
  categoryGroup: string;
  keyNumber: number;
  openingLocked: boolean;
  openingKg: number;
  inwardKg: number;
  productionInKg: number;
  outwardKg: number;
  productionConsumeKg: number;
  closingKg: number;
  liveKg: number;
  openingMtr: number;
  closingMtr: number;
  openingNos: number;
  closingNos: number;
  closingRolls?: RollTooltipEntry[];
  txnCount: number;
  avgRatePerKg: number | null;
  valuationRate?: number | null;
  valuationSource?: string | null;
  closingValueInr: number | null;
}

function formatClosingUnitsSummary(rolls?: RollTooltipEntry[]): string {
  if (!rolls || rolls.length === 0) return '';
  return rolls
    .map((u) => {
      const m = Number(u.remainingMtr || 0);
      const nos = Number(u.remainingNos || 0);
      const extra = m > 0 ? ` (${m.toLocaleString('en-IN')}m)` : nos > 1 ? ` (${nos} nos)` : '';
      return `${u.rollNo}: ${Number(u.remainingNetKg).toLocaleString('en-IN')}kg${extra}`;
    })
    .join(' | ');
}

interface TimelineBucketRow {
  bucket: string;
  label: string;
  openingKg: number;
  inwardKg: number;
  productionInKg: number;
  outwardKg: number;
  productionConsumeKg: number;
  closingKg: number;
  txnCount: number;
}

interface CategorySummaryRow {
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

interface PeriodMovementRow {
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
}

interface StockReportResponse {
  period: {
    periodType: PeriodType;
    yearMode: YearMode;
    startDate: string;
    endDate: string;
    label: string;
  };
  timelineUnit: 'DAY' | 'MONTH';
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
  categorySummary: CategorySummaryRow[];
  rows: StockReportItemRow[];
  timeline: TimelineBucketRow[];
  periodMovements: PeriodMovementRow[];
}

function getIstYmd(offsetDays = 0): string {
  const istMs = Date.now() + 5.5 * 3600 * 1000 + offsetDays * 86400 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function getIstPrevMonth(): string {
  const today = getIstYmd();
  let [y, m] = today.slice(0, 7).split('-').map(Number);
  m -= 1;
  if (m === 0) {
    m = 12;
    y -= 1;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

function fmtKg(n: number): string {
  return n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

function fmtInr(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function csvCell(val: string | number | boolean | null | undefined): string {
  const s = val == null ? '' : String(val);
  // M-2: Neutralize spreadsheet formula injection prefixes (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(s) && !(typeof val === 'number') ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

function escapeHtml(text: string | number | null | undefined): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const MOVEMENT_BADGE: Record<string, string> = {
  OPENING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  INWARD: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PRODUCTION_OUTPUT: 'bg-teal-50 text-teal-700 border-teal-200',
  OUTWARD_ISSUE: 'bg-amber-50 text-amber-800 border-amber-200',
  PRODUCTION_CONSUME: 'bg-orange-50 text-orange-800 border-orange-200',
  WASTAGE: 'bg-rose-50 text-rose-700 border-rose-200',
  RETURN: 'bg-sky-50 text-sky-700 border-sky-200',
  ADJUSTMENT: 'bg-purple-50 text-purple-700 border-purple-200',
};

export function StockReportsView({ user }: { user: SessionUser }) {
  const todayIst = useMemo(() => getIstYmd(0), []);
  const [periodType, setPeriodType] = useState<PeriodType>('MONTHLY');
  const [date, setDate] = useState(todayIst);
  const [month, setMonth] = useState(todayIst.slice(0, 7));
  const [year, setYear] = useState(todayIst.slice(0, 4));
  const [yearMode, setYearMode] = useState<YearMode>('CALENDAR');
  const [fromDate, setFromDate] = useState(`${todayIst.slice(0, 8)}01`);
  const [toDate, setToDate] = useState(todayIst);

  const [categoryCode, setCategoryCode] = useState('ALL');
  const [group, setGroup] = useState('ALL');
  const [scope, setScope] = useState<ScopeMode>('WITH_STOCK_OR_ACTIVITY');
  const [valuationType, setValuationType] = useState<ValuationType>('LATEST_PURCHASE_PRICE');
  const [valuationFromDate, setValuationFromDate] = useState<string>(() => getDefaultValuationFromDate());
  const [search, setSearch] = useState('');
  const [subTab, setSubTab] = useState<ReportSubTab>('items');
  const [showKpis, setShowKpis] = useState(true);
  const [showInlineRolls, setShowInlineRolls] = useState(true);
  const [expandedRollRows, setExpandedRollRows] = useState<Record<string, boolean>>({});

  const [report, setReport] = useState<StockReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const yearOptions = useMemo(() => {
    const curY = Number(todayIst.slice(0, 4));
    return [curY - 2, curY - 1, curY, curY + 1].map(String);
  }, [todayIst]);

  async function loadReport(override?: {
    periodType?: PeriodType;
    date?: string;
    month?: string;
    year?: string;
    yearMode?: YearMode;
    from?: string;
    to?: string;
    scope?: ScopeMode;
    categoryCode?: string;
    group?: string;
    q?: string;
  }) {
    setLoading(true);
    setError('');
    try {
      const pType = override?.periodType ?? periodType;
      const qs = new URLSearchParams();
      qs.set('periodType', pType);
      if (pType === 'DAILY') qs.set('date', override?.date ?? date);
      if (pType === 'MONTHLY') qs.set('month', override?.month ?? month);
      if (pType === 'YEARLY') {
        qs.set('year', override?.year ?? year);
        qs.set('yearMode', override?.yearMode ?? yearMode);
      }
      if (pType === 'CUSTOM') {
        qs.set('from', override?.from ?? fromDate);
        qs.set('to', override?.to ?? toDate);
      }
      qs.set('scope', override?.scope ?? scope);
      const cat = override?.categoryCode ?? categoryCode;
      const grp = override?.group ?? group;
      const qStr = (override?.q ?? search).trim();
      if (cat !== 'ALL') qs.set('categoryCode', cat);
      if (grp !== 'ALL') qs.set('group', grp);
      if (qStr) qs.set('q', qStr);
      if (user.effectiveCanViewRates) {
        qs.set('valuationType', valuationType);
        if (valuationType === 'FROM_DATE_AVG' && valuationFromDate) {
          qs.set('valuationFromDate', valuationFromDate);
        }
      }

      const res = await apiFetch<StockReportResponse>(`/api/v1/inventory/reports?${qs.toString()}`);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load stock report');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadReport();
  }, [periodType, date, month, year, yearMode, fromDate, toDate, scope, categoryCode, group, valuationType, valuationFromDate]);

  const rows = report?.rows ?? [];
  const timelineRows = useMemo(() => {
    const raw = report?.timeline ?? [];
    if (periodType === 'MONTHLY' || periodType === 'CUSTOM') {
      // Show active dates OR all dates up to today/endDate clearly
      return raw;
    }
    return raw;
  }, [report?.timeline, periodType]);
  const catRows = report?.categorySummary ?? [];
  const movementRows = report?.periodMovements ?? [];

  const itemsPagination = usePagination(rows, 25);
  const timelinePagination = usePagination(timelineRows, 35);
  const categoryPagination = usePagination(catRows, 25);
  const movementsPagination = usePagination(movementRows, 25);

  const totalInKg = (report?.summary.totalInwardKg ?? 0) + (report?.summary.totalProductionInKg ?? 0);
  const totalOutKg =
    (report?.summary.totalOutwardKg ?? 0) + (report?.summary.totalProductionConsumeKg ?? 0);

  function handleExportExcel() {
    if (!report) return;
    const includeRates = user.effectiveCanViewRates && report.summary.totalClosingValueInr !== null;
    downloadExcelWorkbook({
      fileName: `JPS_Stock_Report_${report.period.periodType}_${report.period.startDate}_to_${report.period.endDate}.xlsx`,
      sheets: [
        {
          name: 'Item Statement',
          title: `JPS Cloud ERP — ${report.period.label}`,
          subtitle: `Period: ${report.period.startDate} to ${report.period.endDate} · Items: ${report.rows.length}${includeRates ? ` · Valuation: ${valuationType}` : ''}`,
          headers: [
            'S/N',
            'SKU Code',
            'Item / Spec',
            'Category',
            'Opening (kg)',
            'Inward + (kg)',
            'Bal Return + (kg)',
            'Outward - (kg)',
            'Prod Use - (kg)',
            'Closing (kg)',
            'Closing Nos',
            'Closing Mtr',
            ...(includeRates ? [`Rate (${valuationType})`, 'Est. Value (INR)'] : []),
          ],
          rows: report.rows.map((r, idx) => [
            idx + 1,
            r.skuCode,
            r.displayName,
            r.categoryName,
            r.openingKg,
            r.inwardKg,
            r.productionInKg,
            r.outwardKg,
            r.productionConsumeKg,
            r.closingKg,
            r.closingNos,
            r.closingMtr,
            ...(includeRates ? [r.valuationRate ?? r.avgRatePerKg, r.closingValueInr] : []),
          ]),
          totalsRow: [
            '',
            '',
            'TOTAL',
            `${report.summary.itemCount} items`,
            report.summary.totalOpeningKg,
            report.summary.totalInwardKg,
            report.summary.totalProductionInKg,
            report.summary.totalOutwardKg,
            report.summary.totalProductionConsumeKg,
            report.summary.totalClosingKg,
            report.summary.totalClosingNos,
            report.summary.totalClosingMtr,
            ...(includeRates ? ['', report.summary.totalClosingValueInr] : []),
          ],
        },
        {
          name: report.timelineUnit === 'MONTH' ? 'Monthly Timeline' : 'Daily Timeline',
          title: `JPS Cloud ERP — Progressive Stock Timeline (${report.period.label})`,
          headers: ['Period', 'Label', 'Opening (kg)', 'Inward +', 'Bal Return +', 'Outward -', 'Prod Use -', 'Closing (kg)', 'Entries'],
          rows: report.timeline.map((b) => [
            b.bucket,
            b.label,
            b.openingKg,
            b.inwardKg,
            b.productionInKg,
            b.outwardKg,
            b.productionConsumeKg,
            b.closingKg,
            b.txnCount,
          ]),
        },
        {
          name: 'Category Summary',
          title: 'JPS Cloud ERP — 21 KEY Category Rollup',
          headers: [
            'KEY',
            'Category',
            'Group',
            'Items',
            'Opening (kg)',
            'Total In + (kg)',
            'Total Out - (kg)',
            'Closing (kg)',
            ...(includeRates ? ['Est. Value (INR)'] : []),
          ],
          rows: report.categorySummary.map((c) => [
            c.keyNumber,
            c.categoryName,
            c.categoryGroup,
            c.itemCount,
            c.openingKg,
            Number((c.inwardKg + c.productionInKg).toFixed(3)),
            Number((c.outwardKg + c.productionConsumeKg).toFixed(3)),
            c.closingKg,
            ...(includeRates ? [c.closingValueInr] : []),
          ]),
        },
        {
          name: 'Period Movements',
          title: `JPS Cloud ERP — Period Stock Movements (${getExportDateStamp()})`,
          headers: ['Date (IST)', 'Type', 'SKU', 'Item', 'Category', 'Roll / Lot', 'Challan / Ref', 'Dept / Vendor', 'Delta (kg)', 'Closing (kg)', 'By'],
          rows: report.periodMovements.map((m) => [
            m.istDate,
            m.movementType,
            m.skuCode,
            m.displayName,
            m.categoryName,
            m.rollNo || '',
            m.challanNo || m.jobName || '',
            m.departmentCode ? DEPARTMENT_LABELS[m.departmentCode as DepartmentCode] || m.departmentCode : m.vendorName || '',
            m.deltaNetKg,
            m.closingNetKg,
            m.createdByName || '',
          ]),
        },
      ],
    });
  }

  function handleExportCsv() {
    if (!report) return;
    const includeRates = user.effectiveCanViewRates && report.summary.totalClosingValueInr !== null;
    const matrix = buildStockReportCsvRows({
      periodLabel: report.period.label,
      startDate: report.period.startDate,
      endDate: report.period.endDate,
      rows: report.rows,
      summary: report.summary,
      includeRates,
    });
    const lines = matrix.map((row) => row.map(csvCell).join(','));

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `JPS_Stock_Report_${report.period.periodType}_${report.period.startDate}_to_${report.period.endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handlePrintStatement() {
    if (!report) return;
    const includeRates = user.effectiveCanViewRates && report.summary.totalClosingValueInr !== null;
    const w = window.open('', '_blank', 'width=1120,height=800');
    if (!w) return;

    const rowsHtml = report.rows
      .map(
        (r, idx) => {
          const rollsSummary = formatClosingUnitsSummary(r.closingRolls);
          return `
      <tr>
        <td style="text-align:center;">${idx + 1}</td>
        <td><strong>${escapeHtml(r.displayName)}</strong><br/><span style="color:#64748b;font-size:10px;">${escapeHtml(r.skuCode)} • ${escapeHtml(r.categoryName)}</span></td>
        <td style="text-align:right;font-weight:600;">${fmtKg(r.openingKg)}</td>
        <td style="text-align:right;color:#047857;">+${fmtKg(r.inwardKg)}</td>
        <td style="text-align:right;color:#0f766e;">+${fmtKg(r.productionInKg)}</td>
        <td style="text-align:right;color:#b45309;">-${fmtKg(r.outwardKg)}</td>
        <td style="text-align:right;color:#c2410c;">-${fmtKg(r.productionConsumeKg)}</td>
        <td style="text-align:right;font-weight:700;color:#1e293b;">${fmtKg(r.closingKg)}</td>
        <td style="text-align:right;">${r.closingNos || '—'}${rollsSummary ? `<br/><span style="color:#475569;font-size:9px;font-family:monospace;">${escapeHtml(rollsSummary)}</span>` : ''}</td>
        ${
          includeRates
            ? `<td style="text-align:right;">${r.closingValueInr != null ? `₹${fmtInr(r.closingValueInr)}` : '—'}</td>`
            : ''
        }
      </tr>`;
        }
      )
      .join('');

    w.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(report.period.label)}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .kpi .lbl { font-size: 10px; color: #64748b; text-transform: uppercase; font-weight: 700; }
    .kpi .val { font-size: 15px; font-weight: 800; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: middle; }
    th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; text-align: left; }
    tfoot td { background: #e2e8f0; font-weight: 800; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <div style="font-size:17px;font-weight:800;">JPS PACKAGING — STOCK OPENING &amp; CLOSING STATEMENT</div>
      <div style="color:#475569;margin-top:2px;">${escapeHtml(report.period.label)} (${report.period.startDate} to ${report.period.endDate})</div>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">
      Printed by: ${escapeHtml(user.name)} (${escapeHtml(user.empCode)})<br/>
      Generated: ${new Date().toLocaleString('en-IN')}
    </div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Opening Stock</div><div class="val">${fmtKg(report.summary.totalOpeningKg)} Kg</div></div>
    <div class="kpi"><div class="lbl">Total Inward (+)</div><div class="val" style="color:#047857;">+${fmtKg(totalInKg)} Kg</div></div>
    <div class="kpi"><div class="lbl">Total Outward (-)</div><div class="val" style="color:#b45309;">-${fmtKg(totalOutKg)} Kg</div></div>
    <div class="kpi"><div class="lbl">Closing Stock</div><div class="val" style="color:#1d4ed8;">${fmtKg(report.summary.totalClosingKg)} Kg</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:32px;text-align:center;">#</th>
        <th>Item / SKU / Category</th>
        <th style="text-align:right;">Opening (Kg)</th>
        <th style="text-align:right;">Purchase In (+)</th>
        <th style="text-align:right;">Balance Return (+)</th>
        <th style="text-align:right;">Dispatch/Out (-)</th>
        <th style="text-align:right;">Prod Use (-)</th>
        <th style="text-align:right;">Closing (Kg)</th>
        <th style="text-align:right;">Nos/Rolls</th>
        ${includeRates ? '<th style="text-align:right;">Closing Value</th>' : ''}
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="2">TOTAL (${report.summary.itemCount} ITEMS)</td>
        <td style="text-align:right;">${fmtKg(report.summary.totalOpeningKg)}</td>
        <td style="text-align:right;">+${fmtKg(report.summary.totalInwardKg)}</td>
        <td style="text-align:right;">+${fmtKg(report.summary.totalProductionInKg)}</td>
        <td style="text-align:right;">-${fmtKg(report.summary.totalOutwardKg)}</td>
        <td style="text-align:right;">-${fmtKg(report.summary.totalProductionConsumeKg)}</td>
        <td style="text-align:right;">${fmtKg(report.summary.totalClosingKg)}</td>
        <td style="text-align:right;">${report.summary.totalClosingNos}</td>
        ${includeRates ? `<td style="text-align:right;">₹${fmtInr(report.summary.totalClosingValueInr ?? 0)}</td>` : ''}
      </tr>
    </tfoot>
  </table>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
    w.document.close();
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      {/* Compact Period Selector & Filters Bar */}
      <div className="shrink-0 bg-white rounded-xl border border-slate-200 p-2.5 space-y-2 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'DAILY', label: 'Daily' },
                { id: 'MONTHLY', label: 'Monthly' },
                { id: 'YEARLY', label: 'Yearly' },
                { id: 'CUSTOM', label: 'Custom' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodType(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                  periodType === p.id
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}

            <span className="h-4 w-px bg-slate-200 mx-0.5 hidden sm:inline-block" />

            {periodType === 'DAILY' && (
              <>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={erpControlClass('sm')}
                />
                <button
                  type="button"
                  onClick={() => setDate(getIstYmd(0))}
                  className={`h-8 px-2 rounded-lg border text-[11px] font-semibold ${
                    date === getIstYmd(0)
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDate(getIstYmd(-1))}
                  className={`h-8 px-2 rounded-lg border text-[11px] font-semibold ${
                    date === getIstYmd(-1)
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Yesterday
                </button>
              </>
            )}

            {periodType === 'MONTHLY' && (
              <>
                <input
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className={erpControlClass('sm')}
                />
                <button
                  type="button"
                  onClick={() => setMonth(todayIst.slice(0, 7))}
                  className={`h-8 px-2 rounded-lg border text-[11px] font-semibold ${
                    month === todayIst.slice(0, 7)
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={() => setMonth(getIstPrevMonth())}
                  className={`h-8 px-2 rounded-lg border text-[11px] font-semibold ${
                    month === getIstPrevMonth()
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Last Month
                </button>
              </>
            )}

            {periodType === 'YEARLY' && (
              <>
                <ErpSelect
                  uiSize="sm"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {yearMode === 'FY' ? `FY ${y}-${String(Number(y) + 1).slice(-2)}` : `Year ${y}`}
                    </option>
                  ))}
                </ErpSelect>
                <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => setYearMode('CALENDAR')}
                    className={`px-2 h-8 font-semibold ${
                      yearMode === 'CALENDAR'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Jan–Dec
                  </button>
                  <button
                    type="button"
                    onClick={() => setYearMode('FY')}
                    className={`px-2 h-8 font-semibold ${
                      yearMode === 'FY'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    FY (Apr–Mar)
                  </button>
                </div>
              </>
            )}

            {periodType === 'CUSTOM' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className={erpControlClass('sm')}
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className={erpControlClass('sm')}
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadReport()}
              title="Refresh Report"
              className="h-8 px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 inline-flex items-center"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <ErpExcelButton
              disabled={!report || rows.length === 0}
              onClick={handleExportExcel}
              label="Export Excel (.xlsx)"
              title="Export multi-sheet Excel workbook (Item Statement, Timeline, Category Summary & Movements)"
            />
            <button
              type="button"
              disabled={!report || rows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 h-8 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 disabled:opacity-40 text-slate-700 text-[11px] font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              disabled={!report || rows.length === 0}
              onClick={handlePrintStatement}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
          </div>
        </div>

        {/* Second Row: Category / Group / Scope / Search */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <ErpSelect
              uiSize="sm"
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                setCategoryCode('ALL');
              }}
            >
              <option value="ALL">All Groups</option>
              <option value="RM">Raw Material (KEY 1–8)</option>
              <option value="WIP">WIP &amp; Fabrics (KEY 9, 13–17)</option>
              <option value="FG">FG &amp; Waste (KEY 10–12, 18–21)</option>
            </ErpSelect>

            {(() => {
              const groupCategories = KEY_CATEGORIES.filter((c) => group === 'ALL' || c.group === group);
              return (
                <ErpSelect
                  uiSize="sm"
                  value={categoryCode}
                  onChange={(e) => setCategoryCode(e.target.value)}
                  wrapperClassName="max-w-[195px]"
                >
                  <option value="ALL">
                    {group === 'ALL'
                      ? 'All 21 KEY Categories'
                      : `All ${groupCategories.length} Categories`}
                  </option>
                  {groupCategories.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </ErpSelect>
              );
            })()}

            <ErpSelect
              uiSize="sm"
              value={scope}
              onChange={(e) => setScope(e.target.value as ScopeMode)}
            >
              <option value="WITH_STOCK_OR_ACTIVITY">Items with Stock / Activity</option>
              <option value="MOVEMENTS_ONLY">Moved in Period Only</option>
              <option value="ALL">All Master Catalog Items</option>
            </ErpSelect>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadReport()}
                placeholder="Search SKU, Spec, Alias, PO Desc..."
                className={`${erpControlClass('sm')} w-48 pl-8`}
              />
            </div>
            <button
              type="button"
              onClick={() => void loadReport()}
              className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700"
            >
              Apply
            </button>
            {user.effectiveCanViewRates && (
              <ValuationTypeSelector
                valuationType={valuationType}
                onChangeType={setValuationType}
                fromDate={valuationFromDate}
                onChangeFromDate={setValuationFromDate}
              />
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {subTab === 'items' && (
              <button
                type="button"
                onClick={() => setShowInlineRolls((s) => !s)}
                className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1 ${
                  showInlineRolls
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-600'
                }`}
              >
                <Layers className="w-3 h-3" />
                {showInlineRolls ? 'Hide Roll / Drum Chips' : 'Show Roll / Drum Chips'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowKpis((s) => !s)}
              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-600 cursor-pointer"
            >
              {showKpis ? 'Compact Table View' : 'Show Summary Cards'}
            </button>
          </div>
        </div>
      </div>

      {error && <ErpBanner banner={{ type: 'err', text: error }} />}

      {/* Compact Colorful Gradient KPI Cards */}
      {showKpis && (
        <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="rounded-xl py-2 px-3 text-white bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-600 shadow-2xs">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-indigo-100">
              <span>Opening Stock</span>
              <Package className="w-3.5 h-3.5 text-indigo-100" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-lg font-extrabold tabular-nums leading-tight">
                {fmtKg(report?.summary.totalOpeningKg ?? 0)} kg
              </span>
              <span className="text-[10px] text-indigo-100 tabular-nums">
                {report?.summary.totalOpeningNos.toLocaleString('en-IN') ?? 0} nos
              </span>
            </div>
          </div>

          <div className="rounded-xl py-2 px-3 text-white bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-600 shadow-2xs">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-emerald-100">
              <span>Period Inward (+)</span>
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-100" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-lg font-extrabold tabular-nums leading-tight">
                +{fmtKg(totalInKg)} kg
              </span>
              <span className="text-[10px] text-emerald-100 truncate">
                GRN {fmtKg(report?.summary.totalInwardKg ?? 0)} • Bal Ret {fmtKg(report?.summary.totalProductionInKg ?? 0)}
              </span>
            </div>
          </div>

          <div className="rounded-xl py-2 px-3 text-white bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 shadow-2xs">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-amber-50">
              <span>Period Outward (-)</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-amber-50" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-lg font-extrabold tabular-nums leading-tight">
                -{fmtKg(totalOutKg)} kg
              </span>
              <span className="text-[10px] text-amber-50 truncate">
                Out {fmtKg(report?.summary.totalOutwardKg ?? 0)} • Prod Use {fmtKg(report?.summary.totalProductionConsumeKg ?? 0)}
              </span>
            </div>
          </div>

          <div className="rounded-xl py-2 px-3 text-white bg-gradient-to-br from-sky-600 via-blue-600 to-indigo-700 shadow-2xs">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-100">
              <span>Closing Stock</span>
              <BarChart3 className="w-3.5 h-3.5 text-sky-100" />
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-0.5">
              <span className="text-lg font-extrabold tabular-nums leading-tight">
                {fmtKg(report?.summary.totalClosingKg ?? 0)} kg
              </span>
              <span className="text-[10px] text-sky-100 truncate">
                {user.effectiveCanViewRates && report?.summary.totalClosingValueInr != null
                  ? `₹${fmtInr(report.summary.totalClosingValueInr)}`
                  : `${report?.summary.totalClosingNos.toLocaleString('en-IN') ?? 0} nos`}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Sub-View Switcher */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            {
              id: 'items' as const,
              label: `Item Statement (${rows.length})`,
              icon: Package,
            },
            {
              id: 'timeline' as const,
              label:
                report?.timelineUnit === 'MONTH'
                  ? `Month-wise Breakdown (${timelineRows.length})`
                  : `Day-wise Breakdown (${timelineRows.length})`,
              icon: Calendar,
            },
            {
              id: 'categories' as const,
              label: `KEY Category Rollup (${catRows.length})`,
              icon: Layers,
            },
            {
              id: 'movements' as const,
              label: `Period Transactions (${movementRows.length})`,
              icon: History,
            },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  subTab === t.id
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {report && (
          <div className="text-[11px] text-slate-500 font-medium">
            {report.period.label} (<span className="font-mono text-slate-700">{report.period.startDate}</span> →{' '}
            <span className="font-mono text-slate-700">{report.period.endDate}</span>)
          </div>
        )}
      </div>

      {/* TAB 1: ITEM-WISE OPENING & CLOSING STATEMENT */}
      {subTab === 'items' && (
        <ErpTableCard
          pagination={itemsPagination}
          itemLabel="items"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className={ERP_STICKY_THEAD_CLS}>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2 px-2.5 font-semibold">SKU &amp; Specification</th>
                <th className="py-2 px-2.5 font-semibold">Category</th>
                <th className="py-2 px-2.5 font-semibold text-right text-indigo-700">Opening</th>
                <th className="py-2 px-2.5 font-semibold text-right text-emerald-700">Inward (+)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-teal-700">Balance Return (+)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-amber-700">Outward (-)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-orange-700">Prod Use (-)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-blue-700">Closing</th>
                <th className="py-2 px-2.5 font-semibold text-right">Rolls / Drums &amp; Mtr</th>
                {user.effectiveCanViewRates && (
                  <>
                    <th className="py-2 px-2.5 font-semibold text-right">Rate (Valuation)</th>
                    <th className="py-2 px-2.5 font-semibold text-right">Est. Value</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-slate-400">
                    Generating stock report...
                  </td>
                </tr>
              ) : itemsPagination.pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-slate-400">
                    No matching stock records found for this period &amp; filter.
                  </td>
                </tr>
              ) : (
                itemsPagination.pagedItems.map((r, rowIdx) => {
                  const uMeta = getCategoryUnitMeta(r.categoryCode);
                  const rolls = r.closingRolls ?? [];
                  const lotCount = rolls.length > 0 ? rolls.length : r.closingNos;
                  const concisePlural = uMeta.singular === 'Piece' ? 'Pieces' : `${uMeta.singular}s`;
                  const unitLabel = lotCount === 1 ? uMeta.singular : concisePlural;
                  const primaryUnitText =
                    lotCount > 0
                      ? `${lotCount.toLocaleString('en-IN')} ${unitLabel}${
                          rolls.length > 0 && r.closingNos > rolls.length
                            ? ` (${r.closingNos} nos)`
                            : ''
                        }`
                      : r.closingNos > 0
                        ? `${r.closingNos.toLocaleString('en-IN')} ${unitLabel}`
                        : '';
                  const secondaryMtrText =
                    r.closingMtr > 0 ? `${r.closingMtr.toLocaleString('en-IN')} m` : undefined;
                  const isRowExpanded = Boolean(expandedRollRows[r.itemId]);
                  const visibleChips = isRowExpanded ? rolls : rolls.slice(0, 3);
                  const hiddenChipCount = Math.max(0, rolls.length - visibleChips.length);

                  return (
                  <tr key={r.itemId} className="hover:bg-slate-50/90">
                    <td className="py-1.5 px-2.5 leading-tight">
                      <div className="font-semibold text-slate-900 flex items-center gap-1">
                        <span>{r.displayName}</span>
                        {r.openingLocked && (
                          <span
                            title="Opening Stock Baseline Locked"
                            className="inline-flex items-center px-1 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[9px] font-semibold"
                          >
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[10px] text-indigo-700">{r.skuCode}</div>
                      {r.poDescriptions && r.poDescriptions.filter((d) => d !== r.displayName).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {r.poDescriptions
                            .filter((d) => d !== r.displayName)
                            .slice(0, 2)
                            .map((d) => (
                              <span key={d} className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[9.5px] font-medium text-sky-800">
                                PO: {d}
                              </span>
                            ))}
                        </div>
                      )}
                      {showInlineRolls && rolls.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {visibleChips.map((u) => {
                            const m = Number(u.remainingMtr || 0);
                            const nos = Number(u.remainingNos || 0);
                            return (
                              <span
                                key={u.id}
                                className="px-1.5 py-0.5 rounded bg-indigo-50/80 border border-indigo-200/80 text-[9.5px] font-mono text-indigo-900"
                              >
                                {u.rollNo}: {Number(u.remainingNetKg).toLocaleString('en-IN')}kg
                                {m > 0
                                  ? ` · ${m.toLocaleString('en-IN')}m`
                                  : nos > 1
                                    ? ` · ${nos} nos`
                                    : ''}
                              </span>
                            );
                          })}
                          {hiddenChipCount > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRollRows((prev) => ({ ...prev, [r.itemId]: true }))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-indigo-100 border border-slate-200 text-[9.5px] font-semibold text-indigo-700 cursor-pointer"
                            >
                              +{hiddenChipCount} more
                            </button>
                          )}
                          {isRowExpanded && rolls.length > 3 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRollRows((prev) => ({ ...prev, [r.itemId]: false }))
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[9.5px] font-medium text-slate-600 cursor-pointer"
                            >
                              less
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-medium">
                        {r.categoryName}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-indigo-800 whitespace-nowrap tabular-nums">
                      {fmtKg(r.openingKg)} kg
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-emerald-700 whitespace-nowrap tabular-nums">
                      {r.inwardKg > 0 ? `+${fmtKg(r.inwardKg)}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-teal-700 whitespace-nowrap tabular-nums">
                      {r.productionInKg > 0 ? `+${fmtKg(r.productionInKg)}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-amber-700 whitespace-nowrap tabular-nums">
                      {r.outwardKg > 0 ? `-${fmtKg(r.outwardKg)}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-orange-700 whitespace-nowrap tabular-nums">
                      {r.productionConsumeKg > 0 ? `-${fmtKg(r.productionConsumeKg)}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-bold text-blue-800 whitespace-nowrap tabular-nums bg-blue-50/40">
                      {fmtKg(r.closingKg)} kg
                    </td>
                    <td className="py-1.5 px-2.5 text-right text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                      <RollsDetailsTooltip
                        rolls={rolls}
                        primaryText={primaryUnitText}
                        secondaryText={secondaryMtrText}
                        unitLabel={uMeta.singular}
                        totalKg={r.closingKg}
                        totalMtr={r.closingMtr}
                        rowIdx={rowIdx}
                      />
                    </td>
                    {user.effectiveCanViewRates && (
                      <>
                        <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                          <ItemValuationCell
                            itemId={r.itemId}
                            itemName={r.displayName}
                            uom={r.baseUom}
                            valuationType={valuationType}
                            fromDate={valuationFromDate}
                            rate={r.valuationRate ?? r.avgRatePerKg}
                            source={r.valuationSource ?? null}
                            canEditMarketPrice={user.tier === 'TIER_1' || user.tier === 'TIER_2'}
                            onMarketPriceSaved={() => void loadReport()}
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap tabular-nums">
                          {r.closingValueInr != null ? `₹${fmtInr(r.closingValueInr)}` : '—'}
                        </td>
                      </>
                    )}
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </ErpTableCard>
      )}

      {/* TAB 2: MONTH-WISE OR DAY-WISE TIMELINE */}
      {subTab === 'timeline' && (
        <ErpTableCard
          pagination={timelinePagination}
          itemLabel={report?.timelineUnit === 'MONTH' ? 'months' : 'days'}
          header={
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                {report?.timelineUnit === 'MONTH'
                  ? 'Month-by-Month Progressive Opening & Closing Balance'
                  : 'Day-by-Day Progressive Opening & Closing Balance'}
              </span>
              <span className="text-[11px] text-slate-500">
                Each period&apos;s Closing Stock carries forward as next period&apos;s Opening Stock
              </span>
            </div>
          }
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className={ERP_STICKY_THEAD_CLS}>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2 px-2.5 font-semibold">
                  {report?.timelineUnit === 'MONTH' ? 'Month' : 'Date'}
                </th>
                <th className="py-2 px-2.5 font-semibold text-right text-indigo-700">Opening Stock</th>
                <th className="py-2 px-2.5 font-semibold text-right text-emerald-700">Purchase In (+)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-teal-700">Balance Return (+)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-amber-700">Outward / Dispatch (-)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-orange-700">Prod Use (-)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-blue-700">Closing Stock</th>
                <th className="py-2 px-2.5 font-semibold text-right">Entries</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {timelinePagination.pagedItems.map((b) => (
                <tr
                  key={b.bucket}
                  className={`hover:bg-slate-50 ${b.txnCount > 0 ? 'bg-indigo-50/20' : ''}`}
                >
                  <td className="py-1.5 px-2.5 font-semibold text-slate-900">
                    <span>{b.label}</span>
                    <span className="ml-1.5 font-mono text-[10px] font-normal text-slate-400">{b.bucket}</span>
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-indigo-800 tabular-nums">
                    {fmtKg(b.openingKg)} kg
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono text-emerald-700 tabular-nums">
                    {b.inwardKg > 0 ? `+${fmtKg(b.inwardKg)}` : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono text-teal-700 tabular-nums">
                    {b.productionInKg > 0 ? `+${fmtKg(b.productionInKg)}` : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono text-amber-700 tabular-nums">
                    {b.outwardKg > 0 ? `-${fmtKg(b.outwardKg)}` : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono text-orange-700 tabular-nums">
                    {b.productionConsumeKg > 0 ? `-${fmtKg(b.productionConsumeKg)}` : '—'}
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-mono font-bold text-blue-800 tabular-nums bg-blue-50/40">
                    {fmtKg(b.closingKg)} kg
                  </td>
                  <td className="py-1.5 px-2.5 text-right">
                    {b.txnCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold text-[11px]">
                        {b.txnCount}
                      </span>
                    ) : (
                      <span className="text-slate-300">0</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ErpTableCard>
      )}

      {/* TAB 3: KEY CATEGORY ROLLUP */}
      {subTab === 'categories' && (
        <ErpTableCard
          pagination={categoryPagination}
          itemLabel="categories"
          header={
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                21 KEY Category Opening &amp; Closing Summary
              </span>
            </div>
          }
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className={ERP_STICKY_THEAD_CLS}>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2 px-2.5 font-semibold">KEY Category</th>
                <th className="py-2 px-2.5 font-semibold text-right">Items</th>
                <th className="py-2 px-2.5 font-semibold text-right text-indigo-700">Opening Stock</th>
                <th className="py-2 px-2.5 font-semibold text-right text-emerald-700">Total Inward (+)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-amber-700">Total Outward (-)</th>
                <th className="py-2 px-2.5 font-semibold text-right text-blue-700">Closing Stock</th>
                {user.effectiveCanViewRates && (
                  <th className="py-2 px-2.5 font-semibold text-right">Est. Value</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categoryPagination.pagedItems.map((c) => {
                const cIn = c.inwardKg + c.productionInKg;
                const cOut = c.outwardKg + c.productionConsumeKg;
                return (
                  <tr key={c.categoryCode} className="hover:bg-slate-50">
                    <td className="py-1.5 px-2.5 font-semibold text-slate-900">
                      {c.categoryName}
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-medium text-slate-500">
                        {c.categoryGroup.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5 text-right tabular-nums text-slate-600">{c.itemCount}</td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-indigo-800 tabular-nums">
                      {fmtKg(c.openingKg)} kg
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-emerald-700 tabular-nums">
                      {cIn > 0 ? `+${fmtKg(cIn)}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-amber-700 tabular-nums">
                      {cOut > 0 ? `-${fmtKg(cOut)}` : '—'}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono font-bold text-blue-800 tabular-nums bg-blue-50/40">
                      {fmtKg(c.closingKg)} kg
                    </td>
                    {user.effectiveCanViewRates && (
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 tabular-nums">
                        {c.closingValueInr != null ? `₹${fmtInr(c.closingValueInr)}` : '—'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ErpTableCard>
      )}

      {/* TAB 4: PERIOD TRANSACTIONS LEDGER */}
      {subTab === 'movements' && (
        <ErpTableCard
          pagination={movementsPagination}
          itemLabel="movements"
          header={
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">
                Stock Movements Logged in Period (up to latest 300 entries)
              </span>
            </div>
          }
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className={ERP_STICKY_THEAD_CLS}>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
                <th className="py-2 px-2.5 font-semibold">Date (IST)</th>
                <th className="py-2 px-2.5 font-semibold">Type</th>
                <th className="py-2 px-2.5 font-semibold">Item &amp; Roll / Lot</th>
                <th className="py-2 px-2.5 font-semibold">Dept / Party / Ref</th>
                <th className="py-2 px-2.5 font-semibold text-right">Qty Change</th>
                <th className="py-2 px-2.5 font-semibold text-right">Running Closing</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movementsPagination.pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    No stock transactions occurred in this period.
                  </td>
                </tr>
              ) : (
                movementsPagination.pagedItems.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="py-1.5 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {m.istDate}
                    </td>
                    <td className="py-1.5 px-2.5 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                          MOVEMENT_BADGE[m.movementType] || 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {m.movementType.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-1.5 px-2.5 leading-tight">
                      <div className="font-semibold text-slate-900">{m.displayName}</div>
                      <div className="text-[10px] text-slate-500">
                        <span className="font-mono text-indigo-700">{m.skuCode}</span>
                        {m.rollNo ? ` • Roll: ${m.rollNo}` : ''}
                      </div>
                    </td>
                    <td className="py-1.5 px-2.5 text-[11px] text-slate-600 leading-tight">
                      <div>
                        {m.departmentCode
                          ? DEPARTMENT_LABELS[m.departmentCode as DepartmentCode] || m.departmentCode
                          : m.vendorName || 'Store'}
                      </div>
                      {(m.jobName || m.challanNo || m.remarks) && (
                        <div className="text-slate-400 truncate max-w-[260px]">
                          {[m.challanNo, m.jobName, m.remarks].filter(Boolean).join(' • ')}
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-1.5 px-2.5 text-right font-mono font-bold whitespace-nowrap tabular-nums ${
                        m.deltaNetKg >= 0 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {m.deltaNetKg >= 0 ? '+' : ''}
                      {fmtKg(m.deltaNetKg)} kg
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap tabular-nums">
                      {fmtKg(m.closingNetKg)} kg
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ErpTableCard>
      )}
    </div>
  );
}
