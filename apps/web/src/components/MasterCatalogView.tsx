import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_FIELD_UNITS,
  KEY_CATEGORIES,
  DEFINE_OPTIONS,
  buildDefineSku,
  formatRoleTier,
  hasPermission,
  parseInkSpec,
  parseUnlamFabricSpec,
  type CategoryDefinition,
  type CategoryGroup,
  type DefineSkuInput,
} from '@jps/shared';
import { Plus, Search, Lock, Trash2, Sparkles, X, Edit3 } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormSection,
  ErpInput,
  ErpSearchSelect,
  ErpSelect,
} from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpTableCard, usePagination } from './erp/ErpTableKit';

interface MasterItem {
  id: string;
  skuCode: string;
  displayName: string;
  aliases?: string[];
  baseUom: string;
  secondaryUom: string | null;
  attributes: Record<string, string | number | boolean | null>;
  category: { code: string; name: string; group: string; keyNumber: number };
  openingStock: {
    grossKg: string;
    coreKg: string;
    netKg: string;
    mtr: string;
    nosRolls: number;
    lockedAt: string | null;
  } | null;
}

export function MasterCatalogView({
  user,
  initialCategoryCode,
}: {
  user: SessionUser;
  initialCategoryCode?: string;
}) {
  const initialCatObj = KEY_CATEGORIES.find((c) => c.code === initialCategoryCode);
  const [groupFilter, setGroupFilter] = useState<'ALL' | CategoryGroup>(initialCatObj?.group ?? 'WIP');
  const [selectedCat, setSelectedCat] = useState<string>(initialCategoryCode || 'UNLAM_FABRIC');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterItem | null>(null);

  // Create / Edit form state
  const [createCatCode, setCreateCatCode] = useState<string>(initialCategoryCode || 'UNLAM_FABRIC');
  const [displayName, setDisplayName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [aliases, setAliases] = useState<string[]>([]);
  const [aliasDraft, setAliasDraft] = useState('');
  const [itemVendorId, setItemVendorId] = useState('');
  const [customMfg, setCustomMfg] = useState('');
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [grossKg, setGrossKg] = useState('0');
  const [coreKg, setCoreKg] = useState('0');
  const [mtr, setMtr] = useState('0');
  const [nosRolls, setNosRolls] = useState('0');
  const [vendors, setVendors] = useState<
    Array<{ id: string; partyCode: string; name: string; gstin: string | null; city: string | null }>
  >([]);
  const aliasInputRef = useRef<HTMLInputElement>(null);
  const [useDefineBuilder, setUseDefineBuilder] = useState(false);
  const [defineInput, setDefineInput] = useState<DefineSkuInput>({
    product: 'B',
    layerType: 'F',
    polymer: 'P',
    colorStyle: 'W',
    lamination: 'L',
    form: 'T',
    bottomType: 'S',
    topType: 'S',
  });

  const canCreate = hasPermission(user, 'MASTER_CREATE');
  const canEdit = hasPermission(user, 'MASTER_EDIT');
  const canDelete = hasPermission(user, 'MASTER_DELETE');
  const canLock = hasPermission(user, 'LOCK_OPENING_STOCK');
  const itemsPagination = usePagination(items, 25);

  const visibleCategories =
    groupFilter === 'ALL'
      ? KEY_CATEGORIES
      : KEY_CATEGORIES.filter((c) => c.group === groupFilter);

  const activeCategoryDef: CategoryDefinition =
    KEY_CATEGORIES.find((c) => c.code === (selectedCat === 'ALL' ? createCatCode : selectedCat)) ??
    KEY_CATEGORIES[0];

  async function loadItems() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (selectedCat !== 'ALL') qs.set('categoryCode', selectedCat);
      else if (groupFilter !== 'ALL') qs.set('group', groupFilter);
      if (search.trim()) qs.set('q', search.trim());
      qs.set('limit', '1000');
      const res = await apiFetch<{ items: MasterItem[] }>(`/api/v1/items?${qs.toString()}`);
      setItems(res.items);
      itemsPagination.resetPage();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load items');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialCategoryCode) {
      const found = KEY_CATEGORIES.find((c) => c.code === initialCategoryCode);
      if (found) {
        setGroupFilter(found.group);
        setSelectedCat(found.code);
        setCreateCatCode(found.code);
      }
    }
  }, [initialCategoryCode]);

  useEffect(() => {
    loadItems();
  }, [selectedCat, groupFilter]);

  useEffect(() => {
    if (!canCreate && !canEdit) return;
    apiFetch<{
      parties: Array<{ id: string; partyCode: string; name: string; gstin: string | null; city: string | null }>;
    }>('/api/v1/parties?role=VENDOR')
      .then((res) => setVendors(res.parties))
      .catch(() => {
        /* vendor prefetch is optional */
      });
  }, [canCreate, canEdit]);

  const vendorOptions = useMemo(
    () =>
      vendors.map((v) => ({
        value: v.id,
        label: `${v.name} (${v.partyCode})`,
        sublabel: [v.gstin ? `GSTIN: ${v.gstin}` : null, v.city].filter(Boolean).join(' · '),
      })),
    [vendors]
  );

  function handleGroupChange(g: 'ALL' | CategoryGroup) {
    setGroupFilter(g);
    if (g === 'ALL') {
      setSelectedCat('ALL');
    } else {
      const first = KEY_CATEGORIES.find((c) => c.group === g);
      if (first) {
        setSelectedCat(first.code);
        setCreateCatCode(first.code);
      }
    }
  }

  const modalCategoryDef: CategoryDefinition =
    KEY_CATEGORIES.find((c) => c.code === (editingItem ? editingItem.category.code : activeCategoryDef.code)) ??
    activeCategoryDef;

  function addAliasTokens(rawText: string) {
    const tokens = rawText
      .split(/[\n,]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (tokens.length === 0) return;
    setAliases((prev) => Array.from(new Set([...prev, ...tokens])));
    setAliasDraft('');
  }

  function handleNameChange(val: string) {
    setDisplayName(val);
    if (modalCategoryDef.code === 'UNLAM_FABRIC' || modalCategoryDef.code === 'UNLAM_FABRIC_PURCHASE') {
      const parsed = parseUnlamFabricSpec(val);
      if (parsed) {
        setAttrs((prev) => ({
          ...prev,
          widthInch: String(parsed.widthInch),
          polymer: parsed.polymer,
          denierWeight: String(parsed.denierWeight),
          styleColor: parsed.styleColor,
          form: parsed.form,
        }));
      }
    } else if (modalCategoryDef.code === 'INK') {
      const parsedInk = parseInkSpec(val);
      if (parsedInk) {
        setAttrs((prev) => ({
          ...prev,
          ...(parsedInk.manufacturer ? { manufacturer: parsedInk.manufacturer } : {}),
          ...(parsedInk.inkSeries ? { inkSeries: parsedInk.inkSeries } : {}),
          ...(parsedInk.inkType ? { inkType: parsedInk.inkType } : {}),
          ...(parsedInk.colour ? { colour: parsedInk.colour } : {}),
          ...(parsedInk.code ? { code: parsedInk.code } : {}),
        }));
      }
    }
  }

  function openCreateModal() {
    setEditingItem(null);
    setModalError('');
    const targetCode = selectedCat !== 'ALL' ? selectedCat : createCatCode;
    if (selectedCat !== 'ALL') setCreateCatCode(selectedCat);
    setDisplayName('');
    setSkuCode('');
    setAliases([]);
    setAliasDraft('');
    setItemVendorId('');
    setCustomMfg('');
    setInvoiceNo('');
    setInvoiceDate('');
    setAttrs(targetCode === 'INK' ? { hsnCode: '3215.1990', outputUnit: 'KG', drumWtKg: '20' } : {});
    setGrossKg('0');
    setCoreKg('0');
    setMtr('0');
    setNosRolls('0');
    setShowCreate(true);
  }

  function openEditModal(it: MasterItem, focusAlias = false) {
    setEditingItem(it);
    setModalError('');
    setCreateCatCode(it.category.code);
    setDisplayName(it.displayName);
    setSkuCode(it.skuCode);
    setAliases(it.aliases ?? []);
    setAliasDraft('');
    setCustomMfg('');
    setInvoiceNo('');
    setInvoiceDate('');
    const attrStr: Record<string, string> = {};
    for (const [k, v] of Object.entries(it.attributes || {})) {
      if (v !== null && v !== undefined) attrStr[k] = String(v);
    }
    const matchedVendor = attrStr.vendorName
      ? vendors.find((v) => v.name.toUpperCase() === attrStr.vendorName.toUpperCase())
      : undefined;
    setItemVendorId(matchedVendor?.id ?? '');
    setAttrs(attrStr);
    setGrossKg(it.openingStock ? String(Number(it.openingStock.grossKg)) : '0');
    setCoreKg(it.openingStock ? String(Number(it.openingStock.coreKg)) : '0');
    setMtr(it.openingStock ? String(Number(it.openingStock.mtr)) : '0');
    setNosRolls(it.openingStock ? String(it.openingStock.nosRolls) : '0');
    setShowCreate(true);
    if (focusAlias) {
      setTimeout(() => aliasInputRef.current?.focus(), 60);
    }
  }

  const netPreview = Math.max(0, Number(((Number(grossKg) || 0) - (Number(coreKg) || 0)).toFixed(3)));

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setModalError('');
    setSubmitting(true);
    try {
      const targetDef = modalCategoryDef;
      const parsedAttrs: Record<string, string | number> = {};
      for (const field of targetDef.fields) {
        const val = attrs[field.key];
        if (val !== undefined && val !== '') {
          parsedAttrs[field.key] = field.type === 'number' ? Number(val) : val;
        }
      }
      if (parsedAttrs.manufacturer === 'OTHER' && customMfg.trim()) {
        parsedAttrs.manufacturer = customMfg.trim().toUpperCase();
      }
      const chosenVendor = vendors.find((v) => v.id === itemVendorId);
      if (chosenVendor) {
        parsedAttrs.vendorName = chosenVendor.name;
      }

      const parsedAliases = Array.from(
        new Set(
          [
            ...aliases,
            ...aliasDraft
              .split(/[\n,]+/)
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean),
          ].filter(Boolean)
        )
      );

      const g = Number(grossKg) || 0;
      const c = Number(coreKg) || 0;
      const net = Math.max(0, Number((g - c).toFixed(3)));
      const finalSku = useDefineBuilder ? buildDefineSku(defineInput) : skuCode.trim() || undefined;
      const effBaseUom =
        targetDef.code === 'INK' && attrs.outputUnit ? attrs.outputUnit : targetDef.baseUom;

      if (editingItem) {
        await apiFetch(`/api/v1/items/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            displayName,
            aliases: parsedAliases,
            vendorId: itemVendorId || null,
            baseUom: effBaseUom,
            secondaryUom: targetDef.secondaryUom,
            attributes: parsedAttrs,
          }),
        });
      } else {
        await apiFetch('/api/v1/items', {
          method: 'POST',
          body: JSON.stringify({
            categoryCode: targetDef.code,
            skuCode: finalSku,
            displayName,
            aliases: parsedAliases,
            vendorId: itemVendorId || null,
            baseUom: effBaseUom,
            secondaryUom: targetDef.secondaryUom,
            attributes: parsedAttrs,
            openingStock:
              g > 0 || Number(mtr) > 0 || Number(nosRolls) > 0
                ? {
                    grossKg: g,
                    coreKg: c,
                    netKg: net,
                    mtr: Number(mtr) || 0,
                    nosRolls: Number(nosRolls) || 0,
                    vendorId: itemVendorId || null,
                    challanNo: invoiceNo.trim(),
                    inwardDate: invoiceDate || undefined,
                    ratePerKg:
                      user.effectiveCanViewRates && attrs.presentPrice ? Number(attrs.presentPrice) : undefined,
                    packingDesc:
                      targetDef.code === 'INK' && attrs.drumWtKg && Number(nosRolls) > 0
                        ? `${attrs.drumWtKg} X ${nosRolls}`
                        : undefined,
                  }
                : undefined,
          }),
        });
      }
      setShowCreate(false);
      setEditingItem(null);
      setDisplayName('');
      setSkuCode('');
      setAliases([]);
      setAliasDraft('');
      setItemVendorId('');
      setCustomMfg('');
      setInvoiceNo('');
      setInvoiceDate('');
      setAttrs({});
      setGrossKg('0');
      setCoreKg('0');
      setMtr('0');
      setNosRolls('0');
      await loadItems();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLockOpening(id: string) {
    try {
      await apiFetch(`/api/v1/items/${id}/lock-opening`, { method: 'POST' });
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lock failed');
    }
  }

  async function handleDeactivate(id: string) {
    if (!confirm('Deactivate this master item?')) return;
    try {
      await apiFetch(`/api/v1/items/${id}`, { method: 'DELETE' });
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-4">
      {/* Fixed Group Tabs + Category Pills + Search */}
      <div className="shrink-0 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Clean 4 Group Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'RM', label: 'Raw Material (8)' },
                { id: 'WIP', label: 'WIP & Fabrics (6)' },
                { id: 'FG', label: 'Finished Goods (7)' },
                { id: 'ALL', label: 'All 21' },
              ] as const
            ).map((g) => (
              <button
                key={g.id}
                onClick={() => handleGroupChange(g.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  groupFilter === g.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 justify-end min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadItems()}
                placeholder="Search SKU, spec or alias..."
                className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <button
              onClick={loadItems}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
            >
              Search
            </button>
            {canCreate && (
              <button
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
              >
                <Plus className="w-4 h-4" />
                Onboard {selectedCat === 'ALL' ? 'Product' : activeCategoryDef.name}
              </button>
            )}
          </div>
        </div>

        {/* Clickable Category Pills */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
          <button
            onClick={() => setSelectedCat('ALL')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
              selectedCat === 'ALL'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            All in {groupFilter}
          </button>
          {visibleCategories.map((c) => (
            <button
              key={c.code}
              onClick={() => {
                setSelectedCat(c.code);
                setCreateCatCode(c.code);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                selectedCat === c.code
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              #{c.keyNumber} {c.name}
            </button>
          ))}
        </div>

        {error && <div className="p-2.5 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}
      </div>

      {/* Unified ERP Form Modal (Create & Edit) */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            {/* Fixed Modal Header */}
            <div className="px-6 py-4 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-base font-bold text-slate-900 tracking-tight">
                    {editingItem ? `Edit ${modalCategoryDef.name}` : `Onboard New ${modalCategoryDef.name}`}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-700">
                    KEY #{modalCategoryDef.keyNumber} · {modalCategoryDef.group}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {modalCategoryDef.code === 'INK'
                    ? 'Company, Vendor, Ink Series, HSN, Aliases, Packing Size & O/P Unit'
                    : `Standardized master specifications & opening balance (${modalCategoryDef.baseUom})`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="flex-1 min-h-0 flex flex-col">
              {/* Scrollable Form Sections */}
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
                {modalError && (
                  <div className="p-4 sm:px-6">
                    <ErpBanner banner={{ type: 'err', text: modalError }} />
                  </div>
                )}

                <ErpFormSection
                  step={1}
                  title="Product Identity, Alias Codes & SKU"
                  subtitle={
                    modalCategoryDef.code === 'INK'
                      ? 'Paste or type invoice description to auto-extract Series, Type, Colour & Code'
                      : 'Enter primary specification and any alternate coded aliases'
                  }
                >
                  {selectedCat === 'ALL' && !editingItem && (
                    <ErpField label="Target Category" required>
                      <ErpSelect
                        value={createCatCode}
                        onChange={(e) => {
                          const nextCode = e.target.value;
                          setCreateCatCode(nextCode);
                          setAttrs(nextCode === 'INK' ? { hsnCode: '3215.1990', outputUnit: 'KG', drumWtKg: '20' } : {});
                        }}
                      >
                        {KEY_CATEGORIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            #{c.keyNumber} [{c.group}] {c.name}
                          </option>
                        ))}
                      </ErpSelect>
                    </ErpField>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <ErpField
                      label={modalCategoryDef.code === 'INK' ? 'Item Description of Goods' : 'Specification / Display Name'}
                      required
                      className="md:col-span-7"
                    >
                      <ErpInput
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => handleNameChange(e.target.value)}
                        placeholder={
                          modalCategoryDef.code === 'INK'
                            ? 'e.g. XGL-0365 ARSR TR. YELLOW 260 PR-24'
                            : modalCategoryDef.code === 'UNLAM_FABRIC'
                              ? 'e.g. 20 PP 3.6 WHITE TUBE'
                              : `Enter ${modalCategoryDef.name} specification`
                        }
                      />
                    </ErpField>

                    <ErpField label="Custom SKU Code" hint={editingItem ? 'Locked SKU' : 'Auto if blank'} className="md:col-span-5">
                      <ErpInput
                        type="text"
                        disabled={useDefineBuilder || Boolean(editingItem)}
                        value={useDefineBuilder ? buildDefineSku(defineInput) : skuCode}
                        onChange={(e) => setSkuCode(e.target.value)}
                        placeholder="Auto-generated"
                        className="font-mono uppercase"
                      />
                    </ErpField>
                  </div>

                  <ErpField label="Alias / Coded Names (Optional)" hint="Press Enter or comma to add">
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <input
                          ref={aliasInputRef}
                          type="text"
                          value={aliasDraft}
                          onChange={(e) => setAliasDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ',') {
                              e.preventDefault();
                              addAliasTokens(aliasDraft);
                            }
                          }}
                          placeholder={
                            modalCategoryDef.code === 'INK'
                              ? 'e.g. LAMITOP TR YELLOW 260, XGL-0365 Y260'
                              : 'Alternate coded names separated by comma...'
                          }
                          className="w-full h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-mono uppercase text-slate-900 placeholder:text-slate-400 shadow-2xs transition-all focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => addAliasTokens(aliasDraft)}
                          className="h-10 px-3.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 shrink-0"
                        >
                          + Add Alias
                        </button>
                      </div>
                      {aliases.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {aliases.map((al) => (
                            <span
                              key={al}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-xs font-mono font-semibold text-indigo-800"
                            >
                              {al}
                              <button
                                type="button"
                                onClick={() => setAliases((prev) => prev.filter((x) => x !== al))}
                                className="text-indigo-500 hover:text-red-600"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </ErpField>

                  {(modalCategoryDef.group === 'FG' || modalCategoryDef.group === 'WIP') && !editingItem && (
                    <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
                      <label className="flex items-center justify-between gap-2 text-xs font-bold text-indigo-950 cursor-pointer">
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={useDefineBuilder}
                            onChange={(e) => setUseDefineBuilder(e.target.checked)}
                            className="rounded accent-indigo-600"
                          />
                          <Sparkles className="w-4 h-4 text-indigo-600" />
                          Use DEFINE Sheet Smart SKU Builder
                        </span>
                        <span className="font-mono px-2.5 py-0.5 rounded-lg bg-white border border-indigo-200 text-indigo-700">
                          {buildDefineSku(defineInput)}
                        </span>
                      </label>
                      {useDefineBuilder && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <ErpSelect value={defineInput.product} onChange={(e) => setDefineInput({ ...defineInput, product: e.target.value as 'B' | 'F' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.product.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.layerType} onChange={(e) => setDefineInput({ ...defineInput, layerType: e.target.value as 'F' | 'N' | 'B' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.layerType.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.polymer} onChange={(e) => setDefineInput({ ...defineInput, polymer: e.target.value as 'P' | 'H' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.polymer.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.colorStyle} onChange={(e) => setDefineInput({ ...defineInput, colorStyle: e.target.value as 'W' | 'N' | 'C' | 'H' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.colorStyle.map((o, idx) => <option key={idx} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.lamination} onChange={(e) => setDefineInput({ ...defineInput, lamination: e.target.value as 'L' | 'U' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.lamination.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.form} onChange={(e) => setDefineInput({ ...defineInput, form: e.target.value as 'T' | 'B' | 'L' | 'C' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.form.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.bottomType} onChange={(e) => setDefineInput({ ...defineInput, bottomType: e.target.value as 'S' | 'D' | 'P' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.bottomType.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                          <ErpSelect value={defineInput.topType} onChange={(e) => setDefineInput({ ...defineInput, topType: e.target.value as 'S' | 'Z' | 'E' | 'H' })} className="!h-9 !text-xs">
                            {DEFINE_OPTIONS.topType.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                          </ErpSelect>
                        </div>
                      )}
                    </div>
                  )}
                </ErpFormSection>

                <ErpFormSection
                  step={2}
                  tinted
                  title={`${modalCategoryDef.name} Specifications`}
                  subtitle={
                    modalCategoryDef.code === 'INK'
                      ? 'Company brand, Vendor supplier, Series, HSN code, Packing & O/P unit'
                      : undefined
                  }
                >
                  {modalCategoryDef.code === 'INK' && (
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <ErpField label="Vendor / Supplier (On Invoice)" hint="Links Vendor Rate & Stock">
                        <ErpSearchSelect
                          options={vendorOptions}
                          value={itemVendorId}
                          onChange={setItemVendorId}
                          placeholder="Search Supplier e.g. REVEX PLASTICISERS..."
                        />
                      </ErpField>
                      {attrs.manufacturer === 'OTHER' && (
                        <ErpField label="Custom Company / Mfd Name">
                          <ErpInput
                            type="text"
                            value={customMfg}
                            onChange={(e) => setCustomMfg(e.target.value)}
                            placeholder="Enter Ink Manufacturer / Company..."
                            className="uppercase"
                          />
                        </ErpField>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {modalCategoryDef.fields
                      .filter((f) => !f.isRateField || user.effectiveCanViewRates)
                      .map((field) => {
                        const unit = CATEGORY_FIELD_UNITS[field.key];
                        const isPillSelect = field.type === 'select' && (field.options?.length ?? 0) <= 6;

                        if (isPillSelect) {
                          return (
                            <ErpField
                              key={field.key}
                              label={field.label}
                              required={field.required}
                              className="sm:col-span-2 lg:col-span-3"
                            >
                              <div className="flex flex-wrap gap-1.5">
                                {field.options?.map((opt) => {
                                  const selected = attrs[field.key] === opt;
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => setAttrs({ ...attrs, [field.key]: opt })}
                                      className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-all ${
                                        selected
                                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            </ErpField>
                          );
                        }

                        return (
                          <ErpField key={field.key} label={field.label} required={field.required}>
                            {field.type === 'select' ? (
                              <ErpSelect
                                required={field.required}
                                value={attrs[field.key] || ''}
                                onChange={(e) => setAttrs({ ...attrs, [field.key]: e.target.value })}
                              >
                                <option value="">Choose {field.label}...</option>
                                {attrs[field.key] && !field.options?.includes(attrs[field.key]) && (
                                  <option value={attrs[field.key]}>{attrs[field.key]}</option>
                                )}
                                {field.options?.map((opt) => (
                                  <option key={opt} value={opt}>{opt}</option>
                                ))}
                              </ErpSelect>
                            ) : (
                              <>
                                <ErpInput
                                  type={field.type}
                                  step="any"
                                  list={field.key === 'inkSeries' ? 'jps-catalog-ink-series' : undefined}
                                  required={field.required}
                                  unit={unit}
                                  value={attrs[field.key] || ''}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setAttrs((prev) => ({ ...prev, [field.key]: val }));
                                    if (field.key === 'drumWtKg' && Number(nosRolls) > 0 && Number(val) > 0) {
                                      setGrossKg(String(Number((Number(val) * Number(nosRolls)).toFixed(3))));
                                    }
                                  }}
                                  placeholder={field.placeholder || `Enter ${field.label}`}
                                />
                                {field.key === 'inkSeries' && (
                                  <datalist id="jps-catalog-ink-series">
                                    {['XGL-0365', 'XGL', 'XGS-0709', 'LAMITOP', 'OP MAX', 'EXTRULAM', 'FLEXTRUSION'].map(
                                      (s) => <option key={s} value={s} />
                                    )}
                                  </datalist>
                                )}
                              </>
                            )}
                          </ErpField>
                        );
                      })}
                  </div>
                </ErpFormSection>

                {!editingItem && (
                  <ErpFormSection
                    step={3}
                    title={modalCategoryDef.code === 'INK' ? 'Opening / Invoice Stock (Packing × Qty)' : 'Initial Opening Stock (Optional)'}
                    subtitle={
                      modalCategoryDef.code === 'INK'
                        ? 'Enter invoice details & drums (e.g. 20 Kg × 8 Drums = 160 Kg)'
                        : 'Initial balance will auto-initialize a Store rack lot'
                    }
                    rightSlot={
                      <div className="flex flex-wrap items-center gap-2">
                        {modalCategoryDef.code === 'INK' && attrs.drumWtKg && Number(nosRolls) > 0 && (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-mono font-bold">
                            Packing: {attrs.drumWtKg} × {nosRolls} = {(Number(attrs.drumWtKg) * Number(nosRolls)).toFixed(2)}{' '}
                            {attrs.outputUnit || 'KG'}
                          </span>
                        )}
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-mono font-bold">
                          Net: {netPreview} {modalCategoryDef.code === 'INK' ? attrs.outputUnit || 'KG' : 'kg'}
                        </span>
                      </div>
                    }
                  >
                    {modalCategoryDef.code === 'INK' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-1">
                        <ErpField label="Invoice / Challan No" hint="From Tax Invoice">
                          <ErpInput
                            type="text"
                            value={invoiceNo}
                            onChange={(e) => setInvoiceNo(e.target.value)}
                            placeholder="e.g. -RAI/26-27/92202"
                            className="font-mono uppercase"
                          />
                        </ErpField>
                        <ErpField label="Invoice Date">
                          <ErpInput type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                        </ErpField>
                        <ErpField label="Packing Preview">
                          <div className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center text-xs font-mono text-slate-700">
                            {attrs.drumWtKg || '20'} Kg × {nosRolls || '0'} Drums → O/P: {attrs.outputUnit || 'KG'}
                          </div>
                        </ErpField>
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <ErpField label={modalCategoryDef.code === 'INK' ? 'No. of Drums' : 'Rolls / Nos'}>
                        <ErpInput
                          type="number"
                          unit={modalCategoryDef.code === 'INK' ? 'Drums' : 'Nos'}
                          value={nosRolls}
                          onChange={(e) => {
                            const cnt = e.target.value;
                            setNosRolls(cnt);
                            if (modalCategoryDef.code === 'INK' && Number(attrs.drumWtKg) > 0 && Number(cnt) > 0) {
                              setGrossKg(String(Number((Number(attrs.drumWtKg) * Number(cnt)).toFixed(3))));
                            }
                          }}
                        />
                      </ErpField>
                      <ErpField label={modalCategoryDef.code === 'INK' ? 'Qty / Gross Wt' : 'Gross Kg'}>
                        <ErpInput type="number" step="0.001" unit="Kg" value={grossKg} onChange={(e) => setGrossKg(e.target.value)} />
                      </ErpField>
                      <ErpField label="Core / Tare Kg">
                        <ErpInput type="number" step="0.001" unit="Kg" value={coreKg} onChange={(e) => setCoreKg(e.target.value)} />
                      </ErpField>
                      <ErpField label="Length">
                        <ErpInput type="number" step="0.01" unit="Mtr" value={mtr} onChange={(e) => setMtr(e.target.value)} />
                      </ErpField>
                    </div>
                  </ErpFormSection>
                )}
              </div>

              {/* Fixed Modal Footer */}
              <div className="shrink-0 px-6 py-3.5 bg-slate-50/90 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  All specifications &amp; coded aliases become instantly searchable in Store GRN, Production &amp; PO
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-10 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-50"
                  >
                    {submitting ? 'Saving...' : editingItem ? 'Update Master Product' : 'Save Master Product'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Items Table (Fixed Header + Sticky Column Heading + Scrollable Rows + Pagination) */}
      <ErpTableCard
        pagination={itemsPagination}
        itemLabel="master items"
        header={
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <span>
              Total catalog matches: <strong className="text-slate-800">{items.length}</strong> items
            </span>
            {!user.effectiveCanViewRates && (
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                Rates Hidden ({formatRoleTier(user.tier)})
              </span>
            )}
          </div>
        }
      >
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead className={ERP_STICKY_THEAD_CLS}>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <th className="py-2.5 px-3 font-semibold">SKU Code</th>
              <th className="py-2.5 px-3 font-semibold">Specification / Name</th>
              <th className="py-2.5 px-3 font-semibold">Alias / Coded Names</th>
              <th className="py-2.5 px-3 font-semibold">Category</th>
              <th className="py-2.5 px-3 font-semibold text-right">Opening Net Kg</th>
              <th className="py-2.5 px-3 font-semibold text-right">Mtr / Nos</th>
              {(canEdit || canLock || canDelete) && <th className="py-2.5 px-3 font-semibold text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={7} className="py-8 text-center text-slate-400">Loading items...</td></tr>
            ) : itemsPagination.pagedItems.length === 0 ? (
              <tr><td colSpan={7} className="py-8 text-center text-slate-400">No items in this category yet.</td></tr>
            ) : (
              itemsPagination.pagedItems.map((it) => (
                <tr key={it.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-xs text-indigo-700">{it.skuCode}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-slate-900">{it.displayName}</div>
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {Object.entries(it.attributes || {})
                        .filter(([, v]) => v !== null && v !== '')
                        .slice(0, 6)
                        .map(([k, v]) => (
                          <span key={k} className="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] text-slate-600">
                            {k}: {String(v)}
                          </span>
                        ))}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    {it.aliases && it.aliases.length > 0 ? (
                      <div className="flex flex-wrap gap-1 items-center">
                        {it.aliases.map((al) => (
                          <span
                            key={al}
                            className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-mono font-semibold text-indigo-800"
                          >
                            {al}
                          </span>
                        ))}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditModal(it, true)}
                            title="Add / Edit Alias"
                            className="px-1.5 py-0.5 rounded-full border border-dashed border-slate-300 text-[10px] font-semibold text-slate-500 hover:border-indigo-400 hover:text-indigo-700"
                          >
                            + Edit
                          </button>
                        )}
                      </div>
                    ) : canEdit ? (
                      <button
                        type="button"
                        onClick={() => openEditModal(it, true)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed border-slate-300 text-[11px] font-medium text-slate-500 hover:border-indigo-400 hover:text-indigo-700 hover:bg-indigo-50/50"
                      >
                        + Add Alias
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-600">{it.category.name}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {it.openingStock ? Number(it.openingStock.netKg).toLocaleString() : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-slate-600">
                    {it.openingStock
                      ? Number(it.openingStock.mtr) > 0
                        ? `${Number(it.openingStock.mtr).toLocaleString()} m`
                        : it.openingStock.nosRolls > 0
                          ? `${it.openingStock.nosRolls} nos`
                          : '—'
                      : '—'}
                  </td>
                  {(canEdit || canLock || canDelete) && (
                    <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                      {canEdit && (
                        <button
                          onClick={() => openEditModal(it)}
                          title="Edit Item & Aliases"
                          className="p-1.5 rounded hover:bg-indigo-50 text-indigo-600"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canLock && it.openingStock && !it.openingStock.lockedAt && (
                        <button
                          onClick={() => handleLockOpening(it.id)}
                          title="Lock Opening Stock"
                          className="p-1.5 rounded hover:bg-amber-50 text-amber-600"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {it.openingStock?.lockedAt && (
                        <span className="inline-block px-1.5 py-0.5 text-[11px] rounded bg-emerald-50 text-emerald-700">Locked</span>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDeactivate(it.id)}
                          title="Deactivate"
                          className="p-1.5 rounded hover:bg-red-50 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </ErpTableCard>
    </div>
  );
}
