import React, { useEffect, useState } from 'react';
import {
  DEPARTMENT_LABELS,
  ERP_MODULES,
  TIER_LABELS,
  formatRoleTier,
  getDefaultModulesForUser,
  getEffectiveModules,
  hasPermission,
  type DepartmentCode,
  type ErpModuleCode,
  type RoleTier,
} from '@jps/shared';
import { UserPlus, Shield, Eye, EyeOff, SlidersHorizontal } from 'lucide-react';
import { apiFetch, type SessionUser } from '../lib/api';
import { ErpField, ErpFormModal, ErpFormSection, ErpInput, ErpSelect } from './erp/ErpFormKit';
import { ERP_STICKY_THEAD_CLS, ErpExcelButton, ErpTableCard, usePagination } from './erp/ErpTableKit';
import { downloadExcelWorkbook, getExportDateStamp } from '../lib/excelExport';
import { UserAvatar } from './erp/UserAvatar';

interface StaffRow {
  id: string;
  empCode: string;
  name: string;
  phone: string;
  email: string | null;
  designation?: string | null;
  avatarUrl?: string | null;
  tier: RoleTier;
  departmentCode: DepartmentCode;
  departmentName: string;
  canViewRates: boolean;
  allowedModules?: string[];
  effectiveModules?: ErpModuleCode[];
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
  const [createModules, setCreateModules] = useState<ErpModuleCode[]>(() =>
    getDefaultModulesForUser('TIER_3', 'STORE')
  );

  // Edit Permissions / Modules Modal State
  const [editRow, setEditRow] = useState<StaffRow | null>(null);
  const [editTier, setEditTier] = useState<RoleTier>('TIER_3');
  const [editDept, setEditDept] = useState<DepartmentCode>('STORE');
  const [editRates, setEditRates] = useState(false);
  const [editActive, setEditActive] = useState(true);
  const [editModules, setEditModules] = useState<ErpModuleCode[]>([]);

  const canManageStaff = hasPermission(user, 'STAFF_MANAGE');
  const staffPagination = usePagination(staff, 25);

  function toggleModuleInList(list: ErpModuleCode[], mod: ErpModuleCode): ErpModuleCode[] {
    if (list.includes(mod)) {
      return list.length > 1 ? list.filter((x) => x !== mod) : list;
    }
    return [...list, mod];
  }

  function openEditAccess(row: StaffRow) {
    setEditRow(row);
    setEditTier(row.tier);
    setEditDept(row.departmentCode);
    setEditRates(row.canViewRates);
    setEditActive(row.isActive);
    setEditModules(getEffectiveModules(row));
  }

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
          allowedModules: tier === 'TIER_1' ? [] : createModules,
        }),
      });
      setShowCreate(false);
      setEmpCode('');
      setName('');
      setPhone('');
      setPassword('');
      setCreateModules(getDefaultModulesForUser('TIER_3', 'STORE'));
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to onboard staff');
    }
  }

  async function handleSaveEditAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!editRow) return;
    setError('');
    try {
      await apiFetch(`/api/v1/staff/${editRow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          tier: editTier,
          departmentCode: editDept,
          canViewRates: editTier === 'TIER_1' ? true : editRates,
          isActive: editActive,
          allowedModules: editTier === 'TIER_1' ? [] : editModules,
        }),
      });
      setEditRow(null);
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update access');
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
    <div className="h-full min-h-0 flex flex-col gap-4">
      {/* Role Overview Cards */}
      <div className="shrink-0 grid grid-cols-1 md:grid-cols-3 gap-3">
        {(['TIER_1', 'TIER_2', 'TIER_3'] as RoleTier[]).map((t) => (
          <div key={t} className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between">
              <span className={`px-2 py-0.5 rounded-full text-xs font-bold border ${tierBadge(t)}`}>
                {formatRoleTier(t)}
              </span>
              <span className="text-sm font-bold tabular-nums">{staff.filter((s) => s.tier === t).length} Users</span>
            </div>
            <div className="text-xs font-semibold text-slate-800 pt-1">{TIER_LABELS[t]}</div>
            <div className="text-xs text-slate-500">
              {t === 'TIER_1' && 'All Modules + Staff & Permissions + Rates + Audit'}
              {t === 'TIER_2' && 'Department-Scoped Access (Store / Production / Accounts)'}
              {t === 'TIER_3' && 'Department Operator • Rates Hidden • Scoped Access'}
            </div>
          </div>
        ))}
      </div>

      <ErpTableCard
        pagination={staffPagination}
        itemLabel="staff accounts"
        header={
          <>
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold">Staff Directory &amp; Role Permissions ({staff.length})</h3>
              </div>
              <div className="flex items-center gap-2">
                <ErpExcelButton
                  compact
                  disabled={staff.length === 0}
                  onClick={() =>
                    downloadExcelWorkbook({
                      fileName: `JPS_Staff_RBAC_${getExportDateStamp()}.xlsx`,
                      sheets: [
                        {
                          name: 'Staff Directory',
                          title: 'JPS Cloud ERP — Staff Directory & Role Permissions',
                          subtitle: `Exported: ${getExportDateStamp()} · Total Staff: ${staff.length}`,
                          headers: ['S/N', 'Emp Code', 'Name', 'Phone', 'Email', 'Role Tier', 'Department', 'Designation', 'Allowed Modules', 'Rate Access', 'Active'],
                          rows: staff.map((s, i) => [
                            i + 1,
                            s.empCode,
                            s.name,
                            s.phone,
                            s.email || '',
                            formatRoleTier(s.tier),
                            DEPARTMENT_LABELS[s.departmentCode] || s.departmentName,
                            s.designation || '',
                            (s.effectiveModules || s.allowedModules || []).join(', '),
                            s.canViewRates || s.tier === 'TIER_1' ? 'Allowed' : 'Masked',
                            s.isActive ? 'Active' : 'Suspended',
                          ]),
                        },
                      ],
                    })
                  }
                />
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
            </div>
            {error && <div className="m-4 p-3 rounded-lg bg-red-50 text-red-700 text-xs">{error}</div>}
          </>
        }
      >
        <table className="w-full text-left border-collapse text-xs sm:text-sm">
          <thead className={ERP_STICKY_THEAD_CLS}>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <th className="py-2.5 px-3 font-semibold">Emp Code</th>
              <th className="py-2.5 px-3 font-semibold">Name &amp; Phone</th>
              <th className="py-2.5 px-3 font-semibold">Access Role</th>
              <th className="py-2.5 px-3 font-semibold">Department</th>
              <th className="py-2.5 px-3 font-semibold">Dashboard / Module Access</th>
              <th className="py-2.5 px-3 font-semibold">Rates Access</th>
              <th className="py-2.5 px-3 font-semibold">Status</th>
              {canManageStaff && <th className="py-2.5 px-3 font-semibold text-right">Admin Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {staffPagination.pagedItems.map((s) => {
              const effMods = getEffectiveModules(s);
              return (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 font-mono text-xs font-semibold text-indigo-700">{s.empCode}</td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2.5">
                      <UserAvatar name={s.name} avatarUrl={s.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {s.name}
                          {s.designation ? (
                            <span className="ml-1.5 text-[11px] font-normal text-indigo-600">
                              • {s.designation}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">{s.phone}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${tierBadge(s.tier)}`}>
                      {formatRoleTier(s.tier)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-700">{s.departmentName}</td>
                  <td className="py-2.5 px-3">
                    {effMods.length === ERP_MODULES.length ? (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-semibold">
                        Full Suite ({effMods.length})
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {effMods.map((m) => (
                          <span
                            key={m}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                              m === 'STORE'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : m === 'PRODUCTION'
                                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                                  : m === 'PROCUREMENT'
                                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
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
                    <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                      {s.tier !== 'TIER_1' && (
                        <button
                          onClick={() => openEditAccess(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
                        >
                          <SlidersHorizontal className="w-3 h-3" /> Edit Access
                        </button>
                      )}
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
              );
            })}
          </tbody>
        </table>
      </ErpTableCard>

      {/* Create Staff Modal */}
      {showCreate && (
        <ErpFormModal
          title="Onboard Staff Member"
          subtitle="Create employee login with department-isolated modules and role permissions"
          icon={<UserPlus className="w-4 h-4" />}
          maxWidth="xl"
          onClose={() => setShowCreate(false)}
          onSubmit={handleCreate}
          submitLabel="Create Staff Account"
          footerNote="User receives instant access based on selected modules"
        >
          <ErpFormSection
            step={1}
            title="Employee Identity & Login Credentials"
            subtitle="Unique Emp Code and mobile number can both be used to sign in"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <ErpField label="Employee Code" required>
                <ErpInput type="text" required value={empCode} onChange={(e) => setEmpCode(e.target.value)} placeholder="e.g. SUP002" className="uppercase font-mono" />
              </ErpField>
              <ErpField label="Phone" required>
                <ErpInput type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="9876543210" className="font-mono" />
              </ErpField>
              <ErpField label="Full Name" required>
                <ErpInput type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ramesh Kumar" />
              </ErpField>
              <ErpField label="Initial Password" required hint="Min 6 characters">
                <ErpInput type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••" />
              </ErpField>
            </div>
          </ErpFormSection>

          <ErpFormSection
            step={2}
            tinted
            title="Role, Department & Module Access"
            subtitle="Choose access role and restrict sidebar & dashboard visibility"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <ErpField label="Access Role" required>
                <ErpSelect
                  value={tier}
                  onChange={(e) => {
                    const nextTier = e.target.value as RoleTier;
                    setTier(nextTier);
                    setCreateModules(getDefaultModulesForUser(nextTier, departmentCode));
                  }}
                >
                  <option value="TIER_1">Owner / Super Admin</option>
                  <option value="TIER_2">Dept Manager / Supervisor</option>
                  <option value="TIER_3">Floor / Store Operator</option>
                </ErpSelect>
              </ErpField>
              <ErpField label="Department" required>
                <ErpSelect
                  value={departmentCode}
                  onChange={(e) => {
                    const nextDept = e.target.value as DepartmentCode;
                    setDepartmentCode(nextDept);
                    setCreateModules(getDefaultModulesForUser(tier, nextDept));
                  }}
                >
                  {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </ErpSelect>
              </ErpField>
            </div>

            {tier !== 'TIER_1' && (
              <div className="space-y-2 p-3.5 rounded-xl bg-white border border-slate-200">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Dashboard / Module Access *
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ERP_MODULES.map((m) => {
                    const checked = createModules.includes(m.code);
                    return (
                      <label
                        key={m.code}
                        className={`flex items-center gap-2.5 p-2 rounded-xl border text-xs cursor-pointer transition-all ${
                          checked ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950 font-semibold' : 'bg-slate-50/60 border-slate-200 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setCreateModules((prev) => toggleModuleInList(prev, m.code))}
                          className="accent-indigo-600"
                        />
                        <span>{m.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {tier === 'TIER_2' && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={canViewRates} onChange={(e) => setCanViewRates(e.target.checked)} className="accent-indigo-600" />
                <span>Allow viewing Purchase Rates &amp; Vendor Prices</span>
              </label>
            )}
          </ErpFormSection>
        </ErpFormModal>
      )}

      {/* Edit Staff Modules & Permissions Modal */}
      {editRow && (
        <ErpFormModal
          title={`Edit Access — ${editRow.name}`}
          badge={editRow.empCode}
          subtitle="Restrict or grant ERP sidebar modules, role, and rate visibility"
          icon={<SlidersHorizontal className="w-4 h-4" />}
          maxWidth="xl"
          onClose={() => setEditRow(null)}
          onSubmit={handleSaveEditAccess}
          submitLabel="Save Permissions"
          footerNote="Changes apply on user's next API request"
        >
          <ErpFormSection
            step={1}
            title="Role & Department Assignment"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <ErpField label="Access Role">
                <ErpSelect
                  value={editTier}
                  onChange={(e) => setEditTier(e.target.value as RoleTier)}
                >
                  <option value="TIER_1">Owner / Super Admin</option>
                  <option value="TIER_2">Dept Manager / Supervisor</option>
                  <option value="TIER_3">Floor / Store Operator</option>
                </ErpSelect>
              </ErpField>
              <ErpField label="Department">
                <ErpSelect
                  value={editDept}
                  onChange={(e) => {
                    const nextDept = e.target.value as DepartmentCode;
                    setEditDept(nextDept);
                    setEditModules(getDefaultModulesForUser(editTier, nextDept));
                  }}
                >
                  {Object.entries(DEPARTMENT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </ErpSelect>
              </ErpField>
            </div>
          </ErpFormSection>

          <ErpFormSection
            step={2}
            tinted
            title="Module Access & Security Toggles"
            subtitle="Use presets for single-department isolation or toggle individual modules"
          >
            {editTier !== 'TIER_1' && (
              <div className="space-y-2.5 p-3.5 rounded-xl bg-white border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800">Visible Dashboard &amp; Sidebar Modules</span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditModules(['STORE'])}
                      className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-semibold hover:bg-emerald-200 cursor-pointer"
                    >
                      Store Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModules(['PRODUCTION'])}
                      className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 font-semibold hover:bg-purple-200 cursor-pointer"
                    >
                      Production Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModules(['DISPATCH'])}
                      className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-semibold hover:bg-rose-200 cursor-pointer"
                    >
                      Dispatch Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModules(['STORE', 'PROCUREMENT'])}
                      className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 font-semibold hover:bg-sky-200 cursor-pointer"
                    >
                      Store + PO
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditModules(ERP_MODULES.map((m) => m.code))}
                      className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-800 font-semibold hover:bg-slate-300 cursor-pointer"
                    >
                      All {ERP_MODULES.length}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                  {ERP_MODULES.map((m) => {
                    const checked = editModules.includes(m.code);
                    return (
                      <label
                        key={m.code}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                          checked ? 'bg-indigo-50/60 border-indigo-400 ring-1 ring-indigo-200' : 'bg-slate-50/60 border-slate-200 hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setEditModules((prev) => toggleModuleInList(prev, m.code))}
                          className="mt-0.5 accent-indigo-600"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{m.label}</div>
                          <div className="text-[11px] text-slate-500">{m.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 text-xs">
              {editTier === 'TIER_2' && (
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-medium text-slate-700">
                  <input type="checkbox" checked={editRates} onChange={(e) => setEditRates(e.target.checked)} className="accent-indigo-600" />
                  <span>Allow Purchase Rates</span>
                </label>
              )}
              <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer font-medium text-slate-700">
                <input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} className="accent-indigo-600" />
                <span>Account Active</span>
              </label>
            </div>
          </ErpFormSection>
        </ErpFormModal>
      )}
    </div>
  );
}
