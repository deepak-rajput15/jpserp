import React, { useEffect, useState } from 'react';
import {
  DEPARTMENT_LABELS,
  TIER_LABELS,
  hasPermission,
  type DepartmentCode,
  type RoleTier,
} from '@jps/shared';
import { UserPlus, Shield, Eye, EyeOff, X } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';

interface StaffRow {
  id: string;
  empCode: string;
  name: string;
  phone: string;
  email: string | null;
  tier: RoleTier;
  departmentCode: DepartmentCode;
  departmentName: string;
  canViewRates: boolean;
  isActive: boolean;
}

export function StaffRbacView({ user }: { user: SessionUser }) {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  // Create form
  const [empCode, setEmpCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [tier, setTier] = useState<RoleTier>('TIER_3');
  const [departmentCode, setDepartmentCode] = useState<DepartmentCode>('STORE');
  const [canViewRates, setCanViewRates] = useState(false);

  const canManageStaff = hasPermission(user, 'STAFF_MANAGE');

  async function loadStaff() {
    setError('');
    try {
      const res = await apiFetch<{ staff: StaffRow[] }>('/api/v1/staff');
      setStaff(res.staff);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load staff');
    }
  }

  useEffect(() => {
    loadStaff();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/v1/staff', {
        method: 'POST',
        body: JSON.stringify({
          empCode,
          name,
          phone,
          password,
          tier,
          departmentCode,
          canViewRates,
        }),
      });
      setShowCreate(false);
      setEmpCode('');
      setName('');
      setPhone('');
      setPassword('');
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to onboard staff');
    }
  }

  async function toggleStatus(row: StaffRow) {
    try {
      await apiFetch(`/api/v1/staff/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  }

  async function toggleRates(row: StaffRow) {
    try {
      await apiFetch(`/api/v1/staff/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ canViewRates: !row.canViewRates }),
      });
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  }

  const tierBadge = (t: RoleTier) => {
    if (t === 'TIER_1') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    if (t === 'TIER_2') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    return 'bg-amber-50 text-amber-700 border-amber-200';
  };

  return (
    <div className="space-y-4">
      {/* 3-Tier Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(['TIER_1', 'TIER_2', 'TIER_3'] as RoleTier[]).map((t) => (
          <div key={t} className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between">
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${tierBadge(t)}`}>{t}</span>
              <span className="text-sm font-bold tabular-nums">{staff.filter((s) => s.tier === t).length} Users</span>
            </div>
            <div className="text-xs font-semibold text-slate-800 pt-1">{TIER_LABELS[t]}</div>
            <div className="text-xs text-slate-500">
              {t === 'TIER_1' && 'Full Master + Staff Onboarding + Rates + Audit'}
              {t === 'TIER_2' && 'Dept Masters + Parties + Dept Team View'}
              {t === 'TIER_3' && 'View & Scan Only • Rates Hidden • No Deletes'}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold">Staff Directory &amp; Tier Permissions</h3>
          </div>
          {canManageStaff && (
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              <UserPlus className="w-4 h-4" />
              Onboard Staff
            </button>
          )}
        </div>

        {error && <div className="m-4 p-3 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <th className="py-2.5 px-3 font-semibold">Emp Code</th>
                <th className="py-2.5 px-3 font-semibold">Name &amp; Phone</th>
                <th className="py-2.5 px-3 font-semibold">Tier</th>
                <th className="py-2.5 px-3 font-semibold">Department</th>
                <th className="py-2.5 px-3 font-semibold">Rates Access</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                {canManageStaff && <th className="py-2.5 px-3 font-semibold text-right">Admin Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staff.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-xs font-semibold text-indigo-700">{s.empCode}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-slate-900">{s.name}</div>
                    <div className="text-xs text-slate-500 font-mono">{s.phone}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${tierBadge(s.tier)}`}>
                      {s.tier}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-700">{s.departmentName}</td>
                  <td className="py-2.5 px-3">
                    {s.tier === 'TIER_1' || (s.tier === 'TIER_2' && (s.canViewRates || s.departmentCode === 'ACCOUNTS_ADMIN')) ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><Eye className="w-3.5 h-3.5" /> Visible</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-slate-400"><EyeOff className="w-3.5 h-3.5" /> Masked</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs ${s.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                      {s.isActive ? 'Active' : 'Suspended'}
                    </span>
                  </td>
                  {canManageStaff && (
                    <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                      {s.tier === 'TIER_2' && (
                        <button onClick={() => toggleRates(s)} className="px-2 py-1 rounded border text-xs hover:bg-slate-100">
                          {s.canViewRates ? 'Hide Rates' : 'Allow Rates'}
                        </button>
                      )}
                      {s.empCode !== user.empCode && (
                        <button onClick={() => toggleStatus(s)} className="px-2 py-1 rounded border text-xs hover:bg-slate-100">
                          {s.isActive ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Staff Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-base font-bold">Onboard Staff Member (3-Tier RBAC)</h3>
              <button onClick={() => setShowCreate(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Employee Code *</span>
                  <input type="text" required value={empCode} onChange={(e) => setEmpCode(e.target.value)} placeholder="e.g. SUP002" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Phone *</span>
                  <input type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Full Name *</span>
                <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Initial Password *</span>
                <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">RBAC Tier *</span>
                  <select value={tier} onChange={(e) => setTier(e.target.value as RoleTier)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                    <option value="TIER_1">Tier 1 — Owner / Super Admin</option>
                    <option value="TIER_2">Tier 2 — Dept Manager</option>
                    <option value="TIER_3">Tier 3 — Floor Operator</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Department *</span>
                  <select value={departmentCode} onChange={(e) => setDepartmentCode(e.target.value as DepartmentCode)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                    {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              {tier === 'TIER_2' && (
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 border">
                  <input type="checkbox" checked={canViewRates} onChange={(e) => setCanViewRates(e.target.checked)} />
                  <span>Allow viewing Purchase Rates &amp; Vendor Prices</span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-lg border font-semibold">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold">Create Staff Account</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
