import React, { useEffect, useState } from 'react';
import { hasPermission } from '@jps/shared';
import { Building2, Lock } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import {
  ERP_CONTROL_CLS,
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
} from './erp/ErpFormKit';

export interface CompanyProfile {
  id: string;
  code: string;
  legalName: string;
  tradeName: string | null;
  addressLine: string;
  city: string | null;
  state: string | null;
  pincode: string | null;
  gstin: string | null;
  pan: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  shipToName: string | null;
  shipToAddress: string | null;
  defaultPaymentTerms: string | null;
  defaultFreightTerms: string | null;
  defaultPoTerms: string | null;
}

export function formatBuyerAddress(c?: Partial<CompanyProfile> | null): string {
  if (!c) return '';
  const base = [c.addressLine, c.city, c.state]
    .filter((x): x is string => Boolean(x && x.trim().length > 0))
    .join(', ');
  if (c.pincode && c.pincode.trim()) {
    return base ? `${base} - ${c.pincode.trim()}` : `PIN ${c.pincode.trim()}`;
  }
  return base;
}

export function CompanySettingsView({ user }: { user: SessionUser }) {
  const canEdit = hasPermission(user, 'COMPANY_SETTINGS_EDIT');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [gstin, setGstin] = useState('');
  const [pan, setPan] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [shipToName, setShipToName] = useState('');
  const [shipToAddress, setShipToAddress] = useState('');
  const [defaultPaymentTerms, setDefaultPaymentTerms] = useState('');
  const [defaultFreightTerms, setDefaultFreightTerms] = useState('');
  const [defaultPoTerms, setDefaultPoTerms] = useState('');

  async function loadProfile() {
    setLoading(true);
    try {
      const res = await apiFetch<{ companyProfile: CompanyProfile }>('/api/v1/company-profile');
      const p = res.companyProfile;
      setLegalName(p.legalName || '');
      setTradeName(p.tradeName || '');
      setAddressLine(p.addressLine || '');
      setCity(p.city || '');
      setStateName(p.state || '');
      setPincode(p.pincode || '');
      setGstin(p.gstin || '');
      setPan(p.pan || '');
      setPhone(p.phone || '');
      setEmail(p.email || '');
      setWebsite(p.website || '');
      setShipToName(p.shipToName || '');
      setShipToAddress(p.shipToAddress || '');
      setDefaultPaymentTerms(p.defaultPaymentTerms || '');
      setDefaultFreightTerms(p.defaultFreightTerms || '');
      setDefaultPoTerms(p.defaultPoTerms || '');
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load company profile' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setBanner(null);
    setSaving(true);
    try {
      await apiFetch('/api/v1/company-profile', {
        method: 'PUT',
        body: JSON.stringify({
          legalName,
          tradeName,
          addressLine,
          city,
          state: stateName,
          pincode,
          gstin,
          pan,
          phone,
          email,
          website,
          shipToName,
          shipToAddress,
          defaultPaymentTerms,
          defaultFreightTerms,
          defaultPoTerms,
        }),
      });
      setBanner({
        type: 'ok',
        text: `Company Profile saved! All Purchase Orders will now print "${legalName}" as Buyer (Bill To / Ship To).`,
      });
    } catch (e) {
      setBanner({ type: 'err', text: e instanceof Error ? e.message : 'Failed to update company profile' });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-400">
        Loading Company Buyer Profile...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ErpBanner banner={banner} />

      {!canEdit && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
          <Lock className="w-4 h-4 shrink-0" />
          Only Owner / Super Admin can modify Company Legal Details, GSTIN, or PO Terms.
        </div>
      )}

      <ErpFormShell
        title="Your Company Profile (PO Buyer / Bill-To Header)"
        subtitle="Yahan aapki apni company ki details set hoti hain jo har Purchase Order PDF ke Bill-To aur Ship-To section mein aayengi"
        badge={gstin ? `GSTIN: ${gstin}` : 'Buyer Setup'}
        rightAction={
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-lg">
            <Building2 className="w-3.5 h-3.5" /> Official PO Letterhead
          </span>
        }
        onSubmit={handleSave}
      >
        <ErpFormSection
          step={1}
          title="Buyer Company Identity & Tax Registration (Bill To)"
          subtitle="Vendor ko bheje jane wale PO par yeh details aapki company (Buyer) dikhati hain"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <ErpField label="Company Legal Name" required className="sm:col-span-2 lg:col-span-2">
              <ErpInput
                type="text"
                required
                disabled={!canEdit}
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="e.g. JPS Packaging Pvt. Ltd."
              />
            </ErpField>
            <ErpField label="Division / Trade Name">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={tradeName}
                onChange={(e) => setTradeName(e.target.value)}
                placeholder="e.g. Woven Sack Division"
              />
            </ErpField>
            <ErpField label="Company GSTIN">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="08AABCJ1234A1Z5"
                className="uppercase font-mono"
              />
            </ErpField>
            <ErpField label="Company PAN">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={pan}
                onChange={(e) => setPan(e.target.value)}
                placeholder="AABCJ1234A"
                className="uppercase font-mono"
              />
            </ErpField>
            <ErpField label="Official Phone">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91-98XXXXXXXX"
              />
            </ErpField>
            <ErpField label="Official Email" className="sm:col-span-2 lg:col-span-2">
              <ErpInput
                type="email"
                disabled={!canEdit}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="purchase@yourcompany.com"
              />
            </ErpField>
            <ErpField label="Website (Optional)">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="www.jpspackaging.com"
              />
            </ErpField>
            <ErpField label="Registered / Factory Street Address" required className="sm:col-span-2 lg:col-span-3">
              <ErpInput
                type="text"
                required
                disabled={!canEdit}
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
                placeholder="Plot / Khasra No., Industrial Area"
              />
            </ErpField>
            <ErpField label="City">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Bhiwadi / Delhi"
              />
            </ErpField>
            <ErpField label="State">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="Rajasthan"
              />
            </ErpField>
            <ErpField label="PIN Code">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={pincode}
                onChange={(e) => setPincode(e.target.value)}
                placeholder="301707"
                className="font-mono"
              />
            </ErpField>
          </div>
        </ErpFormSection>

        <ErpFormSection
          step={2}
          title="Delivery / Factory Receiving Address (Ship To)"
          subtitle="Jahan supplier ko material deliver karna hai (agar registered address se alag ho)"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <ErpField label="Ship-To Unit / Consignee Name">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={shipToName}
                onChange={(e) => setShipToName(e.target.value)}
                placeholder="e.g. JPS Unit-1 Store Gate"
              />
            </ErpField>
            <ErpField label="Ship-To Full Address & PIN" className="sm:col-span-2">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={shipToAddress}
                onChange={(e) => setShipToAddress(e.target.value)}
                placeholder="Delivery Gate, Industrial Area, City, State - PIN"
              />
            </ErpField>
          </div>
        </ErpFormSection>

        <ErpFormSection
          step={3}
          title="Default Purchase Order Terms & Conditions"
          subtitle="Naye PO raise karte waqt yeh commercial aur legal terms automatically pre-fill ho jayengi"
          tinted
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <ErpField label="Default Payment Terms">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={defaultPaymentTerms}
                onChange={(e) => setDefaultPaymentTerms(e.target.value)}
                placeholder="e.g. 30 Days from GRN & Invoice Date"
              />
            </ErpField>
            <ErpField label="Default Freight / Transport Terms">
              <ErpInput
                type="text"
                disabled={!canEdit}
                value={defaultFreightTerms}
                onChange={(e) => setDefaultFreightTerms(e.target.value)}
                placeholder="e.g. FOR Factory Gate"
              />
            </ErpField>
            <ErpField label="Standard PO Terms & Conditions" className="sm:col-span-2">
              <textarea
                rows={4}
                disabled={!canEdit}
                value={defaultPoTerms}
                onChange={(e) => setDefaultPoTerms(e.target.value)}
                className={`${ERP_CONTROL_CLS} !h-auto py-2.5 leading-relaxed`}
                placeholder="1. Mention PO Number on Tax Invoice & E-Way Bill..."
              />
            </ErpField>
          </div>
        </ErpFormSection>

        {canEdit && (
          <ErpFormFooter
            onReset={loadProfile}
            submitLabel="Save Company Profile & PO Header"
            submitting={saving}
            leftNote="Updates Buyer Bill-To & Ship-To across PO Previews"
          />
        )}
      </ErpFormShell>
    </div>
  );
}
