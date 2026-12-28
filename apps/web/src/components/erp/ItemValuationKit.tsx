import React, { useEffect, useState } from 'react';
import {
  VALUATION_META_BY_CODE,
  VALUATION_TYPE_META,
  type ItemValuationSummary,
  type PriceObservation,
  type ValuationType,
} from '@jps/shared';
import { Calculator, Check, Loader2, Pencil, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

function fmtRate(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `₹${Number(v).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getDefaultValuationFromDate(): string {
  const istMs = Date.now() + 5.5 * 3600 * 1000 - 30 * 86400 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Compact dropdown toolbar for picking any of the 9 Valuation Types (+ From Date input when needed).
 */
export function ValuationTypeSelector({
  valuationType,
  onChangeType,
  fromDate,
  onChangeFromDate,
  compact = false,
}: {
  valuationType: ValuationType;
  onChangeType: (next: ValuationType) => void;
  fromDate: string;
  onChangeFromDate: (next: string) => void;
  compact?: boolean;
}) {
  const meta = VALUATION_META_BY_CODE.get(valuationType);
  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <div
        className={`inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/60 ${
          compact ? 'h-7 px-1.5' : 'h-8 px-2'
        }`}
        title={meta?.description || 'Choose valuation method'}
      >
        <Calculator className="w-3 h-3 text-indigo-600 shrink-0" />
        {!compact && (
          <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-700 hidden sm:inline">
            Valuation:
          </span>
        )}
        <select
          value={valuationType}
          onChange={(e) => onChangeType(e.target.value as ValuationType)}
          aria-label="Types of valuation"
          className={`bg-transparent text-indigo-950 font-semibold focus:outline-none cursor-pointer ${
            compact ? 'text-[10px] max-w-[145px]' : 'text-[11px] max-w-[205px]'
          }`}
        >
          {VALUATION_TYPE_META.map((m) => (
            <option key={m.code} value={m.code}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {valuationType === 'FROM_DATE_AVG' && (
        <input
          type="date"
          value={fromDate}
          onChange={(e) => onChangeFromDate(e.target.value)}
          aria-label="Valuation from date"
          title="Calculate average rate from this date onwards"
          className={`${
            compact ? 'h-7 text-[10px]' : 'h-8 text-[11px]'
          } px-2 rounded-lg border border-indigo-200 bg-white font-mono text-indigo-900 focus:border-indigo-500 focus:outline-none`}
        />
      )}
    </div>
  );
}

interface DetailedValuationPayload {
  item: { id: string; skuCode: string; displayName: string; baseUom: string };
  valuation: ItemValuationSummary & { recentObservations?: PriceObservation[] };
}

/**
 * Clickable cell showing the active valuation rate for an item.
 * Clicking opens a crisp modal with all 9 valuation methods + inline manual Present Market Price feed.
 */
export function ItemValuationCell({
  itemId,
  itemName,
  uom = 'KG',
  valuationType,
  fromDate,
  rate,
  source,
  canEditMarketPrice = false,
  onMarketPriceSaved,
  align = 'right',
}: {
  itemId: string;
  itemName?: string;
  uom?: string | null;
  valuationType: ValuationType;
  fromDate: string;
  rate: number | null | undefined;
  source?: string | null;
  canEditMarketPrice?: boolean;
  onMarketPriceSaved?: (updated: ItemValuationSummary) => void;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<DetailedValuationPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mktInput, setMktInput] = useState('');
  const [mktRemarks, setMktRemarks] = useState('');
  const [savingMkt, setSavingMkt] = useState(false);
  const [saveOk, setSaveOk] = useState(false);

  const meta = VALUATION_META_BY_CODE.get(valuationType);
  const hasRate = rate != null && Number.isFinite(Number(rate)) && Number(rate) > 0;

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setErr(null);
    setSaveOk(false);
    const qs = new URLSearchParams({ valuationType });
    if (fromDate) qs.set('fromDate', fromDate);
    apiFetch<DetailedValuationPayload>(`/api/v1/items/${itemId}/valuations?${qs.toString()}`)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        setMktInput(
          res.valuation.presentMarketPrice != null ? String(res.valuation.presentMarketPrice) : ''
        );
      })
      .catch((e) => {
        if (!active) return;
        setErr(e instanceof Error ? e.message : 'Failed to load valuations');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, itemId, valuationType, fromDate]);

  async function handleSaveMarketPrice(e: React.FormEvent) {
    e.preventDefault();
    setSavingMkt(true);
    setErr(null);
    setSaveOk(false);
    const trimmed = mktInput.trim();
    const numericVal = trimmed === '' ? null : Number(trimmed);
    if (numericVal !== null && (!Number.isFinite(numericVal) || numericVal < 0)) {
      setErr('Enter a valid non-negative market price.');
      setSavingMkt(false);
      return;
    }
    try {
      const res = await apiFetch<{
        ok: boolean;
        valuation: ItemValuationSummary & { recentObservations?: PriceObservation[] };
      }>(`/api/v1/items/${itemId}/market-price`, {
        method: 'PUT',
        body: JSON.stringify({
          presentMarketPrice: numericVal,
          remarks: mktRemarks.trim() || undefined,
        }),
      });
      setDetail((prev) => (prev ? { ...prev, valuation: res.valuation } : prev));
      setSaveOk(true);
      setMktRemarks('');
      onMarketPriceSaved?.(res.valuation);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save market price');
    } finally {
      setSavingMkt(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={`Click to view all 9 valuation types & update Market Price${
          source ? ` · Source: ${source}` : ''
        }`}
        className={`inline-flex flex-col ${
          align === 'right' ? 'items-end pr-0 pl-1.5' : 'items-start pl-0 pr-1.5'
        } py-0.5 rounded-md hover:bg-indigo-50 transition-colors cursor-pointer group`}
      >
        <span
          className={`font-mono text-xs tabular-nums whitespace-nowrap inline-flex items-center gap-1 ${
            hasRate
              ? 'font-semibold text-slate-900 group-hover:text-indigo-700'
              : 'text-slate-400 group-hover:text-indigo-600'
          }`}
        >
          <Calculator className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 text-indigo-500 transition-opacity shrink-0" />
          {hasRate ? `${fmtRate(rate)}` : valuationType === 'PRESENT_MARKET_PRICE' ? 'Set Mkt' : '—'}
        </span>
        <span className="text-[9px] font-medium text-slate-400 leading-none">
          {meta?.tag || 'Latest'}
          {hasRate && uom ? `/${uom}` : ''}
        </span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 text-white flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-100">
                  <Calculator className="w-3.5 h-3.5" /> Types of Valuation (9 Methods)
                </div>
                <h3 className="text-sm font-bold truncate mt-0.5">
                  {detail?.item.displayName || itemName || 'Item Valuation'}
                </h3>
                {detail?.item.skuCode && (
                  <div className="text-[10px] font-mono text-indigo-100">
                    {detail.item.skuCode} · Unit: {detail.item.baseUom || uom} ·{' '}
                    {detail.valuation.observationsCount} purchase rate logs
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                aria-label="Close valuation breakdown"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              {err && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                  {err}
                </div>
              )}

              {loading && !detail ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  Calculating all 9 item valuations...
                </div>
              ) : detail ? (
                <>
                  {/* All 9 Valuation Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {VALUATION_TYPE_META.map((m) => {
                      const metric = detail.valuation.values[m.code];
                      const isActive = m.code === valuationType;
                      return (
                        <div
                          key={m.code}
                          className={`rounded-xl border p-2.5 ${
                            isActive
                              ? 'bg-indigo-50/80 border-indigo-400 ring-1 ring-indigo-300'
                              : m.isManual
                                ? 'bg-amber-50/60 border-amber-200'
                                : 'bg-slate-50/70 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold text-slate-700 leading-tight">
                              {m.label}
                            </span>
                            {isActive && (
                              <span className="px-1 py-0.5 rounded bg-indigo-600 text-[8px] font-bold text-white uppercase shrink-0">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {metric?.value != null ? (
                              <>
                                {fmtRate(metric.value)}
                                <span className="text-[10px] font-normal text-slate-500 ml-0.5">
                                  /{detail.item.baseUom || uom}
                                </span>
                              </>
                            ) : (
                              <span className="text-slate-400 font-normal text-xs">No data</span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[9px] text-slate-500 truncate" title={metric?.dateRange || m.description}>
                            {metric?.count
                              ? `${metric.count} rec · ${metric.dateRange || metric.source || ''}`
                              : m.description}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Manual Feed: Present Market Price */}
                  {canEditMarketPrice && (
                    <form
                      onSubmit={handleSaveMarketPrice}
                      className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] font-bold text-amber-950 flex items-center gap-1.5">
                          <Pencil className="w-3.5 h-3.5 text-amber-700" />
                          Present Market Price (Manual Feed)
                        </div>
                        {saveOk && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                            <Check className="w-3 h-3" /> Saved!
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={mktInput}
                          onChange={(e) => setMktInput(e.target.value)}
                          placeholder={`₹ per ${detail.item.baseUom || uom}`}
                          className="h-8 w-36 px-2.5 rounded-lg border border-amber-300 bg-white font-mono text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={mktRemarks}
                          onChange={(e) => setMktRemarks(e.target.value)}
                          placeholder="Source / market note (optional)"
                          className="h-8 flex-1 min-w-[140px] px-2.5 rounded-lg border border-amber-200 bg-white text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={savingMkt}
                          className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          {savingMkt ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                          Save Price
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Recent Purchase Observations */}
                  {detail.valuation.recentObservations && detail.valuation.recentObservations.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Recent Purchase Rate History (Last {Math.min(10, detail.valuation.recentObservations.length)})
                      </div>
                      <div className="rounded-xl border border-slate-200 overflow-hidden">
                        <table className="w-full text-[11px] text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                            <tr>
                              <th className="py-1.5 px-2.5 font-semibold">Date</th>
                              <th className="py-1.5 px-2.5 font-semibold">Source / Ref</th>
                              <th className="py-1.5 px-2.5 font-semibold text-right">Qty</th>
                              <th className="py-1.5 px-2.5 font-semibold text-right">Rate (₹)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {detail.valuation.recentObservations.slice(0, 10).map((o, idx) => (
                              <tr key={`${o.dateYmd}-${o.source}-${idx}`} className="hover:bg-slate-50">
                                <td className="py-1 px-2.5 font-mono text-slate-600">{o.dateYmd}</td>
                                <td className="py-1 px-2.5 text-slate-700">
                                  <span className="px-1 py-0.5 rounded bg-slate-100 text-[9px] font-bold mr-1">
                                    {o.source}
                                  </span>
                                  {o.ref || '—'}
                                </td>
                                <td className="py-1 px-2.5 text-right font-mono tabular-nums text-slate-600">
                                  {Number(o.qty).toLocaleString('en-IN')}
                                </td>
                                <td className="py-1 px-2.5 text-right font-mono font-semibold tabular-nums text-slate-900">
                                  {fmtRate(o.rate)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
