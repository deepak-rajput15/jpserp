import React, { useEffect, useState } from 'react';
import {
  DEPARTMENT_LABELS,
  KEY_CATEGORIES,
  hasPermission,
  type DepartmentCode,
} from '@jps/shared';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  History,
  Search,
  Send,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
  erpControlClass,
} from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpTableCard, usePagination } from './erp/ErpTableKit';

type SubTab = 'stock' | 'inward' | 'outward' | 'ledger';

interface StockSummaryRow {
  itemId: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  poDescriptions?: string[];
  baseUom: string;
  categoryCode: string;
  categoryName: string;
  categoryGroup: string;
  openingNetKg: number;
  inwardNetKg: number;
  outwardNetKg: number;
  currentNetKg: number;
  currentMtr: number;
  currentNos: number;
  activeUnits: number;
  lowStock: boolean;
}

interface StockUnitRow {
  id: string;
  rollNo: string;
  inwardDate: string;
  companyName: string | null;
  challanNo: string | null;
  grossKg: string;
  coreKg: string;
  initialNetKg: string;
  remainingNetKg: string;
  initialMtr: string;
  remainingMtr: string;
  remainingNos: number;
  status: 'IN_STOCK' | 'PARTIAL' | 'CONSUMED' | 'REJECTED';
  ratePerKg: string | null;
  item: {
    id: string;
    skuCode: string;
    displayName: string;
    aliases?: string[];
    attributes: Record<string, unknown>;
    category: { code: string; name: string; group: string };
  };
  vendor: { id: string; name: string } | null;
  poReceipts?: Array<{
    invoiceDetail: string;
    po?: { poNumber: string } | null;
    poItem?: { descriptionOverride: string | null } | null;
  }>;
}

interface LedgerRow {
  id: string;
  movementType: string;
  entryDate: string;
  departmentCode: string | null;
  jobName: string | null;
  usedIn: string | null;
  challanNo: string | null;
  deltaNetKg: string;
  closingNetKg: string;
  deltaMtr: string;
  closingMtr: string;
  ratePerKg: string | null;
  remarks: string | null;
  item: { skuCode: string; displayName: string; category: { code: string; name: string } };
  stockUnit: {
    rollNo: string;
    status: string;
    poReceipts?: Array<{
      invoiceDetail: string;
      po?: { poNumber: string } | null;
      poItem?: { descriptionOverride: string | null } | null;
    }>;
  } | null;
  vendor: { name: string } | null;
  createdBy: { empCode: string; name: string } | null;
}

interface ItemOption {
  id: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  attributes: Record<string, unknown>;
  category: { code: string; name: string };
}

interface PartyOption {
  id: string;
  name: string;
  partyCode: string;
}

export function InwardOutwardView({ user }: { user: SessionUser }) {
  const [subTab, setSubTab] = useState<SubTab>('stock');
  const [stockMode, setStockMode] = useState<'units' | 'summary'>('units');
  const [catFilter, setCatFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [onlyWithStock, setOnlyWithStock] = useState(true);

  const [stockRows, setStockRows] = useState<StockSummaryRow[]>([]);
  const [units, setUnits] = useState<StockUnitRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [ledgerType, setLedgerType] = useState('ALL');

  const [allItems, setAllItems] = useState<ItemOption[]>([]);
  const [vendors, setVendors] = useState<PartyOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Inward form
  const [inCatCode, setInCatCode] = useState('PLASTIC_FILM');
  const [inItemId, setInItemId] = useState('');
  const [inDate, setInDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inVendorId, setInVendorId] = useState('');
  const [inCompany, setInCompany] = useState('');
  const [inChallan, setInChallan] = useState('');
  const [inRollNo, setInRollNo] = useState('');
  const [inGross, setInGross] = useState('');
  const [inCore, setInCore] = useState('');
  const [inMtrMode, setInMtrMode] = useState<'AUTO' | 'MANUAL'>('MANUAL');
  const [inMtr, setInMtr] = useState('');
  const [inNos, setInNos] = useState('1');
  const [inBalanceRoll, setInBalanceRoll] = useState(true);
  const [inRate, setInRate] = useState('');
  const [inRemarks, setInRemarks] = useState('');

  // Outward form
  const [outUnitId, setOutUnitId] = useState('');
  const [outDate, setOutDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [outIssueKg, setOutIssueKg] = useState('');
  const [outIssueMtr, setOutIssueMtr] = useState('');
  const [outIssueNos, setOutIssueNos] = useState('0');
  const [outBalanceRoll, setOutBalanceRoll] = useState(true);
  const [outDept, setOutDept] = useState<DepartmentCode>('LAMINATION_PRINTING');
  const [outJobName, setOutJobName] = useState('');
  const [outUsedIn, setOutUsedIn] = useState('');
  const [outRemarks, setOutRemarks] = useState('');

  const canInward = hasPermission(user, 'INWARD_CREATE');
  const canOutward = hasPermission(user, 'OUTWARD_CREATE');
  const unitsPagination = usePagination(units, 25);
  const matrixPagination = usePagination(stockRows, 25);
  const ledgerPagination = usePagination(ledger, 25);

  async function loadStockData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (catFilter !== 'ALL') qs.set('categoryCode', catFilter);
      if (search.trim()) qs.set('q', search.trim());
      if (onlyWithStock) qs.set('onlyWithStock', 'true');

      const [stockRes, unitRes] = await Promise.all([
        apiFetch<{ stock: StockSummaryRow[] }>(`/api/v1/inventory/stock?${qs.toString()}`),
        apiFetch<{ units: StockUnitRow[] }>(
          `/api/v1/inventory/units?status=ACTIVE&limit=1000${catFilter !== 'ALL' ? `&categoryCode=${catFilter}` : ''}${search.trim() ? `&q=${encodeURIComponent(search.trim())}` : ''}`
        ),
      ]);
      setStockRows(stockRes.stock);
      setUnits(unitRes.units);
      unitsPagination.resetPage();
      matrixPagination.resetPage();
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load inventory' });
    } finally {
      setLoading(false);
    }
  }

  async function loadLedger() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (ledgerType !== 'ALL') qs.set('movementType', ledgerType);
      if (catFilter !== 'ALL') qs.set('categoryCode', catFilter);
      if (search.trim()) qs.set('q', search.trim());
      qs.set('limit', '1000');
      const res = await apiFetch<{ entries: LedgerRow[] }>(`/api/v1/inventory/ledger?${qs.toString()}`);
      setLedger(res.entries);
      ledgerPagination.resetPage();
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load ledger' });
    } finally {
      setLoading(false);
    }
  }

  async function loadFormCatalogs() {
    try {
      const [itemsRes, partyRes] = await Promise.all([
        apiFetch<{ items: ItemOption[] }>('/api/v1/items?limit=500'),
        apiFetch<{ parties: PartyOption[] }>('/api/v1/parties?role=VENDOR'),
      ]);
      setAllItems(itemsRes.items);
      setVendors(partyRes.parties);
    } catch {
      // handled in form
    }
  }

  useEffect(() => {
    loadFormCatalogs();
  }, []);

  useEffect(() => {
    if (subTab === 'stock' || subTab === 'outward') {
      loadStockData();
    } else if (subTab === 'ledger') {
      loadLedger();
    }
  }, [subTab, catFilter, onlyWithStock, ledgerType]);

  const inFilteredItems = allItems
    .filter((i) => i.category.code === inCatCode)
    .map((i) => ({
      value: i.id,
      label: i.displayName,
      sublabel: `${i.skuCode}${i.aliases?.length ? ` · Aliases: ${i.aliases.join(', ')}` : ''}`,
    }));

  const vendorOptions = vendors.map((v) => ({
    value: v.id,
    label: v.name,
    sublabel: v.partyCode,
  }));

  const rollOptions = units.map((u) => ({
    value: u.id,
    label: `[${u.rollNo}] ${u.item.displayName}`,
    sublabel: `${Number(u.remainingNetKg)} kg avail • ${u.status}`,
  }));

  const selectedInItem = allItems.find((i) => i.id === inItemId);
  const selectedInGmsPerMtr = Number(selectedInItem?.attributes?.gmsPerMtr || 0);
  const inGrossNum = Number(inGross) || 0;
  const inCoreNum = Number(inCore) || 0;
  const inNetPreview = Math.max(0, Number((inGrossNum - inCoreNum).toFixed(3)));
  const inAutoMtrPreview =
    inMtrMode === 'AUTO' && selectedInGmsPerMtr > 0
      ? Number(((inNetPreview * 1000) / selectedInGmsPerMtr).toFixed(2))
      : Number(inMtr) || 0;

  const selectedOutUnit = units.find((u) => u.id === outUnitId);
  const outAvailKg = Number(selectedOutUnit?.remainingNetKg ?? 0);
  const outAvailMtr = Number(selectedOutUnit?.remainingMtr ?? 0);
  const outClosingKg = Math.max(0, Number((outAvailKg - (Number(outIssueKg) || 0)).toFixed(3)));

  function jumpToIssueUnit(unit: StockUnitRow) {
    setBanner(null);
    setOutUnitId(unit.id);
    setOutIssueKg('');
    setOutIssueMtr('');
    setOutIssueNos('0');
    setOutBalanceRoll(true);
    setSubTab('outward');
  }

  function resetInwardForm() {
    setInGross('');
    setInCore('');
    setInMtr('');
    setInRollNo('');
    setInChallan('');
    setInRate('');
    setInRemarks('');
  }

  async function submitInward(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ unit: { rollNo: string; initialNetKg: string } }>(
        '/api/v1/inventory/inward',
        {
          method: 'POST',
          body: JSON.stringify({
            entryDate: inDate,
            itemId: inItemId,
            vendorId: inVendorId || null,
            companyName: inCompany,
            challanNo: inChallan,
            rollNo: inRollNo,
            grossKg: inGrossNum,
            coreKg: inCoreNum,
            mtrMode: inMtrMode,
            mtr: inAutoMtrPreview,
            nosCount: Number(inNos) || 1,
            balanceRoll: inBalanceRoll,
            ratePerKg: user.effectiveCanViewRates && inRate ? Number(inRate) : null,
            remarks: inRemarks,
          }),
        }
      );
      setBanner({
        type: 'ok',
        text: `Inward GRN Saved! Roll/Lot: ${res.unit.rollNo} (${res.unit.initialNetKg} kg Net)`,
      });
      resetInwardForm();
      await loadStockData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Inward failed' });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitOutward(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        updatedUnit: { rollNo: string; remainingNetKg: string; status: string };
      }>('/api/v1/inventory/outward', {
        method: 'POST',
        body: JSON.stringify({
          entryDate: outDate,
          stockUnitId: outUnitId,
          issueKg: Number(outIssueKg),
          issueMtr: Number(outIssueMtr) || 0,
          issueNos: Number(outIssueNos) || 0,
          balanceRoll: outBalanceRoll,
          departmentCode: outDept,
          jobName: outJobName,
          usedIn: outUsedIn,
          remarks: outRemarks,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Issued from ${res.updatedUnit.rollNo} to ${outDept} (${res.updatedUnit.status} • Rem: ${res.updatedUnit.remainingNetKg} kg)`,
      });
      setOutUnitId('');
      setOutIssueKg('');
      setOutIssueMtr('');
      setOutJobName('');
      setOutUsedIn('');
      setOutRemarks('');
      await loadStockData();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Outward failed' });
    } finally {
      setSubmitting(false);
    }
  }

  const isListingTab = subTab === 'stock' || subTab === 'ledger';

  return (
    <div className={isListingTab ? 'h-full min-h-0 flex flex-col gap-2.5' : 'space-y-4 pb-6'}>
      {/* Fixed Top Module Sub-Nav (Compact) */}
      <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {[
          { id: 'stock' as const, label: 'Live Stock & Rolls', sub: 'Closing Balance & Rack Lots', icon: Boxes, active: 'border-indigo-600 bg-indigo-50/70 text-indigo-900' },
          { id: 'inward' as const, label: '+ Inward Entry (GRN)', sub: 'Receive Roll / Drum / Bags', icon: ArrowDownLeft, active: 'border-emerald-600 bg-emerald-50/70 text-emerald-900' },
          { id: 'outward' as const, label: '- Outward Issue', sub: 'Issue Roll to Dept / Job', icon: ArrowUpRight, active: 'border-amber-600 bg-amber-50/70 text-amber-900' },
          { id: 'ledger' as const, label: 'Movement Ledger', sub: 'Full Audit History', icon: History, active: 'border-slate-700 bg-slate-100 text-slate-900' },
        ].map((t) => {
          const Icon = t.icon;
          const isAct = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => {
                setBanner(null);
                setSubTab(t.id);
              }}
              className={`text-left rounded-xl border py-2 px-3 transition-all cursor-pointer ${
                isAct ? `${t.active} ring-2 ring-slate-900/5` : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-bold truncate">{t.label}</span>
                <Icon className="w-4 h-4 opacity-80 shrink-0" />
              </div>
              <div className="text-[11px] opacity-75 mt-0.5 truncate">{t.sub}</div>
            </button>
          );
        })}
      </div>

      <ErpBanner banner={banner} />

      {/* TAB 1: LIVE STOCK & ROLLS */}
      {subTab === 'stock' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <div className="shrink-0 bg-white rounded-xl border border-slate-200/90 py-2.5 px-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  setStockMode('units');
                  unitsPagination.resetPage();
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  stockMode === 'units' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Active Rolls / Lots ({units.length})
              </button>
              <button
                onClick={() => {
                  setStockMode('summary');
                  matrixPagination.resetPage();
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  stockMode === 'summary' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Item Closing Matrix ({stockRows.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 justify-end">
              <ErpSelect
                uiSize="sm"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                wrapperClassName="min-w-[165px] max-w-[200px]"
              >
                <option value="ALL">All Categories</option>
                {KEY_CATEGORIES.map((c) => (
                  <option key={c.code} value={c.code}>#{c.keyNumber} {c.name}</option>
                ))}
              </ErpSelect>
              {stockMode === 'summary' && (
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer px-1.5 whitespace-nowrap">
                  <input type="checkbox" checked={onlyWithStock} onChange={(e) => setOnlyWithStock(e.target.checked)} className="accent-indigo-600" />
                  Stock &gt; 0
                </label>
              )}
              <div className="relative w-48 sm:w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadStockData()}
                  placeholder="Search Roll No, Item, PO Desc..."
                  className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                />
              </div>
              <button onClick={loadStockData} className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                Filter
              </button>
            </div>
          </div>

          {stockMode === 'units' ? (
            <ErpTableCard pagination={unitsPagination} itemLabel="active rolls">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className={ERP_STICKY_THEAD_CLS}>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Roll / Lot No</th>
                    <th className="py-2.5 px-3 font-semibold">Item &amp; Category</th>
                    <th className="py-2.5 px-3 font-semibold">Vendor / Source</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Remaining Net</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Mtr / Nos</th>
                    {user.effectiveCanViewRates && <th className="py-2.5 px-3 font-semibold text-right">Rate</th>}
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    {canOutward && <th className="py-2.5 px-3 font-semibold text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">Loading active units...</td></tr>
                  ) : unitsPagination.pagedItems.length === 0 ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">No active rolls found.</td></tr>
                  ) : (
                    unitsPagination.pagedItems.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-xs font-bold text-indigo-700">{u.rollNo}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{u.item.displayName}</div>
                          <div className="text-[11px] text-slate-500">{u.item.category.name}</div>
                          {u.poReceipts?.[0]?.poItem?.descriptionOverride &&
                            u.poReceipts[0].poItem.descriptionOverride !== u.item.displayName && (
                              <div className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-[10px] font-medium text-sky-800">
                                PO Desc ({u.poReceipts[0].po?.poNumber || 'PO'}): {u.poReceipts[0].poItem.descriptionOverride}
                              </div>
                            )}
                          {u.item.aliases && u.item.aliases.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              {u.item.aliases.map((al) => (
                                <span
                                  key={al}
                                  className="px-1.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-mono text-indigo-700"
                                >
                                  Alias: {al}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {u.vendor?.name || u.companyName || '—'}
                          {u.challanNo && <div className="text-[11px] text-slate-400">Ch: {u.challanNo}</div>}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <div className="font-bold text-emerald-700">
                            {Number(u.remainingNetKg).toLocaleString()} kg
                          </div>
                          {Number(u.coreKg) > 0 && (
                            <div className="text-[10px] font-normal text-slate-400">
                              Gross {Number(u.grossKg)} − Core {Number(u.coreKg)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                          {Number(u.remainingMtr) > 0 ? `${Number(u.remainingMtr).toLocaleString()} m` : `${u.remainingNos} nos`}
                        </td>
                        {user.effectiveCanViewRates && (
                          <td className="py-2.5 px-3 text-right font-mono text-xs">
                            {u.ratePerKg ? `₹${u.ratePerKg}` : '—'}
                          </td>
                        )}
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            u.status === 'IN_STOCK' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {u.status}
                          </span>
                        </td>
                        {canOutward && (
                          <td className="py-2.5 px-3 text-right">
                            <button
                              onClick={() => jumpToIssueUnit(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                            >
                              <Send className="w-3 h-3" /> Issue
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ErpTableCard>
          ) : (
            <ErpTableCard pagination={matrixPagination} itemLabel="stock items">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead className={ERP_STICKY_THEAD_CLS}>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Item</th>
                    <th className="py-2.5 px-3 font-semibold">Alias / Coded Names</th>
                    <th className="py-2.5 px-3 font-semibold">Category</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Opening (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">+ Inward (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">- Outward (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Closing Net (kg)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Active Rolls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matrixPagination.pagedItems.length === 0 ? (
                    <tr><td colSpan={8} className="py-8 text-center text-slate-400">No items matching current filters.</td></tr>
                  ) : (
                    matrixPagination.pagedItems.map((r) => (
                      <tr key={r.itemId} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{r.displayName}</div>
                          <div className="text-[11px] font-mono text-slate-400">{r.skuCode}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          {(r.aliases && r.aliases.length > 0) || (r.poDescriptions && r.poDescriptions.length > 0) ? (
                            <div className="flex flex-wrap gap-1">
                              {(r.aliases ?? []).map((al) => (
                                <span
                                  key={al}
                                  className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10px] font-mono font-semibold text-indigo-800"
                                >
                                  {al}
                                </span>
                              ))}
                              {(r.poDescriptions ?? [])
                                .filter((d) => d !== r.displayName)
                                .slice(0, 3)
                                .map((d) => (
                                  <span
                                    key={d}
                                    title={`PO Print Description mapped to ${r.displayName}`}
                                    className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-[10px] font-medium text-sky-800"
                                  >
                                    PO: {d}
                                  </span>
                                ))}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">{r.categoryName}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.openingNetKg.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">+{r.inwardNetKg.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">-{r.outwardNetKg.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                          {r.currentNetKg.toLocaleString()} kg
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs">{r.activeUnits}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ErpTableCard>
          )}
        </div>
      )}

      {/* TAB 2: INWARD ENTRY (GRN) */}
      {subTab === 'inward' &&
        (!canInward ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">Inward permission required.</div>
        ) : (
          <ErpFormShell
            title="Material Inward Entry (GRN)"
            subtitle="Creates a tracked Roll/Drum/Lot StockUnit and appends an INWARD ledger record"
            badge="Store Receive"
            onSubmit={submitInward}
          >
            <ErpFormSection step={1} title="Select Material Category & Item">
              <div className="flex flex-wrap gap-1.5">
                {KEY_CATEGORIES.slice(0, 17).map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      setInCatCode(c.code);
                      setInItemId('');
                    }}
                    className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-all ${
                      inCatCode === c.code
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    #{c.keyNumber} {c.name}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <ErpField label="Material / Specification" required>
                  <ErpSearchSelect
                    required
                    options={inFilteredItems}
                    value={inItemId}
                    placeholder={`Search ${inFilteredItems.length} items (incl. aliases)...`}
                    onChange={(val) => {
                      setInItemId(val);
                      const chosen = allItems.find((i) => i.id === val);
                      if (chosen?.attributes?.manufacturer && typeof chosen.attributes.manufacturer === 'string') {
                        setInCompany(chosen.attributes.manufacturer);
                      }
                      if (user.effectiveCanViewRates && chosen?.attributes?.presentPrice) {
                        setInRate(String(chosen.attributes.presentPrice));
                      }
                      if (chosen?.category.code === 'INK' && Number(chosen.attributes?.drumWtKg) > 0 && Number(inNos) > 0) {
                        setInGross(String(Number((Number(chosen.attributes.drumWtKg) * Number(inNos)).toFixed(3))));
                      }
                    }}
                  />
                </ErpField>
                <ErpField label="Inward Date" required>
                  <ErpInput type="date" required value={inDate} onChange={(e) => setInDate(e.target.value)} />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} title="Supplier, Challan & Lot Identity">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <ErpField label="Vendor / Supplier">
                  <ErpSearchSelect
                    options={vendorOptions}
                    value={inVendorId}
                    placeholder="Select Vendor..."
                    onChange={setInVendorId}
                  />
                </ErpField>
                <ErpField label="Company / Mfd Brand">
                  <ErpInput type="text" value={inCompany} onChange={(e) => setInCompany(e.target.value)} placeholder="e.g. UFLEX / RELIANCE" />
                </ErpField>
                <ErpField label="Challan / Bill No">
                  <ErpInput type="text" value={inChallan} onChange={(e) => setInChallan(e.target.value)} placeholder="CH-1042" />
                </ErpField>
                <ErpField label="Roll / Lot No" hint="Auto if blank">
                  <ErpInput type="text" value={inRollNo} onChange={(e) => setInRollNo(e.target.value)} placeholder="Auto: RL-YYYYMMDD-XXXX" className="uppercase font-mono" />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={3}
              title="Weight, Length & Balance Roll"
              tinted
              rightSlot={
                <span className="px-3 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-mono font-bold">
                  Net Weight: {inNetPreview} kg {inMtrMode === 'AUTO' && selectedInGmsPerMtr > 0 ? `• Auto Mtr: ${inAutoMtrPreview} m` : ''}
                </span>
              }
            >
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                <ErpField label="Gross Weight" required>
                  <ErpInput type="number" step="0.001" required placeholder="0.00" unit="Kg" value={inGross} onChange={(e) => setInGross(e.target.value)} />
                </ErpField>
                <ErpField label="Core / Tare">
                  <ErpInput type="number" step="0.001" placeholder="0.00" unit="Kg" value={inCore} onChange={(e) => setInCore(e.target.value)} />
                </ErpField>
                <ErpField label="Mtr Mode">
                  <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-1 rounded-lg h-10">
                    {(['AUTO', 'MANUAL'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setInMtrMode(m)}
                        className={`rounded-md text-xs font-semibold ${
                          inMtrMode === m ? 'bg-indigo-600 text-white shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </ErpField>
                <ErpField label="Length">
                  <ErpInput
                    type="number"
                    step="0.01"
                    unit="Mtr"
                    disabled={inMtrMode === 'AUTO' && selectedInGmsPerMtr > 0}
                    placeholder="0"
                    value={inMtrMode === 'AUTO' && selectedInGmsPerMtr > 0 ? String(inAutoMtrPreview) : inMtr}
                    onChange={(e) => setInMtr(e.target.value)}
                  />
                </ErpField>
                <ErpField
                  label={inCatCode === 'INK' ? 'Drums / Buckets' : 'Rolls / Drums'}
                  hint={
                    inCatCode === 'INK' && Number(selectedInItem?.attributes?.drumWtKg) > 0
                      ? `Pack: ${selectedInItem?.attributes?.drumWtKg} kg/drum`
                      : undefined
                  }
                >
                  <ErpInput
                    type="number"
                    unit={inCatCode === 'INK' ? 'Drums' : 'Nos'}
                    value={inNos}
                    onChange={(e) => {
                      const nextNos = e.target.value;
                      setInNos(nextNos);
                      const drumWt = Number(selectedInItem?.attributes?.drumWtKg || 0);
                      if (inCatCode === 'INK' && drumWt > 0 && Number(nextNos) > 0) {
                        setInGross(String(Number((drumWt * Number(nextNos)).toFixed(3))));
                      }
                    }}
                  />
                </ErpField>
                {user.effectiveCanViewRates && (
                  <ErpField label="Purchase Rate">
                    <ErpInput type="number" step="0.01" placeholder="0.00" unit="₹/Kg" value={inRate} onChange={(e) => setInRate(e.target.value)} />
                  </ErpField>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span>Balance Roll:</span>
                  {[true, false].map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setInBalanceRoll(val)}
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold ${
                        inBalanceRoll === val ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {val ? 'YES' : 'NO'}
                    </button>
                  ))}
                </div>
                <div className="flex-1 min-w-[220px]">
                  <ErpInput
                    type="text"
                    value={inRemarks}
                    onChange={(e) => setInRemarks(e.target.value)}
                    placeholder="Inward remarks (optional)"
                  />
                </div>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetInwardForm}
              submitLabel="Save Inward GRN"
              submitColor="emerald"
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 3: OUTWARD ISSUE */}
      {subTab === 'outward' &&
        (!canOutward ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">Outward issue permission required.</div>
        ) : (
          <ErpFormShell
            title="Material Outward Issue (Dept / Job)"
            subtitle="Issues stock atomically with PostgreSQL FOR UPDATE row locking"
            badge="Same as Inward"
            onSubmit={submitOutward}
          >
            <ErpFormSection
              step={1}
              title="Select Active Roll / Lot"
              rightSlot={
                selectedOutUnit && (
                  <span className="px-3 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-mono font-bold">
                    Available: {outAvailKg} kg {outAvailMtr > 0 ? `• ${outAvailMtr} m` : ''}
                  </span>
                )
              }
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <ErpField label="Active Roll / Lot" required className="md:col-span-2">
                  <ErpSearchSelect
                    required
                    options={rollOptions}
                    value={outUnitId}
                    placeholder={`Search ${units.length} active rolls...`}
                    onChange={(val) => {
                      setOutUnitId(val);
                      setOutIssueKg('');
                      setOutIssueMtr('');
                    }}
                  />
                </ErpField>
                <ErpField label="Issue Date" required>
                  <ErpInput type="date" required value={outDate} onChange={(e) => setOutDate(e.target.value)} />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={2}
              title="Issue Quantity & Department Allocation"
              tinted
              rightSlot={
                selectedOutUnit && (
                  <span className="px-3 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-mono font-bold">
                    Closing After Issue: {outClosingKg} kg
                  </span>
                )
              }
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <ErpField label="Issue Weight" required>
                  <ErpInput
                    type="number"
                    step="0.001"
                    required
                    unit="Kg"
                    max={outAvailKg || undefined}
                    placeholder="0.00"
                    value={outIssueKg}
                    onChange={(e) => setOutIssueKg(e.target.value)}
                  />
                </ErpField>
                <ErpField label="Issue Length">
                  <ErpInput type="number" step="0.01" unit="Mtr" placeholder="0" value={outIssueMtr} onChange={(e) => setOutIssueMtr(e.target.value)} />
                </ErpField>
                <ErpField label="Job Name" required>
                  <ErpInput type="text" required placeholder="e.g. ADANI / FILM KAKU JI" value={outJobName} onChange={(e) => setOutJobName(e.target.value)} />
                </ErpField>
                <ErpField label="Used In">
                  <ErpInput type="text" placeholder="e.g. Film Lam Fabric" value={outUsedIn} onChange={(e) => setOutUsedIn(e.target.value)} />
                </ErpField>
              </div>

              <ErpField label="Issue To Department" required>
                <div className="flex flex-wrap gap-1.5">
                  {(Object.entries(DEPARTMENT_LABELS) as Array<[DepartmentCode, string]>).map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setOutDept(code)}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-all ${
                        outDept === code
                          ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </ErpField>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span>Balance Roll Left?</span>
                  <button
                    type="button"
                    onClick={() => setOutBalanceRoll(true)}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold ${
                      outBalanceRoll ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600'
                    }`}
                  >
                    YES (Partial)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOutBalanceRoll(false);
                      if (selectedOutUnit) {
                        setOutIssueKg(String(outAvailKg));
                        if (outAvailMtr > 0) setOutIssueMtr(String(outAvailMtr));
                      }
                    }}
                    className={`h-8 px-3 rounded-lg border text-xs font-semibold ${
                      !outBalanceRoll ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600'
                    }`}
                  >
                    NO (Full Finish)
                  </button>
                </div>
                <div className="flex-1 min-w-[200px]">
                  <ErpInput
                    type="text"
                    value={outRemarks}
                    onChange={(e) => setOutRemarks(e.target.value)}
                    placeholder="Issue remarks (optional)"
                  />
                </div>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              submitLabel="Confirm Outward Issue"
              submitColor="amber"
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* TAB 4: MOVEMENT LEDGER */}
      {subTab === 'ledger' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5">
          <div className="shrink-0 bg-white rounded-xl border border-slate-200/90 py-2.5 px-3 shadow-2xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {['ALL', 'INWARD', 'OUTWARD_ISSUE', 'PRODUCTION_CONSUME', 'PRODUCTION_OUTPUT', 'WASTAGE', 'OPENING'].map((mt) => (
                <button
                  key={mt}
                  onClick={() => setLedgerType(mt)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    ledgerType === mt ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {mt}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadLedger()}
                  placeholder="Search Roll, Job, Item, PO Desc..."
                  className={`${erpControlClass('sm')} w-full pl-8 pr-2.5`}
                />
              </div>
              <button onClick={loadLedger} className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                Filter
              </button>
            </div>
          </div>

          <ErpTableCard pagination={ledgerPagination} itemLabel="ledger entries">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead className={ERP_STICKY_THEAD_CLS}>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-3 font-semibold">Date</th>
                  <th className="py-2.5 px-3 font-semibold">Type</th>
                  <th className="py-2.5 px-3 font-semibold">Item &amp; Roll No</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Delta Kg</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Item Closing Kg</th>
                  <th className="py-2.5 px-3 font-semibold">Vendor / Dept / Job</th>
                  {user.effectiveCanViewRates && <th className="py-2.5 px-3 font-semibold text-right">Rate</th>}
                  <th className="py-2.5 px-3 font-semibold">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-400">Loading ledger entries...</td></tr>
                ) : ledgerPagination.pagedItems.length === 0 ? (
                  <tr><td colSpan={8} className="py-8 text-center text-slate-400">No ledger movements found.</td></tr>
                ) : (
                  ledgerPagination.pagedItems.map((l) => {
                    const delta = Number(l.deltaNetKg);
                    const badge =
                      l.movementType === 'INWARD' || l.movementType === 'PRODUCTION_OUTPUT'
                        ? 'bg-emerald-50 text-emerald-700'
                        : l.movementType === 'OUTWARD_ISSUE' || l.movementType === 'PRODUCTION_CONSUME'
                          ? 'bg-amber-50 text-amber-700'
                          : 'bg-slate-100 text-slate-700';
                    return (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 text-xs font-mono text-slate-500">{l.entryDate.slice(0, 10)}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${badge}`}>
                            {l.movementType}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{l.item.displayName}</div>
                          {l.stockUnit?.poReceipts?.[0]?.poItem?.descriptionOverride &&
                            l.stockUnit.poReceipts[0].poItem.descriptionOverride !== l.item.displayName && (
                              <div className="text-[10px] text-sky-700 font-medium">
                                PO: {l.stockUnit.poReceipts[0].poItem.descriptionOverride}
                              </div>
                            )}
                          <div className="text-[11px] font-mono text-indigo-600">{l.stockUnit?.rollNo || '—'}</div>
                        </td>
                        <td className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums ${delta >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {delta >= 0 ? `+${delta}` : delta} kg
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{Number(l.closingNetKg).toLocaleString()} kg</td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {l.vendor?.name || l.departmentCode || '—'}
                          {l.jobName && <div className="text-[11px] text-slate-400">Job: {l.jobName} {l.usedIn ? `• ${l.usedIn}` : ''}</div>}
                        </td>
                        {user.effectiveCanViewRates && (
                          <td className="py-2.5 px-3 text-right font-mono text-xs">{l.ratePerKg ? `₹${l.ratePerKg}` : '—'}</td>
                        )}
                        <td className="py-2.5 px-3 text-xs font-mono text-slate-500">{l.createdBy?.empCode || 'SEED'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </ErpTableCard>
        </div>
      )}
    </div>
  );
}
