import React, { useEffect, useState } from 'react';
import { formatRoleTier, hasPermission } from '@jps/shared';
import { Building2, Plus, Phone, Mail, MapPin, Layers, IndianRupee, Search, X } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { ErpField, ErpInput } from './erp/ErpFormKit';
import { ErpPagination, usePagination } from './erp/ErpTableKit';

interface Party {
  id: string;
  partyCode: string;
  name: string;
  roles: string[];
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
    uom: string;
    item: { id: string; skuCode: string; displayName: string };
  }>;
}

export function PartiesView({ user }: { user: SessionUser }) {
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [parties, setParties] = useState<Party[]>([]);
  const [selected, setSelected] = useState<Party | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');

  // Create party form
  const [name, setName] = useState('');
  const [partyCode, setPartyCode] = useState('');
  const [roles, setRoles] = useState<string[]>(['VENDOR']);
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
      const qs = roleFilter !== 'ALL' ? `?role=${roleFilter}` : '';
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
  }, [roleFilter]);

  async function handleCreateParty(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/v1/parties', {
        method: 'POST',
        body: JSON.stringify({
          name,
          partyCode: partyCode.trim() || undefined,
          roles,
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
      setName('');
      setPartyCode('');
      setGstin('');
      setEmail('');
      setAddress('');
      setCity('');
      setStateName('');
      setPincode('');
      setContactName('');
      setContactPhone('');
      setContactEmail('');
      await loadParties();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create party');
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

  const qLower = searchQuery.trim().toLowerCase();
  const visibleParties = qLower
    ? parties.filter((p) => {
        const hay = [
          p.name,
          p.partyCode,
          p.city,
          p.state,
          p.pincode,
          p.gstin,
          p.email,
          p.address,
          ...p.contacts.map((c) => `${c.name} ${c.phone} ${c.email || ''}`),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(qLower);
      })
    : parties;
  const partiesPagination = usePagination(visibleParties, 12);

  return (
    <div className="h-full min-h-0 flex flex-col gap-4">
      <div className="shrink-0 bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'VENDOR', 'CUSTOMER', 'JOBWORKER', 'TRANSPORTER'].map((r) => (
            <button
              key={r}
              onClick={() => {
                setRoleFilter(r);
                partiesPagination.resetPage();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                roleFilter === r ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                partiesPagination.resetPage();
              }}
              placeholder="Search name, code, city, PIN, GST..."
              className="h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs w-60 focus:outline-none focus:border-indigo-500 focus:bg-white"
            />
          </div>
          {canCreate && (
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Onboard Vendor / Party
            </button>
          )}
        </div>
      </div>

      {error && <div className="shrink-0 p-3 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Party List (Fixed Header + Scrollable Grid + Pinned Pagination) */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 min-h-[240px] flex flex-col overflow-hidden">
          <div className="shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span className="font-bold text-slate-800">Party Directory ({visibleParties.length})</span>
            <span>Click any party to view contacts, liners &amp; rate card</span>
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
                        <span key={r} className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700">
                          {r}
                        </span>
                      ))}
                      {p.linerSpecs.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700">
                          {p.linerSpecs.length} Liner Specs
                        </span>
                      )}
                    </div>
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
              <div className="border-b border-slate-200 pb-3 space-y-1">
                <div className="text-xs font-mono text-indigo-600">{selected.partyCode}</div>
                <h3 className="text-base font-bold text-slate-900">{selected.name}</h3>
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
                  <form onSubmit={handleAddLiner} className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-500">Add Liner Spec</div>
                    <input
                      type="text"
                      required
                      value={linerSize}
                      onChange={(e) => setLinerSize(e.target.value)}
                      placeholder='Size e.g. 24" X (39" + 2.5")'
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        step="0.1"
                        required
                        value={linerWeight}
                        onChange={(e) => setLinerWeight(e.target.value)}
                        placeholder="Weight (Gms)"
                        className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        step="0.1"
                        value={linerBuffer}
                        onChange={(e) => setLinerBuffer(e.target.value)}
                        placeholder="Buffer Kg"
                        className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button type="submit" className="w-full py-1.5 rounded bg-slate-900 text-white text-xs font-semibold">
                      Save Liner Spec
                    </button>
                  </form>
                )}
              </div>

              {/* Vendor Rates (Tier 1 / Accounts only) */}
              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <IndianRupee className="w-3.5 h-3.5" /> Vendor Rate Card
                </div>
                {!user.effectiveCanViewRates ? (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Rate visibility is restricted for {formatRoleTier(user.tier)}.
                  </div>
                ) : selected.vendorRates.length === 0 ? (
                  <div className="text-xs text-slate-400">No item rates mapped yet.</div>
                ) : (
                  selected.vendorRates.map((vr) => (
                    <div key={vr.id} className="text-xs bg-slate-50 rounded p-2 flex justify-between">
                      <span className="truncate">{vr.item.displayName}</span>
                      <span className="font-mono font-semibold">₹{vr.ratePerUnit}/{vr.uom}</span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create Party Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-xl my-8">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Onboard Vendor / Customer / Jobworker</h3>
                <p className="text-xs text-slate-500">Full GST, Email, PIN &amp; Contact info differentiates same-name parties &amp; auto-fetches on POs</p>
              </div>
              <button onClick={() => setShowCreate(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreateParty} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <ErpField label="Party Name" required className="sm:col-span-2">
                  <ErpInput type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. RELIANCE POLYMERS" />
                </ErpField>
                <ErpField label="Party Code" hint="Auto if blank">
                  <ErpInput type="text" value={partyCode} onChange={(e) => setPartyCode(e.target.value)} placeholder="RELIANCE-AHD" className="uppercase font-mono" />
                </ErpField>
              </div>
              <ErpField label="Party Roles" required>
                <div className="flex flex-wrap gap-2">
                  {['VENDOR', 'CUSTOMER', 'JOBWORKER', 'TRANSPORTER'].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => toggleRole(r)}
                      className={`h-9 px-3 rounded-lg border text-xs font-semibold ${
                        roles.includes(r) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </ErpField>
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
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowCreate(false)} className="h-9 px-4 rounded-lg border text-xs font-semibold">Cancel</button>
                <button type="submit" className="h-9 px-5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">Onboard Party</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
