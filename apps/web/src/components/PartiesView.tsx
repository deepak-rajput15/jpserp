import React, { useEffect, useState } from 'react';
import {
  CATEGORY_BY_CODE,
  RAW_MATERIAL_CATEGORIES,
  formatRoleTier,
  hasPermission,
  type ValuationType,
} from '@jps/shared';
import { Building2, Plus, Phone, Mail, MapPin, Layers, IndianRupee, Search, Edit3, Check, Package } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { ErpField, ErpFormModal, ErpFormSection, ErpInput, ErpSelect } from './erp/ErpFormKit';
import { ErpExcelButton, ErpPagination, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp, type ExcelSheetSpec } from '../lib/excelExport';
import {
  ItemValuationCell,
  ValuationTypeSelector,
  getDefaultValuationFromDate,
} from './erp/ItemValuationKit';

interface Party {
  id: string;
  partyCode: string;
  name: string;
  roles: string[];
  suppliedCategories?: string[];
  gstin: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  creditDays: number;
  contacts: Array<{ id: string; name: string; phone: string; email?: string | null; designation: string | null; isPrimary?: boolean }>;
  linerSpecs: Array<{
    id: string;
    sizeLabel: string;
    material: string;
    weightGms: string;
    orderBufferKg: string;
  }>;
  vendorRates: Array<{
    id: string;
    ratePerUnit: string | null;
    valuationRate?: number | null;
    valuation?: { selectedSource?: string | null; selectedRate?: number | null } | null;
    uom: string;
    item: { id: string; skuCode: string; displayName: string };
  }>;
}

const PARTY_ROLES = ['VENDOR', 'MANUFACTURER', 'CUSTOMER', 'JOBWORKER', 'TRANSPORTER'] as const;

const PARTY_ROLE_BADGE: Record<string, string> = {
  VENDOR: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  MANUFACTURER: 'bg-purple-50 text-purple-700 border-purple-200',
  CUSTOMER: 'bg-sky-50 text-sky-700 border-sky-200',
  JOBWORKER: 'bg-amber-50 text-amber-700 border-amber-200',
  TRANSPORTER: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function PartiesView({ user }: { user: SessionUser }) {
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [rmFilter, setRmFilter] = useState<string>('ALL');
  const [valuationType, setValuationType] = useState<ValuationType>('LATEST_PURCHASE_PRICE');
  const [valuationFromDate, setValuationFromDate] = useState<string>(() => getDefaultValuationFromDate());
  const [searchQuery, setSearchQuery] = useState('');
  const [parties, setParties] = useState<Party[]>([]);
  const [selected, setSelected] = useState<Party | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Create party form
  const [name, setName] = useState('');
  const [partyCode, setPartyCode] = useState('');
  const [roles, setRoles] = useState<string[]>(['VENDOR']);
  const [suppliedCategories, setSuppliedCategories] = useState<string[]>([]);
  const [gstin, setGstin] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  // Add Liner Spec form
  const [linerSize, setLinerSize] = useState('');
  const [linerWeight, setLinerWeight] = useState('');
  const [linerBuffer, setLinerBuffer] = useState('0');

  const canCreate = hasPermission(user, 'PARTY_CREATE');
  const canEdit = hasPermission(user, 'PARTY_EDIT');

  async function loadParties() {
    try {
      const sp = new URLSearchParams();
      if (roleFilter !== 'ALL') sp.set('role', roleFilter);
      if (user.effectiveCanViewRates) {
        sp.set('valuationType', valuationType);
        if (valuationType === 'FROM_DATE_AVG' && valuationFromDate) {
          sp.set('valuationFromDate', valuationFromDate);
        }
      }
      const qs = sp.toString() ? `?${sp.toString()}` : '';
      const res = await apiFetch<{ parties: Party[] }>(`/api/v1/parties${qs}`);
      setParties(res.parties);
      if (selected) {
        const refreshed = res.parties.find((p) => p.id === selected.id) || null;
        setSelected(refreshed);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load parties');
    }
  }

  useEffect(() => {
    loadParties();
  }, [roleFilter, valuationType, valuationFromDate]);

  function openCreateModal() {
    setEditingParty(null);
    setModalError('');
    setName('');
    setPartyCode('');
    setRoles(roleFilter !== 'ALL' ? [roleFilter] : ['VENDOR']);
    setSuppliedCategories(rmFilter !== 'ALL' ? [rmFilter] : []);
    setGstin('');
    setEmail('');
    setAddress('');
    setCity('');
    setStateName('');
    setPincode('');
    setContactName('');
    setContactPhone('');
    setContactEmail('');
    setShowCreate(true);
  }

  function openEditModal(p: Party) {
    const primary = p.contacts.find((c) => c.isPrimary) || p.contacts[0];
    setEditingParty(p);
    setModalError('');
    setName(p.name);
    setPartyCode(p.partyCode);
    setRoles(p.roles.length > 0 ? p.roles : ['VENDOR']);
    setSuppliedCategories(p.suppliedCategories ?? []);
    setGstin(p.gstin || '');
    setEmail(p.email || '');
    setAddress(p.address || '');
    setCity(p.city || '');
    setStateName(p.state || '');
    setPincode(p.pincode || '');
    setContactName(primary?.name || '');
    setContactPhone(primary?.phone || '');
    setContactEmail(primary?.email || '');
    setShowCreate(true);
  }

  async function handleSaveParty(e: React.FormEvent) {
    e.preventDefault();
    setModalError('');
    setSubmitting(true);
    const canSupply = roles.includes('VENDOR') || roles.includes('MANUFACTURER');
    const cleanCategories = canSupply ? suppliedCategories : [];
    try {
      if (editingParty) {
        const res = await apiFetch<{ party: Party }>(`/api/v1/parties/${editingParty.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name,
            roles,
            suppliedCategories: cleanCategories,
            gstin,
            email,
            address,
            city,
            state: stateName,
            pincode,
            primaryContact:
              contactName.trim() && contactPhone.trim()
                ? {
                    name: contactName.trim(),
                    phone: contactPhone.trim(),
                    email: contactEmail.trim() || email.trim() || '',
                  }
                : undefined,
          }),
        });
        setShowCreate(false);
        setEditingParty(null);
        await loadParties();
        setSelected((prev) => (prev && prev.id === res.party.id ? { ...prev, ...res.party } : prev));
      } else {
        await apiFetch('/api/v1/parties', {
          method: 'POST',
          body: JSON.stringify({
            name,
            partyCode: partyCode.trim() || undefined,
            roles,
            suppliedCategories: cleanCategories,
            gstin,
            email,
            address,
            city,
            state: stateName,
            pincode,
            contacts:
              contactName && contactPhone
                ? [{ name: contactName, phone: contactPhone, email: contactEmail || email || '', isPrimary: true }]
                : [],
          }),
        });
        setShowCreate(false);
        await loadParties();
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to save party');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddLiner(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    try {
      await apiFetch(`/api/v1/parties/${selected.id}/liners`, {
        method: 'POST',
        body: JSON.stringify({
          sizeLabel: linerSize,
          material: 'LD',
          weightGms: Number(linerWeight),
          orderBufferKg: Number(linerBuffer) || 0,
        }),
      });
      setLinerSize('');
      setLinerWeight('');
      setLinerBuffer('0');
      await loadParties();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add liner spec');
    }
  }

  function toggleRole(r: string) {
    setRoles((prev) => (prev.includes(r) ? (prev.length > 1 ? prev.filter((x) => x !== r) : prev) : [...prev, r]));
  }

  function toggleSuppliedCategory(code: string) {
    setSuppliedCategories((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }

  const formatCatBadge = (code: string) => {
    const cat = CATEGORY_BY_CODE.get(code);
    return cat ? cat.name : code;
  };

  const canSupplyMaterial = roles.includes('VENDOR') || roles.includes('MANUFACTURER');

  const qLower = searchQuery.trim().toLowerCase();
  const visibleParties = parties.filter((p) => {
    if (rmFilter !== 'ALL' && !(p.suppliedCategories ?? []).includes(rmFilter)) {
      return false;
    }
    if (!qLower) return true;
    const catLabels = (p.suppliedCategories ?? []).map((c) => formatCatBadge(c));
    const hay = [
      p.name,
      p.partyCode,
      p.city,
      p.state,
      p.pincode,
      p.gstin,
      p.email,
      p.address,
      ...catLabels,
      ...p.contacts.map((c) => `${c.name} ${c.phone} ${c.email || ''}`),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(qLower);
  });
  const partiesPagination = usePagination(visibleParties, 12);

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <div className="shrink-0 bg-white rounded-xl border border-slate-200 px-3 py-2.5 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          {['ALL', ...PARTY_ROLES].map((r) => (
            <button
              key={r}
              onClick={() => {
                setRoleFilter(r);
                partiesPagination.resetPage();
              }}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                roleFilter === r ? 'bg-indigo-600 text-white shadow-2xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          <ErpSelect
            uiSize="sm"
            value={rmFilter}
            onChange={(e) => {
              setRmFilter(e.target.value);
              partiesPagination.resetPage();
            }}
            wrapperClassName="w-[152px] shrink-0"
          >
            <option value="ALL">All Raw Materials</option>
            {RAW_MATERIAL_CATEGORIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </ErpSelect>
          <div className="relative w-44 xl:w-52 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                partiesPagination.resetPage();
              }}
              placeholder="Search party, GST, RM..."
              className="h-8 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs w-full focus:outline-none focus:border-indigo-500 focus:bg-white"
            />
          </div>
          {canCreate && (
            <button
              onClick={openCreateModal}
              title="Onboard Vendor / Manufacturer / Party"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold shadow-sm shadow-indigo-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Onboard Party
            </button>
          )}
        </div>
      </div>

      {error && <div className="shrink-0 p-3 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Party List (Fixed Header + Scrollable Grid + Pinned Pagination) */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 min-h-[240px] flex flex-col overflow-hidden">
          <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-bold text-slate-800">Party Directory ({visibleParties.length})</span>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[11px] text-slate-500">Click any party to view details</span>
              <ErpExcelButton
                compact
                disabled={visibleParties.length === 0}
                onClick={() => {
                  const showRates = user.effectiveCanViewRates;
                  const sheets: ExcelSheetSpec[] = [
                    {
                      name: 'Vendors & Parties',
                      title: 'JPS Cloud ERP — Vendors, Manufacturers & Customers Directory',
                      subtitle: `Exported: ${getExportDateStamp()} · Filter: ${roleFilter} · Total: ${visibleParties.length}`,
                      headers: [
                        'S/N',
                        'Party Code',
                        'Name',
                        'Roles',
                        'Raw Materials Supplied',
                        'GSTIN',
                        'Email',
                        'Primary Contact',
                        'Phone',
                        'City',
                        'State',
                        'PIN Code',
                        'Credit Days',
                        'Liner Specs',
                      ],
                      rows: visibleParties.map((p, i) => {
                        const primary = p.contacts.find((c) => c.isPrimary) || p.contacts[0];
                        return [
                          i + 1,
                          p.partyCode,
                          p.name,
                          p.roles.join(', '),
                          (p.suppliedCategories || [])
                            .map((c) => CATEGORY_BY_CODE.get(c)?.name || c)
                            .join(', '),
                          p.gstin || '',
                          p.email || '',
                          primary?.name || '',
                          primary?.phone || '',
                          p.city || '',
                          p.state || '',
                          p.pincode || '',
                          p.creditDays || 0,
                          p.linerSpecs.length,
                        ];
                      }),
                    },
                    {
                      name: 'Liner Specs',
                      title: 'JPS Cloud ERP — Party Liner Specifications',
                      subtitle: `Exported: ${getExportDateStamp()}`,
                      headers: ['Party Code', 'Party Name', 'Size Label', 'Material', 'Weight (Gms)', 'Order Buffer (Kg)'],
                      rows: visibleParties.flatMap((p) =>
                        p.linerSpecs.map((ls) => [
                          p.partyCode,
                          p.name,
                          ls.sizeLabel,
                          ls.material,
                          Number(ls.weightGms || 0),
                          Number(ls.orderBufferKg || 0),
                        ])
                      ),
                    },
                  ];
                  if (showRates) {
                    sheets.push({
                      name: 'Vendor Rate Card',
                      title: `JPS Cloud ERP — Vendor Rate Card (${valuationType})`,
                      subtitle: `Exported: ${getExportDateStamp()}`,
                      headers: ['Party Code', 'Party Name', 'SKU', 'Item Name', 'Card Rate (INR)', 'UOM', `Valuation (${valuationType})`],
                      rows: visibleParties.flatMap((p) =>
                        p.vendorRates.map((vr) => [
                          p.partyCode,
                          p.name,
                          vr.item.skuCode,
                          vr.item.displayName,
                          vr.ratePerUnit != null ? Number(vr.ratePerUnit) : null,
                          vr.uom,
                          vr.valuationRate ?? vr.valuation?.selectedRate ?? null,
                        ])
                      ),
                    });
                  }
                  downloadExcelWorkbook({
                    fileName: `JPS_Parties_${roleFilter}_${getExportDateStamp()}.xlsx`,
                    sheets,
                  });
                }}
              />
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
            {partiesPagination.pagedItems.length === 0 ? (
              <div className="sm:col-span-2 py-12 text-center text-xs text-slate-400">
                No parties match current filters.
              </div>
            ) : (
              partiesPagination.pagedItems.map((p) => {
                const primaryContact = p.contacts.find((c) => c.isPrimary) || p.contacts[0];
                const loc = [p.city, p.state, p.pincode].filter(Boolean).join(', ');
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelected(p)}
                    className={`text-left bg-white rounded-xl border p-4 transition-colors ${
                      selected?.id === p.id ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-mono text-indigo-600">{p.partyCode}</div>
                        <div className="text-sm font-bold text-slate-900 truncate">{p.name}</div>
                      </div>
                      <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                    </div>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {p.roles.map((r) => (
                        <span
                          key={r}
                          className={`px-2 py-0.5 rounded-full border text-[10.5px] font-semibold ${
                            PARTY_ROLE_BADGE[r] || 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          }`}
                        >
                          {r}
                        </span>
                      ))}
                      {p.linerSpecs.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700">
                          {p.linerSpecs.length} Liner Specs
                        </span>
                      )}
                    </div>
                    {(p.suppliedCategories?.length ?? 0) > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {p.suppliedCategories!.slice(0, 3).map((code) => (
                          <span
                            key={code}
                            className="px-1.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200/80 text-[10px] font-medium text-emerald-800"
                          >
                            {formatCatBadge(code)}
                          </span>
                        ))}
                        {p.suppliedCategories!.length > 3 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-[10px] font-semibold text-slate-600">
                            +{p.suppliedCategories!.length - 3} RM
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-2.5 space-y-0.5 text-[11px] text-slate-500">
                      {loc && <div className="truncate">{loc}</div>}
                      {p.gstin && <div className="font-mono text-slate-600">GSTIN: {p.gstin}</div>}
                      {(primaryContact || p.email) && (
                        <div className="truncate text-slate-600">
                          {primaryContact ? `${primaryContact.name} (${primaryContact.phone})` : ''}
                          {primaryContact && p.email ? ' • ' : ''}
                          {p.email || ''}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <ErpPagination pagination={partiesPagination} pageSizeOptions={[12, 24, 48, 96]} itemLabel="parties" />
        </div>

        {/* Detail Panel (Independently Scrollable) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 overflow-y-auto min-h-[240px]">
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Kisi Vendor ya Customer par click karke details, Liner specs &amp; Rates dekhein.
            </div>
          ) : (
            <>
              <div className="border-b border-slate-200 pb-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-indigo-600">{selected.partyCode}</div>
                    <h3 className="text-base font-bold text-slate-900">{selected.name}</h3>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditModal(selected)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 shrink-0 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" /> Edit Info &amp; Roles
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {selected.roles.map((r) => (
                    <span
                      key={r}
                      className={`px-2 py-0.5 rounded-full border text-[10.5px] font-semibold ${
                        PARTY_ROLE_BADGE[r] || 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}
                    >
                      {r}
                    </span>
                  ))}
                </div>
                {selected.gstin && <div className="text-xs font-mono text-slate-600">GSTIN: {selected.gstin}</div>}
                {selected.email && (
                  <div className="text-xs text-slate-600 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{selected.email}</span>
                  </div>
                )}
                {(selected.address || selected.city || selected.state || selected.pincode) && (
                  <div className="text-xs text-slate-500 flex items-start gap-1.5 pt-0.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span>
                      {[selected.address, selected.city, selected.state].filter(Boolean).join(', ')}
                      {selected.pincode ? ` - ${selected.pincode}` : ''}
                    </span>
                  </div>
                )}
              </div>

              {(selected.roles.includes('VENDOR') || selected.roles.includes('MANUFACTURER')) && (
                <div className="space-y-1.5 bg-emerald-50/50 border border-emerald-200/70 rounded-xl p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-emerald-600" />
                      Raw Materials Supplied ({selected.suppliedCategories?.length ?? 0})
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(selected)}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                      >
                        {(selected.suppliedCategories?.length ?? 0) > 0 ? 'Update RM' : '+ Assign RM'}
                      </button>
                    )}
                  </div>
                  {(selected.suppliedCategories?.length ?? 0) > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {selected.suppliedCategories!.map((code) => (
                        <span
                          key={code}
                          className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[11px] font-medium text-emerald-800"
                        >
                          {formatCatBadge(code)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-500">
                      No raw material categories linked yet.
                    </div>
                  )}
                </div>
              )}

              {selected.contacts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" /> Contacts
                  </div>
                  {selected.contacts.map((c) => (
                    <div key={c.id} className="text-xs bg-slate-50 rounded-lg p-2 space-y-0.5">
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">{c.name}</span>
                        <span className="font-mono text-slate-600">{c.phone}</span>
                      </div>
                      {c.email && <div className="text-[11px] text-slate-500">{c.email}</div>}
                    </div>
                  ))}
                </div>
              )}

              {/* Liner Specs */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" /> Party Liner Specs ({selected.linerSpecs.length})
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {selected.linerSpecs.map((ls) => (
                    <div key={ls.id} className="text-xs bg-amber-50/60 border border-amber-200 rounded-lg p-2 flex justify-between">
                      <span className="font-medium text-slate-800">{ls.sizeLabel}</span>
                      <span className="font-mono text-slate-600">{ls.material} • {ls.weightGms}g</span>
                    </div>
                  ))}
                </div>
                {canEdit && (
                  <form onSubmit={handleAddLiner} className="pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Add Liner Spec
                    </div>
                    <ErpInput
                      type="text"
                      required
                      value={linerSize}
                      onChange={(e) => setLinerSize(e.target.value)}
                      placeholder='Size e.g. 24" X (39" + 2.5")'
                      className="!h-9 !text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <ErpInput
                        type="number"
                        step="0.1"
                        required
                        value={linerWeight}
                        onChange={(e) => setLinerWeight(e.target.value)}
                        placeholder="Weight"
                        unit="Gms"
                        className="!h-9 !text-xs"
                      />
                      <ErpInput
                        type="number"
                        step="0.1"
                        value={linerBuffer}
                        onChange={(e) => setLinerBuffer(e.target.value)}
                        placeholder="Buffer"
                        unit="Kg"
                        className="!h-9 !text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full h-9 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-semibold shadow-sm shadow-indigo-500/20 cursor-pointer"
                    >
                      Save Liner Spec
                    </button>
                  </form>
                )}
              </div>

              {/* Vendor Rates (Tier 1 / Accounts only) */}
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <IndianRupee className="w-3.5 h-3.5" /> Vendor Rate Card
                  </div>
                  {user.effectiveCanViewRates && (
                    <ValuationTypeSelector
                      compact
                      valuationType={valuationType}
                      onChangeType={setValuationType}
                      fromDate={valuationFromDate}
                      onChangeFromDate={setValuationFromDate}
                    />
                  )}
                </div>
                {!user.effectiveCanViewRates ? (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Rate visibility is restricted for {formatRoleTier(user.tier)}.
                  </div>
                ) : selected.vendorRates.length === 0 ? (
                  <div className="text-xs text-slate-400">No item rates mapped yet.</div>
                ) : (
                  selected.vendorRates.map((vr) => (
                    <div key={vr.id} className="text-xs bg-slate-50 rounded-lg px-2 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-800">{vr.item.displayName}</div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          Card: ₹{vr.ratePerUnit}/{vr.uom}
                        </div>
                      </div>
                      <ItemValuationCell
                        itemId={vr.item.id}
                        itemName={vr.item.displayName}
                        uom={vr.uom}
                        valuationType={valuationType}
                        fromDate={valuationFromDate}
                        rate={vr.valuationRate ?? (vr.ratePerUnit != null ? Number(vr.ratePerUnit) : null)}
                        source={vr.valuation?.selectedSource ?? null}
                        canEditMarketPrice={canEdit}
                        onMarketPriceSaved={() => void loadParties()}
                      />
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Party Modal */}
      {showCreate && (
        <ErpFormModal
          title={editingParty ? `Edit Party — ${editingParty.name}` : 'Onboard Vendor / Manufacturer / Party'}
          badge={editingParty ? editingParty.partyCode : undefined}
          subtitle="Full GST, Email, PIN & Contact info differentiates same-name parties & auto-fetches on POs"
          icon={<Building2 className="w-4 h-4" />}
          maxWidth="2xl"
          error={modalError || null}
          onClose={() => {
            setShowCreate(false);
            setEditingParty(null);
          }}
          onSubmit={handleSaveParty}
          submitLabel={editingParty ? 'Save Party Updates' : 'Onboard Party'}
          submitting={submitting}
          footerNote="Details auto-populate across Purchase Orders, Masters, GRN & Dispatch"
        >
          <ErpFormSection
            step={1}
            title="Business Identity & Party Roles"
            subtitle="Select one or more roles (e.g. Vendor + Manufacturer together) and assign a party code"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ErpField label="Party Name" required className="sm:col-span-2">
                <ErpInput type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. RELIANCE POLYMERS" />
              </ErpField>
              <ErpField label="Party Code" hint={editingParty ? 'Locked Code' : 'Auto if blank'}>
                <ErpInput
                  type="text"
                  disabled={Boolean(editingParty)}
                  value={partyCode}
                  onChange={(e) => setPartyCode(e.target.value)}
                  placeholder="RELIANCE-AHD"
                  className="uppercase placeholder:normal-case font-mono"
                />
              </ErpField>
            </div>
            <ErpField label="Party Roles" required hint="Multi-select enabled (e.g. VENDOR + MANUFACTURER)">
              <div className="flex flex-wrap gap-2">
                {PARTY_ROLES.map((r) => {
                  const active = roles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => toggleRole(r)}
                      className={`h-9 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                        active
                          ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      {r}
                    </button>
                  );
                })}
              </div>
            </ErpField>

            {canSupplyMaterial && (
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                      Raw Materials Supplied (Multi-Select)
                    </div>
                    <p className="text-[11px] text-emerald-800/80">
                      Select one or more raw materials this Vendor / Manufacturer supplies
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-[10.5px] font-semibold text-emerald-700">
                      {suppliedCategories.length} Selected
                    </span>
                    <button
                      type="button"
                      onClick={() => setSuppliedCategories(RAW_MATERIAL_CATEGORIES.map((c) => c.code))}
                      className="px-2 py-0.5 rounded-lg border border-emerald-200 bg-white hover:bg-emerald-50 text-[10.5px] font-semibold text-emerald-700 cursor-pointer"
                    >
                      All RM
                    </button>
                    {suppliedCategories.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSuppliedCategories([])}
                        className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-600 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {RAW_MATERIAL_CATEGORIES.map((c) => {
                    const active = suppliedCategories.includes(c.code);
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => toggleSuppliedCategory(c.code)}
                        className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          active
                            ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 shrink-0" />}
                        <span>{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ErpField label="GSTIN">
                <ErpInput type="text" value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="24AABCU9603R1ZM" className="uppercase font-mono" />
              </ErpField>
              <ErpField label="Company Email">
                <ErpInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="sales@vendor.com" />
              </ErpField>
              <ErpField label="PIN Code">
                <ErpInput type="text" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="301707" className="font-mono" />
              </ErpField>
            </div>
          </ErpFormSection>

          <ErpFormSection
            step={2}
            tinted
            title="Factory / Office Address & Primary Contact"
            subtitle="Used directly on GST Purchase Orders & Delivery Challans"
          >
            <ErpField label="Full Street / Industrial Address">
              <ErpInput type="text" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Plot / Khasra No., RIICO / GIDC Area" />
            </ErpField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ErpField label="City">
                <ErpInput type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bhiwadi / Ahmedabad" />
              </ErpField>
              <ErpField label="State">
                <ErpInput type="text" value={stateName} onChange={(e) => setStateName(e.target.value)} placeholder="Rajasthan / Gujarat" />
              </ErpField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <ErpField label="Contact Person">
                <ErpInput type="text" value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Primary Contact" />
              </ErpField>
              <ErpField label="Contact Phone">
                <ErpInput type="text" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="+91-98XXXXXXXX" />
              </ErpField>
              <ErpField label="Contact Email">
                <ErpInput type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="Optional" />
              </ErpField>
            </div>
          </ErpFormSection>
        </ErpFormModal>
      )}
    </div>
  );
}
