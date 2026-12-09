import React, { useState } from 'react';
import {
  KEY_CATEGORIES,
  DEFINE_OPTIONS,
  DEPARTMENT_LABELS,
  hasPermission,
  buildDefineSku,
  parseUnlamFabricSpec,
  type CategoryDefinition,
  type DefineSkuInput,
  type DepartmentCode,
  type RoleTier,
} from '@jps/shared';
import {
  PackagePlus,
  Building2,
  UserPlus,
  Sparkles,
  Layers,
  Shield,
  ArrowRight,
} from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
  ErpSelect,
} from './erp/ErpFormKit';

type OnboardingFlow = 'rm' | 'fg' | 'party' | 'staff';

const FIELD_UNITS: Record<string, string> = {
  sizeMm: 'mm',
  micron: 'μm',
  gsm: 'GSM',
  gmsPerMtr: 'g/m',
  solids: '%',
  drumWtKg: 'Kg',
  presentPrice: '₹/Kg',
  bagWtKg: 'Kg',
  widthMm: 'mm',
  weightGms: 'g',
  sizeInch: 'inch',
  gauge: 'GSM',
  widthInch: 'inch',
  coatingGsm: 'GSM',
  paperSizeInch: 'inch',
  paperGauge: 'GSM',
  bagWeightGms: 'g',
};

export function OnboardingHubView({
  user,
  onNavigateTab,
}: {
  user: SessionUser;
  onNavigateTab: (tab: 'masters' | 'parties' | 'staff', categoryCode?: string) => void;
}) {
  const canManageStaff = hasPermission(user, 'STAFF_MANAGE');
  const canCreateMaster = hasPermission(user, 'MASTER_CREATE');
  const canCreateParty = hasPermission(user, 'PARTY_CREATE');

  const [flow, setFlow] = useState<OnboardingFlow>('rm');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [recentCreated, setRecentCreated] = useState<Array<{ title: string; sub: string }>>([]);

  // ---- RM & WIP/FG Product Form State ----
  const rmCats = KEY_CATEGORIES.filter((c) => c.group === 'RM');
  const wipFgCats = KEY_CATEGORIES.filter((c) => c.group === 'WIP' || c.group === 'FG');
  const [selectedCatCode, setSelectedCatCode] = useState<string>('PLASTIC_FILM');
  const [displayName, setDisplayName] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [grossKg, setGrossKg] = useState('');
  const [coreKg, setCoreKg] = useState('');
  const [mtr, setMtr] = useState('');
  const [nosRolls, setNosRolls] = useState('');
  const [useDefine, setUseDefine] = useState(false);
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

  // ---- Party Form State ----
  const [partyName, setPartyName] = useState('');
  const [partyCode, setPartyCode] = useState('');
  const [partyRoles, setPartyRoles] = useState<string[]>(['VENDOR']);
  const [gstin, setGstin] = useState('');
  const [partyEmail, setPartyEmail] = useState('');
  const [partyAddress, setPartyAddress] = useState('');
  const [city, setCity] = useState('');
  const [partyState, setPartyState] = useState('');
  const [partyPincode, setPartyPincode] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [addLinerNow, setAddLinerNow] = useState(false);
  const [linerSize, setLinerSize] = useState('');
  const [linerWt, setLinerWt] = useState('');

  // ---- Staff Form State ----
  const [empCode, setEmpCode] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffTier, setStaffTier] = useState<RoleTier>('TIER_3');
  const [staffDept, setStaffDept] = useState<DepartmentCode>('STORE');
  const [staffViewRates, setStaffViewRates] = useState(false);

  const activeCatList = flow === 'rm' ? rmCats : wipFgCats;
  const activeCat: CategoryDefinition =
    KEY_CATEGORIES.find((c) => c.code === selectedCatCode) ?? activeCatList[0];

  function resetProductForm() {
    setDisplayName('');
    setSkuCode('');
    setAttrs({});
    setGrossKg('');
    setCoreKg('');
    setMtr('');
    setNosRolls('');
  }

  function switchFlow(next: OnboardingFlow) {
    setFlow(next);
    setBanner(null);
    resetProductForm();
    if (next === 'rm') {
      setSelectedCatCode('PLASTIC_FILM');
      setUseDefine(false);
    } else if (next === 'fg') {
      setSelectedCatCode('UNLAM_FABRIC');
    }
  }

  function handleUnlamAutoParse(val: string) {
    setDisplayName(val);
    if (activeCat.code === 'UNLAM_FABRIC' || activeCat.code === 'UNLAM_FABRIC_PURCHASE') {
      const parsed = parseUnlamFabricSpec(val);
      if (parsed) {
        setAttrs({
          widthInch: String(parsed.widthInch),
          polymer: parsed.polymer,
          denierWeight: String(parsed.denierWeight),
          styleColor: parsed.styleColor,
          form: parsed.form,
        });
      }
    }
  }

  const liveSkuPreview = (() => {
    if (flow === 'fg' && useDefine) return buildDefineSku(defineInput);
    if (skuCode.trim()) return skuCode.trim().toUpperCase();
    if (displayName.trim()) {
      const slug = displayName
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 22);
      return `${activeCat.code.slice(0, 4)}-${slug}`;
    }
    return `${activeCat.code.slice(0, 4)}-AUTO`;
  })();

  const gNum = Number(grossKg) || 0;
  const cNum = Number(coreKg) || 0;
  const netPreview = Math.max(0, Number((gNum - cNum).toFixed(3)));

  async function submitProduct(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const parsedAttrs: Record<string, string | number> = {};
      for (const f of activeCat.fields) {
        const val = attrs[f.key];
        if (val !== undefined && val !== '') {
          parsedAttrs[f.key] = f.type === 'number' ? Number(val) : val;
        }
      }
      const finalSku =
        flow === 'fg' && useDefine ? buildDefineSku(defineInput) : skuCode.trim() || undefined;

      const res = await apiFetch<{ item: { skuCode: string; displayName: string } }>('/api/v1/items', {
        method: 'POST',
        body: JSON.stringify({
          categoryCode: activeCat.code,
          skuCode: finalSku,
          displayName,
          baseUom: activeCat.baseUom,
          secondaryUom: activeCat.secondaryUom,
          attributes: parsedAttrs,
          openingStock:
            gNum > 0 || Number(mtr) > 0 || Number(nosRolls) > 0
              ? {
                  grossKg: gNum,
                  coreKg: cNum,
                  netKg: netPreview,
                  mtr: Number(mtr) || 0,
                  nosRolls: Number(nosRolls) || 0,
                }
              : undefined,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Saved "${res.item.displayName}" (${res.item.skuCode}) in ${activeCat.name}`,
      });
      setRecentCreated((prev) => [
        { title: res.item.displayName, sub: `${activeCat.name} • ${res.item.skuCode}` },
        ...prev.slice(0, 4),
      ]);
      resetProductForm();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to onboard item' });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitParty(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ party: { id: string; name: string; partyCode: string } }>('/api/v1/parties', {
        method: 'POST',
        body: JSON.stringify({
          name: partyName,
          partyCode: partyCode.trim() || undefined,
          roles: partyRoles,
          gstin,
          email: partyEmail,
          address: partyAddress,
          city,
          state: partyState,
          pincode: partyPincode,
          contacts:
            contactName && contactPhone
              ? [{ name: contactName, phone: contactPhone, email: contactEmail || partyEmail || '', isPrimary: true }]
              : [],
        }),
      });
      if (addLinerNow && linerSize && linerWt) {
        await apiFetch(`/api/v1/parties/${res.party.id}/liners`, {
          method: 'POST',
          body: JSON.stringify({
            sizeLabel: linerSize,
            material: 'LD',
            weightGms: Number(linerWt),
            orderBufferKg: 0,
          }),
        });
      }
      setBanner({
        type: 'ok',
        text: `Party "${res.party.name}" (${res.party.partyCode}) onboarded!`,
      });
      setRecentCreated((prev) => [
        { title: res.party.name, sub: `${partyRoles.join(', ')} • ${res.party.partyCode}` },
        ...prev.slice(0, 4),
      ]);
      setPartyName('');
      setPartyCode('');
      setGstin('');
      setPartyEmail('');
      setPartyAddress('');
      setCity('');
      setPartyState('');
      setPartyPincode('');
      setContactName('');
      setContactPhone('');
      setContactEmail('');
      setLinerSize('');
      setLinerWt('');
      setAddLinerNow(false);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to onboard party' });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitStaff(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ staff: { empCode: string; name: string; tier: string } }>('/api/v1/staff', {
        method: 'POST',
        body: JSON.stringify({
          empCode,
          name: staffName,
          phone: staffPhone,
          password: staffPassword,
          tier: staffTier,
          departmentCode: staffDept,
          canViewRates: staffViewRates,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Staff "${res.staff.name}" (${res.staff.empCode} • ${res.staff.tier}) onboarded!`,
      });
      setRecentCreated((prev) => [
        { title: res.staff.name, sub: `${res.staff.empCode} • ${res.staff.tier}` },
        ...prev.slice(0, 4),
      ]);
      setEmpCode('');
      setStaffName('');
      setStaffPhone('');
      setStaffPassword('');
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to onboard staff' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* 4 Clear Step Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            id: 'rm' as const,
            step: '01',
            title: 'Raw Material',
            desc: 'Film, Ink, Solvent, Granules, Liner, Paper',
            icon: PackagePlus,
            activeRing: 'border-indigo-600 bg-indigo-50/60 ring-4 ring-indigo-500/10',
            badgeCls: 'bg-indigo-600 text-white',
            enabled: canCreateMaster,
          },
          {
            id: 'fg' as const,
            step: '02',
            title: 'WIP & Finished Goods',
            desc: 'Unlam/Lam Fabric, Bags, DEFINE SKU',
            icon: Layers,
            activeRing: 'border-emerald-600 bg-emerald-50/60 ring-4 ring-emerald-500/10',
            badgeCls: 'bg-emerald-600 text-white',
            enabled: canCreateMaster,
          },
          {
            id: 'party' as const,
            step: '03',
            title: 'Vendors & Parties',
            desc: 'Suppliers, Customers, Party KP + Liners',
            icon: Building2,
            activeRing: 'border-sky-600 bg-sky-50/60 ring-4 ring-sky-500/10',
            badgeCls: 'bg-sky-600 text-white',
            enabled: canCreateParty,
          },
          {
            id: 'staff' as const,
            step: '04',
            title: 'Staff (3-Tier RBAC)',
            desc: 'Owner, Dept Managers & Operators',
            icon: UserPlus,
            activeRing: 'border-amber-600 bg-amber-50/60 ring-4 ring-amber-500/10',
            badgeCls: 'bg-amber-600 text-white',
            enabled: canManageStaff,
          },
        ].map((card) => {
          const Icon = card.icon;
          const active = flow === card.id;
          return (
            <button
              key={card.id}
              onClick={() => switchFlow(card.id)}
              className={`text-left rounded-2xl border p-4 transition-all ${
                active
                  ? card.activeRing
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                    active ? card.badgeCls : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  STEP {card.step}
                </span>
                <Icon className={`w-4 h-4 ${active ? 'text-slate-800' : 'text-slate-400'}`} />
              </div>
              <div className="text-sm font-bold text-slate-900 mt-2.5">{card.title}</div>
              <div className="text-xs text-slate-500 mt-0.5 leading-snug">{card.desc}</div>
              {!card.enabled && (
                <div className="mt-2 inline-block px-2 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-500">
                  Restricted ({user.tier})
                </div>
              )}
            </button>
          );
        })}
      </div>

      <ErpBanner
        banner={banner}
        action={
          banner?.type === 'ok' ? (
            <button
              onClick={() =>
                onNavigateTab(
                  flow === 'party' ? 'parties' : flow === 'staff' ? 'staff' : 'masters',
                  flow === 'rm' || flow === 'fg' ? activeCat.code : undefined
                )
              }
              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white border border-emerald-300 text-xs font-semibold shrink-0 hover:bg-emerald-100/50"
            >
              Open in List <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : undefined
        }
      />

      {/* FLOW 1 & 2: RAW MATERIAL OR WIP/FG */}
      {(flow === 'rm' || flow === 'fg') &&
        (!canCreateMaster ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">
            Aapka role ({user.tier}) sirf Master Catalog dekh sakta hai. Naya item onboard karne ke liye Tier 1 ya Tier 2 account chahiye.
          </div>
        ) : (
          <ErpFormShell
            title={`Onboard ${activeCat.name}`}
            subtitle={flow === 'rm' ? 'Raw Material Store Master (KEY 1–8)' : 'WIP / Finished Goods Master (KEY 9–21)'}
            badge={`KEY #${activeCat.keyNumber} • ${activeCat.baseUom}`}
            rightAction={
              <button
                type="button"
                onClick={() => onNavigateTab('masters', activeCat.code)}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Browse {activeCat.name} →
              </button>
            }
            onSubmit={submitProduct}
          >
            <ErpFormSection
              step={1}
              title={`Choose ${flow === 'rm' ? 'Raw Material Category' : 'WIP / Finished Product Category'}`}
            >
              <div className="flex flex-wrap gap-2">
                {activeCatList.map((cat) => {
                  const active = cat.code === activeCat.code;
                  return (
                    <button
                      key={cat.code}
                      type="button"
                      onClick={() => {
                        setSelectedCatCode(cat.code);
                        setAttrs({});
                      }}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-all ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      #{cat.keyNumber} {cat.name}
                    </button>
                  );
                })}
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} title="Product Specification & Auto SKU">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <ErpField label="Specification / Display Name" required>
                  <ErpInput
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => handleUnlamAutoParse(e.target.value)}
                    placeholder={
                      activeCat.code === 'UNLAM_FABRIC'
                        ? 'e.g. 20 PP 3.6 WHITE TUBE (auto-parses specs)'
                        : `e.g. ${activeCat.name} specification`
                    }
                  />
                </ErpField>

                <ErpField label="Custom SKU Code" hint="Auto-generated if blank">
                  <ErpInput
                    type="text"
                    disabled={flow === 'fg' && useDefine}
                    value={flow === 'fg' && useDefine ? buildDefineSku(defineInput) : skuCode}
                    onChange={(e) => setSkuCode(e.target.value)}
                    placeholder={`Auto: ${liveSkuPreview}`}
                    className="font-mono uppercase"
                  />
                </ErpField>
              </div>

              {flow === 'fg' && (
                <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                  <label className="flex items-center justify-between gap-2 text-xs font-bold text-indigo-950 cursor-pointer">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={useDefine}
                        onChange={(e) => setUseDefine(e.target.checked)}
                        className="rounded accent-indigo-600"
                      />
                      <Sparkles className="w-4 h-4 text-indigo-600" />
                      Use DEFINE Sheet Smart SKU Builder
                    </span>
                    <span className="font-mono px-2.5 py-0.5 rounded-lg bg-white border border-indigo-200 text-indigo-700">
                      {buildDefineSku(defineInput)}
                    </span>
                  </label>
                  {useDefine && (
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

            <ErpFormSection step={3} title={`${activeCat.name} Specifications`}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {activeCat.fields
                  .filter((f) => !f.isRateField || user.effectiveCanViewRates)
                  .map((field) => {
                    const unit = FIELD_UNITS[field.key];
                    const isPillSelect = field.type === 'select' && (field.options?.length ?? 0) <= 6;

                    if (isPillSelect) {
                      return (
                        <ErpField
                          key={field.key}
                          label={field.label}
                          required={field.required}
                          className="sm:col-span-2 lg:col-span-4"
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
                                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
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
                            {field.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                          </ErpSelect>
                        ) : (
                          <ErpInput
                            type={field.type}
                            step="any"
                            required={field.required}
                            unit={unit}
                            value={attrs[field.key] || ''}
                            onChange={(e) => setAttrs({ ...attrs, [field.key]: e.target.value })}
                            placeholder={field.placeholder || `Enter ${field.label}`}
                          />
                        )}
                      </ErpField>
                    );
                  })}
              </div>
            </ErpFormSection>

            <ErpFormSection
              step={4}
              title="Opening Stock"
              subtitle="Optional initial balance (automatically initializes a Module 2 rack StockUnit)"
              tinted
              rightSlot={
                <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-mono font-bold">
                  Net: {netPreview} kg
                </span>
              }
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <ErpField label="Gross Weight">
                  <ErpInput type="number" step="0.001" placeholder="0.00" unit="Kg" value={grossKg} onChange={(e) => setGrossKg(e.target.value)} />
                </ErpField>
                <ErpField label="Core / Tare">
                  <ErpInput type="number" step="0.001" placeholder="0.00" unit="Kg" value={coreKg} onChange={(e) => setCoreKg(e.target.value)} />
                </ErpField>
                <ErpField label="Length">
                  <ErpInput type="number" step="0.01" placeholder="0" unit="Mtr" value={mtr} onChange={(e) => setMtr(e.target.value)} />
                </ErpField>
                <ErpField label="Rolls / Drums">
                  <ErpInput type="number" placeholder="0" unit="Nos" value={nosRolls} onChange={(e) => setNosRolls(e.target.value)} />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormFooter
              onReset={resetProductForm}
              submitLabel={`Save & Onboard ${activeCat.name}`}
              submitting={submitting}
            />
          </ErpFormShell>
        ))}

      {/* FLOW 3: VENDORS & PARTIES */}
      {flow === 'party' &&
        (!canCreateParty ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">
            Party onboarding ke liye Tier 1 ya Tier 2 permission chahiye.
          </div>
        ) : (
          <ErpFormShell
            title="Onboard Vendor / Customer / Jobworker"
            subtitle="Ek party ek saath Supplier, Buyer, aur Jobworker ho sakti hai"
            rightAction={
              <button type="button" onClick={() => onNavigateTab('parties')} className="text-xs font-semibold text-indigo-600 hover:underline">
                Browse Parties →
              </button>
            }
            onSubmit={submitParty}
          >
            <ErpFormSection step={1} title="Business Identity, Address & Contact Details" subtitle="Complete GST, Email, PIN & Contact info auto-fetches on Purchase Orders">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <ErpField label="Legal / Trade Name" required className="sm:col-span-2 lg:col-span-2">
                  <ErpInput
                    type="text"
                    required
                    value={partyName}
                    onChange={(e) => setPartyName(e.target.value)}
                    placeholder="e.g. RELIANCE POLYMERS / ADANI WILMAR"
                  />
                </ErpField>
                <ErpField label="Party Code (Optional)" hint="Unique code for same-name vendors">
                  <ErpInput
                    type="text"
                    value={partyCode}
                    onChange={(e) => setPartyCode(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className="uppercase font-mono"
                  />
                </ErpField>
                <ErpField label="Party Roles" required className="sm:col-span-2 lg:col-span-3">
                  <div className="flex flex-wrap gap-2">
                    {['VENDOR', 'CUSTOMER', 'JOBWORKER', 'TRANSPORTER'].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          setPartyRoles((prev) =>
                            prev.includes(r) ? (prev.length > 1 ? prev.filter((x) => x !== r) : prev) : [...prev, r]
                          )
                        }
                        className={`h-9 px-3.5 rounded-lg text-xs font-semibold border transition-all ${
                          partyRoles.includes(r)
                            ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </ErpField>
                <ErpField label="GSTIN">
                  <ErpInput type="text" value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="24AABCU9603R1ZM" className="uppercase font-mono" />
                </ErpField>
                <ErpField label="Company Email">
                  <ErpInput type="email" value={partyEmail} onChange={(e) => setPartyEmail(e.target.value)} placeholder="sales@vendor.com" />
                </ErpField>
                <ErpField label="PIN Code">
                  <ErpInput type="text" value={partyPincode} onChange={(e) => setPartyPincode(e.target.value)} placeholder="e.g. 301707" className="font-mono" />
                </ErpField>
                <ErpField label="Full Street / Industrial Address" className="sm:col-span-2 lg:col-span-3">
                  <ErpInput type="text" value={partyAddress} onChange={(e) => setPartyAddress(e.target.value)} placeholder="Plot / Khasra No., RIICO / GIDC Industrial Area" />
                </ErpField>
                <ErpField label="City">
                  <ErpInput type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bhiwadi / Ahmedabad / Delhi" />
                </ErpField>
                <ErpField label="State">
                  <ErpInput type="text" value={partyState} onChange={(e) => setPartyState(e.target.value)} placeholder="Rajasthan / Gujarat / Haryana" />
                </ErpField>
                <ErpField label="Contact Person">
                  <ErpInput type="text" value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="Primary Contact Name" />
                </ErpField>
                <ErpField label="Phone / WhatsApp">
                  <ErpInput type="text" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="+91-98XXXXXXXX" />
                </ErpField>
                <ErpField label="Contact Email (Optional)" className="sm:col-span-2 lg:col-span-2">
                  <ErpInput type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="contact.person@vendor.com (defaults to Company Email)" />
                </ErpField>
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} title="Customer Liner Specification (Optional)" tinted>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input type="checkbox" checked={addLinerNow} onChange={(e) => setAddLinerNow(e.target.checked)} className="accent-indigo-600" />
                Add initial Liner Spec from LINER sheet
              </label>
              {addLinerNow && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <ErpField label="Liner Size" required>
                    <ErpInput type="text" required value={linerSize} onChange={(e) => setLinerSize(e.target.value)} placeholder='e.g. 24" X (39" + 2.5")' />
                  </ErpField>
                  <ErpField label="Weight" required>
                    <ErpInput type="number" step="0.1" required unit="Gms" value={linerWt} onChange={(e) => setLinerWt(e.target.value)} placeholder="70" />
                  </ErpField>
                </div>
              )}
            </ErpFormSection>

            <ErpFormFooter submitLabel="Onboard Party" submitColor="sky" submitting={submitting} />
          </ErpFormShell>
        ))}

      {/* FLOW 4: STAFF 3-TIER RBAC */}
      {flow === 'staff' &&
        (!canManageStaff ? (
          <div className="p-8 text-center text-sm text-amber-800 bg-amber-50 rounded-2xl border border-amber-200">
            Staff onboarding sirf <strong>Tier 1 (Owner / Super Admin)</strong> kar sakta hai.
          </div>
        ) : (
          <ErpFormShell
            title="Onboard Staff with 3-Tier RBAC"
            subtitle="Select security tier first, then assign department & login credentials"
            rightAction={
              <button type="button" onClick={() => onNavigateTab('staff')} className="text-xs font-semibold text-indigo-600 hover:underline">
                Staff Directory →
              </button>
            }
            onSubmit={submitStaff}
          >
            <ErpFormSection step={1} title="Select Security Tier">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  {
                    t: 'TIER_1' as RoleTier,
                    title: 'Tier 1 — Owner',
                    perms: 'All Masters, Staff Control, PO OK/Amend, Rates On',
                    activeCls: 'border-indigo-600 bg-indigo-50/70 ring-4 ring-indigo-500/10',
                  },
                  {
                    t: 'TIER_2' as RoleTier,
                    title: 'Tier 2 — Manager',
                    perms: 'Masters & Parties, PO Send (after Tier 1), Optional Rates',
                    activeCls: 'border-emerald-600 bg-emerald-50/70 ring-4 ring-emerald-500/10',
                  },
                  {
                    t: 'TIER_3' as RoleTier,
                    title: 'Tier 3 — Operator',
                    perms: 'Inward/Outward, PO Raise, Rates Strictly Masked',
                    activeCls: 'border-amber-600 bg-amber-50/70 ring-4 ring-amber-500/10',
                  },
                ].map((opt) => (
                  <button
                    key={opt.t}
                    type="button"
                    onClick={() => setStaffTier(opt.t)}
                    className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                      staffTier === opt.t ? opt.activeCls : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Shield className="w-3.5 h-3.5" /> {opt.title}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{opt.perms}</p>
                  </button>
                ))}
              </div>
            </ErpFormSection>

            <ErpFormSection step={2} title="Employee Details & Department">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <ErpField label="Employee Code" required>
                  <ErpInput type="text" required value={empCode} onChange={(e) => setEmpCode(e.target.value)} placeholder="e.g. SUP005" className="uppercase font-mono" />
                </ErpField>
                <ErpField label="Full Name" required>
                  <ErpInput type="text" required value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="Employee full name" />
                </ErpField>
                <ErpField label="Phone (Login ID)" required>
                  <ErpInput type="text" required value={staffPhone} onChange={(e) => setStaffPhone(e.target.value)} placeholder="98XXXXXXXX" />
                </ErpField>
                <ErpField label="Password" required>
                  <ErpInput type="password" required minLength={6} value={staffPassword} onChange={(e) => setStaffPassword(e.target.value)} placeholder="Min 6 characters" />
                </ErpField>
                <ErpField label="Department" required className="sm:col-span-2">
                  <ErpSelect value={staffDept} onChange={(e) => setStaffDept(e.target.value as DepartmentCode)}>
                    {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </ErpSelect>
                </ErpField>
              </div>
              {staffTier === 'TIER_2' && (
                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={staffViewRates} onChange={(e) => setStaffViewRates(e.target.checked)} className="accent-indigo-600" />
                  Allow viewing Purchase Rates &amp; Vendor Prices
                </label>
              )}
            </ErpFormSection>

            <ErpFormFooter submitLabel="Create Staff Account" submitting={submitting} />
          </ErpFormShell>
        ))}

      {recentCreated.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Added This Session</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {recentCreated.map((rc, i) => (
              <div key={i} className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs">
                <div className="font-semibold text-slate-900 truncate">{rc.title}</div>
                <div className="text-slate-500 font-mono truncate">{rc.sub}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
