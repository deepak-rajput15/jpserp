import React, { useEffect, useState } from 'react';
import {
  KEY_CATEGORIES,
  DEFINE_OPTIONS,
  buildDefineSku,
  hasPermission,
  type CategoryDefinition,
  type CategoryGroup,
  type DefineSkuInput,
} from '@jps/shared';
import { Plus, Search, Lock, Trash2, Sparkles, X } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';

interface MasterItem {
  id: string;
  skuCode: string;
  displayName: string;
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
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [createCatCode, setCreateCatCode] = useState<string>(initialCategoryCode || 'UNLAM_FABRIC');
  const [displayName, setDisplayName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [grossKg, setGrossKg] = useState('0');
  const [coreKg, setCoreKg] = useState('0');
  const [mtr, setMtr] = useState('0');
  const [nosRolls, setNosRolls] = useState('0');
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
  const canDelete = hasPermission(user, 'MASTER_DELETE');
  const canLock = hasPermission(user, 'LOCK_OPENING_STOCK');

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
      qs.set('limit', '250');
      const res = await apiFetch<{ items: MasterItem[] }>(`/api/v1/items?${qs.toString()}`);
      setItems(res.items);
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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const parsedAttrs: Record<string, string | number> = {};
      for (const field of activeCategoryDef.fields) {
        const val = attrs[field.key];
        if (val !== undefined && val !== '') {
          parsedAttrs[field.key] = field.type === 'number' ? Number(val) : val;
        }
      }
      const g = Number(grossKg) || 0;
      const c = Number(coreKg) || 0;
      const net = Math.max(0, Number((g - c).toFixed(3)));
      const finalSku = useDefineBuilder ? buildDefineSku(defineInput) : skuCode.trim() || undefined;

      await apiFetch('/api/v1/items', {
        method: 'POST',
        body: JSON.stringify({
          categoryCode: activeCategoryDef.code,
          skuCode: finalSku,
          displayName,
          baseUom: activeCategoryDef.baseUom,
          secondaryUom: activeCategoryDef.secondaryUom,
          attributes: parsedAttrs,
          openingStock:
            g > 0 || Number(mtr) > 0 || Number(nosRolls) > 0
              ? { grossKg: g, coreKg: c, netKg: net, mtr: Number(mtr) || 0, nosRolls: Number(nosRolls) || 0 }
              : undefined,
        }),
      });
      setShowCreate(false);
      setDisplayName('');
      setSkuCode('');
      setAttrs({});
      setGrossKg('0');
      setCoreKg('0');
      setMtr('0');
      setNosRolls('0');
      await loadItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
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
    <div className="space-y-4">
      {/* Group Tabs + Category Pills + Search */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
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
                placeholder="Search SKU or spec..."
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
                onClick={() => {
                  if (selectedCat !== 'ALL') setCreateCatCode(selectedCat);
                  setShowCreate(true);
                }}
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

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold">Onboard New {activeCategoryDef.name}</h3>
                <p className="text-xs text-slate-500">KEY #{activeCategoryDef.keyNumber} ({activeCategoryDef.group})</p>
              </div>
              <button onClick={() => setShowCreate(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              {selectedCat === 'ALL' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Target Category *</span>
                  <select
                    value={createCatCode}
                    onChange={(e) => {
                      setCreateCatCode(e.target.value);
                      setAttrs({});
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {KEY_CATEGORIES.map((c) => (
                      <option key={c.code} value={c.code}>#{c.keyNumber} [{c.group}] {c.name}</option>
                    ))}
                  </select>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Display Name / Specification *</span>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. 20 PP 3.6 WHITE TUBE"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">SKU Code (Auto if blank)</span>
                  <input
                    type="text"
                    disabled={useDefineBuilder}
                    value={useDefineBuilder ? buildDefineSku(defineInput) : skuCode}
                    onChange={(e) => setSkuCode(e.target.value)}
                    placeholder="Auto-generated"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-100"
                  />
                </label>
              </div>

              {(activeCategoryDef.group === 'FG' || activeCategoryDef.group === 'WIP') && (
                <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-indigo-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useDefineBuilder}
                      onChange={(e) => setUseDefineBuilder(e.target.checked)}
                    />
                    <Sparkles className="w-3.5 h-3.5" />
                    Use DEFINE Sheet SKU Builder ({buildDefineSku(defineInput)})
                  </label>
                  {useDefineBuilder && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <select value={defineInput.product} onChange={(e) => setDefineInput({ ...defineInput, product: e.target.value as 'B' | 'F' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.product.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.layerType} onChange={(e) => setDefineInput({ ...defineInput, layerType: e.target.value as 'F' | 'N' | 'B' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.layerType.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.polymer} onChange={(e) => setDefineInput({ ...defineInput, polymer: e.target.value as 'P' | 'H' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.polymer.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.colorStyle} onChange={(e) => setDefineInput({ ...defineInput, colorStyle: e.target.value as 'W' | 'N' | 'C' | 'H' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.colorStyle.map((o, idx) => <option key={idx} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.lamination} onChange={(e) => setDefineInput({ ...defineInput, lamination: e.target.value as 'L' | 'U' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.lamination.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.form} onChange={(e) => setDefineInput({ ...defineInput, form: e.target.value as 'T' | 'B' | 'L' | 'C' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.form.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.bottomType} onChange={(e) => setDefineInput({ ...defineInput, bottomType: e.target.value as 'S' | 'D' | 'P' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.bottomType.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                      <select value={defineInput.topType} onChange={(e) => setDefineInput({ ...defineInput, topType: e.target.value as 'S' | 'Z' | 'E' | 'H' })} className="rounded border p-1.5 bg-white">
                        {DEFINE_OPTIONS.topType.map((o) => <option key={o.code} value={o.code}>{o.code} - {o.label}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeCategoryDef.fields
                  .filter((f) => !f.isRateField || user.effectiveCanViewRates)
                  .map((field) => (
                    <label key={field.key} className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">
                        {field.label} {field.required && '*'}
                      </span>
                      {field.type === 'select' ? (
                        <select
                          required={field.required}
                          value={attrs[field.key] || ''}
                          onChange={(e) => setAttrs({ ...attrs, [field.key]: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                        >
                          <option value="">Select...</option>
                          {field.options?.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={field.type}
                          step="any"
                          required={field.required}
                          value={attrs[field.key] || ''}
                          onChange={(e) => setAttrs({ ...attrs, [field.key]: e.target.value })}
                          placeholder={field.placeholder}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      )}
                    </label>
                  ))}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-700">Initial Opening Stock (Optional)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-500">Gross Kg</span>
                    <input type="number" step="0.001" value={grossKg} onChange={(e) => setGrossKg(e.target.value)} className="w-full rounded border bg-white px-2 py-1.5" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Core Kg</span>
                    <input type="number" step="0.001" value={coreKg} onChange={(e) => setCoreKg(e.target.value)} className="w-full rounded border bg-white px-2 py-1.5" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Mtr</span>
                    <input type="number" step="0.01" value={mtr} onChange={(e) => setMtr(e.target.value)} className="w-full rounded border bg-white px-2 py-1.5" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-500">Rolls / Nos</span>
                    <input type="number" value={nosRolls} onChange={(e) => setNosRolls(e.target.value)} className="w-full rounded border bg-white px-2 py-1.5" />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Save Master Product</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Items Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>Showing <strong>{items.length}</strong> items</span>
          {!user.effectiveCanViewRates && (
            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">Rates Hidden ({user.tier})</span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2.5 px-3 font-semibold">SKU Code</th>
                <th className="py-2.5 px-3 font-semibold">Specification / Name</th>
                <th className="py-2.5 px-3 font-semibold">Category</th>
                <th className="py-2.5 px-3 font-semibold text-right">Opening Net Kg</th>
                <th className="py-2.5 px-3 font-semibold text-right">Mtr / Nos</th>
                {(canLock || canDelete) && <th className="py-2.5 px-3 font-semibold text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="py-8 text-center text-slate-400">Loading items...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-slate-400">No items in this category yet.</td></tr>
              ) : (
                items.map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono text-xs text-indigo-700">{it.skuCode}</td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-900">{it.displayName}</div>
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {Object.entries(it.attributes || {})
                          .filter(([, v]) => v !== null && v !== '')
                          .slice(0, 4)
                          .map(([k, v]) => (
                            <span key={k} className="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] text-slate-600">
                              {k}: {String(v)}
                            </span>
                          ))}
                      </div>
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
                    {(canLock || canDelete) && (
                      <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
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
        </div>
      </div>
    </div>
  );
}
