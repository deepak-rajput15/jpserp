import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Calendar,
  Camera,
  CheckCircle2,
  Heart,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Search,
  Shield,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { DEPARTMENT_LABELS, formatRoleTier, type DepartmentCode, type RoleTier } from '@jps/shared';
import { apiFetch, type SessionUser } from '../lib/api';
import { UserAvatar } from './erp/UserAvatar';
import {
  ERP_CONTROL_CLS,
  ErpBanner,
  ErpField,
  ErpFormFooter,
  ErpFormSection,
  ErpFormShell,
  ErpInput,
  ErpSelect,
} from './erp/ErpFormKit';

export interface TeamMember {
  id: string;
  empCode: string;
  name: string;
  phone: string;
  email: string | null;
  tier: RoleTier;
  departmentCode: DepartmentCode;
  departmentName: string;
  designation: string | null;
  bio: string | null;
  bloodGroup: string | null;
  joiningDate: string | null;
  avatarUrl: string | null;
}

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

async function compressImageToAvatarDataUrl(file: File): Promise<string> {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    throw new Error('SVG files are not allowed for security reasons. Please upload a JPG, PNG or WebP photo.');
  }
  if (!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.type)) {
    throw new Error('Please choose a valid image file (JPG, PNG, WebP or GIF).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected image'));
      el.src = objectUrl;
    });

    const render = (size: number, quality: number): string => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Browser canvas is not supported');

      // White fill prevents transparent PNG backgrounds turning black when converted to JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);

      const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
      const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - minSide) / 2));
      const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - minSide) / 2));
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

      return canvas.toDataURL('image/jpeg', quality);
    };

    let dataUrl = render(256, 0.86);
    if (dataUrl.length > 420_000) {
      dataUrl = render(256, 0.7);
    }
    if (dataUrl.length > 420_000) {
      dataUrl = render(192, 0.65);
    }
    if (dataUrl.length > 440_000) {
      throw new Error('Compressed image still exceeds maximum size. Please select a smaller photo.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface Props {
  user: SessionUser;
  onUserUpdated: (updated: SessionUser) => void;
  initialSubTab?: 'edit' | 'directory';
}

export const MyProfileView: React.FC<Props> = ({
  user,
  onUserUpdated,
  initialSubTab = 'edit',
}) => {
  const [subTab, setSubTab] = useState<'edit' | 'directory'>(initialSubTab);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState<string>(user.avatarUrl || '');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const buildInitialForm = (u: SessionUser) => ({
    name: u.name || '',
    email: u.email || '',
    designation: u.designation || '',
    bio: u.bio || '',
    emergencyContact: u.emergencyContact || '',
    address: u.address || '',
    dob: u.dob || '',
    bloodGroup: u.bloodGroup || '',
    joiningDate: u.joiningDate || '',
  });

  const [form, setForm] = useState(() => buildInitialForm(user));

  // Sync text fields only when identity or text profile values change (never clobber unsaved edits on instant avatar upload)
  useEffect(() => {
    setForm(buildInitialForm(user));
  }, [
    user.userId,
    user.name,
    user.email,
    user.designation,
    user.bio,
    user.emergencyContact,
    user.address,
    user.dob,
    user.bloodGroup,
    user.joiningDate,
  ]);

  useEffect(() => {
    setAvatarPreview(user.avatarUrl || '');
  }, [user.userId, user.avatarUrl]);

  // Team Directory state
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamSearch, setTeamSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [photoOnly, setPhotoOnly] = useState(false);
  const [selectedMember, setSelectedMember] = useState<TeamMember | null>(null);

  const fetchTeam = async () => {
    setTeamLoading(true);
    try {
      const res = await apiFetch<{ members: TeamMember[] }>('/api/v1/team');
      setMembers(res.members || []);
    } catch {
      // Keep non-blocking
    } finally {
      setTeamLoading(false);
    }
  };

  useEffect(() => {
    void fetchTeam();
  }, []);

  const saveAvatarImmediately = async (nextAvatarUrl: string | null, successMsg: string) => {
    const previousAvatar = avatarPreview;
    setAvatarPreview(nextAvatarUrl || '');
    setUploadingPhoto(true);
    try {
      const res = await apiFetch<{ user: SessionUser }>('/api/v1/auth/me/avatar', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: nextAvatarUrl }),
      });
      onUserUpdated(res.user);
      setBanner({ type: 'ok', text: successMsg });
      void fetchTeam();
    } catch (err) {
      setAvatarPreview(previousAvatar);
      setBanner({ type: 'err', text: (err as Error).message });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBanner(null);
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressImageToAvatarDataUrl(file);
      await saveAvatarImmediately(
        dataUrl,
        'Profile photo uploaded! It is now visible to the entire team across the ERP.'
      );
    } catch (err) {
      setUploadingPhoto(false);
      setBanner({ type: 'err', text: (err as Error).message });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = async () => {
    setBanner(null);
    await saveAvatarImmediately(null, 'Profile photo removed.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (form.name.trim().length < 2) {
      setBanner({ type: 'err', text: 'Full Name must be at least 2 characters.' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ user: SessionUser }>('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim() || null,
          designation: form.designation.trim() || null,
          bio: form.bio.trim() || null,
          emergencyContact: form.emergencyContact.trim() || null,
          address: form.address.trim() || null,
          dob: form.dob.trim() || null,
          bloodGroup: form.bloodGroup.trim() || null,
          joiningDate: form.joiningDate.trim() || null,
        }),
      });
      onUserUpdated(res.user);
      setBanner({
        type: 'ok',
        text: 'Profile details saved and updated across the ERP.',
      });
      void fetchTeam();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const deptLabel =
    DEPARTMENT_LABELS[user.departmentCode] || user.departmentName || user.departmentCode;
  const roleLabel = formatRoleTier(user.tier);

  const filteredMembers = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (deptFilter !== 'ALL' && m.departmentCode !== deptFilter) return false;
      if (photoOnly && !m.avatarUrl) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.empCode.toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q) ||
        (m.bio || '').toLowerCase().includes(q) ||
        (m.departmentName || '').toLowerCase().includes(q)
      );
    });
  }, [members, teamSearch, deptFilter, photoOnly]);

  const photoCount = useMemo(() => members.filter((m) => Boolean(m.avatarUrl)).length, [members]);

  return (
    <div className="space-y-4">
      {/* Sub-navigation bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('edit')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'edit'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5" />
            My Profile & Photo
          </button>
          <button
            type="button"
            onClick={() => setSubTab('directory')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
              subTab === 'directory'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Team Directory ({members.length})
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          <span>
            {photoCount} of {members.length} team members have uploaded profile photos
          </span>
        </div>
      </div>

      <ErpBanner banner={banner} />

      {subTab === 'edit' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Identity & Picture Card */}
          <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="h-24 bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 relative">
              <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-white/20 backdrop-blur-sm text-white text-[11px] font-semibold">
                {user.empCode}
              </span>
            </div>
            <div className="px-6 pb-6">
              <div className="-mt-12 flex flex-col items-center text-center">
                <div className="relative group">
                  <UserAvatar
                    name={form.name || user.name}
                    avatarUrl={avatarPreview}
                    size="xl"
                    className={`ring-4 ring-white shadow-lg transition-opacity ${
                      uploadingPhoto ? 'opacity-60' : ''
                    }`}
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    title="Upload Profile Picture"
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white flex items-center justify-center shadow-md ring-2 ring-white transition-transform hover:scale-105 cursor-pointer"
                  >
                    {uploadingPhoto ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={handlePhotoSelect}
                />

                <h3 className="mt-3 text-lg font-bold text-slate-900">
                  {form.name || user.name}
                </h3>
                <p className="text-xs font-medium text-indigo-600 mt-0.5">
                  {form.designation || roleLabel}
                </p>

                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-700 text-xs font-semibold border border-indigo-200 transition-colors cursor-pointer"
                  >
                    {uploadingPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    {uploadingPhoto
                      ? 'Uploading...'
                      : avatarPreview
                        ? 'Change Photo'
                        : 'Upload Photo'}
                  </button>
                  {avatarPreview && (
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={handleRemovePhoto}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 disabled:opacity-60 text-red-700 text-xs font-semibold border border-red-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  Auto-saves immediately on select • JPG / PNG / WebP
                </p>
              </div>

              <div className="mt-5 pt-5 border-t border-slate-100 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-indigo-500" /> Access Role
                  </span>
                  <span className="font-semibold text-slate-800">{roleLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-sky-500" /> Department
                  </span>
                  <span className="font-semibold text-slate-800 text-right">{deptLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-500" /> Phone
                  </span>
                  <span className="font-mono font-semibold text-slate-800">{user.phone || '—'}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-violet-500" /> Email
                  </span>
                  <span className="font-medium text-slate-800 truncate max-w-[190px]">
                    {form.email || 'Not added'}
                  </span>
                </div>
                {form.bloodGroup && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 flex items-center gap-1.5">
                      <Heart className="w-3.5 h-3.5 text-rose-500" /> Blood Group
                    </span>
                    <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold border border-rose-200">
                      {form.bloodGroup}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Form Shell */}
          <div className="xl:col-span-8">
            <ErpFormShell
              title="Maintain My Profile Details"
              subtitle="Update your display name, designation, contact info & bio visible to your colleagues"
              badge={user.empCode}
              onSubmit={handleSubmit}
            >
              <ErpFormSection
                step={1}
                title="Work Identity & Role Details"
                subtitle="Shown beside your avatar in Tickets, PO Approvals & Team Directory"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <ErpField label="Full Name" required>
                    <ErpInput
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder="e.g. Rajesh Kumar"
                      maxLength={100}
                      required
                    />
                  </ErpField>

                  <ErpField label="Designation / Job Title" hint="Visible to all staff">
                    <ErpInput
                      value={form.designation}
                      onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
                      placeholder="e.g. Senior Lamination Supervisor"
                      maxLength={80}
                    />
                  </ErpField>

                  <ErpField label="Work Email">
                    <ErpInput
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="name@jpspolysack.com"
                      maxLength={120}
                    />
                  </ErpField>

                  <ErpField label="Factory Joining Date">
                    <ErpInput
                      type="date"
                      value={form.joiningDate}
                      onChange={(e) => setForm((f) => ({ ...f, joiningDate: e.target.value }))}
                      maxLength={20}
                    />
                  </ErpField>
                </div>
              </ErpFormSection>

              <ErpFormSection
                step={2}
                title="Personal & Emergency Details"
                subtitle="Helpful for HR coordination, safety & shift handovers"
                tinted
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <ErpField label="Emergency Contact">
                    <ErpInput
                      value={form.emergencyContact}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, emergencyContact: e.target.value }))
                      }
                      placeholder="Name & mobile number"
                      maxLength={80}
                    />
                  </ErpField>

                  <ErpField label="Blood Group">
                    <ErpSelect
                      value={form.bloodGroup}
                      onChange={(e) => setForm((f) => ({ ...f, bloodGroup: e.target.value }))}
                    >
                      <option value="">Select...</option>
                      {BLOOD_GROUPS.filter(Boolean).map((bg) => (
                        <option key={bg} value={bg}>
                          {bg}
                        </option>
                      ))}
                    </ErpSelect>
                  </ErpField>

                  <ErpField label="Date of Birth">
                    <ErpInput
                      type="date"
                      value={form.dob}
                      onChange={(e) => setForm((f) => ({ ...f, dob: e.target.value }))}
                      maxLength={20}
                    />
                  </ErpField>

                  <ErpField label="City / Residential Address" className="md:col-span-3">
                    <ErpInput
                      value={form.address}
                      onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                      placeholder="e.g. RIICO Industrial Area, Bhiwadi, Rajasthan"
                      maxLength={250}
                    />
                  </ErpField>

                  <ErpField
                    label="Bio / Shift Responsibilities"
                    hint={`${form.bio.length}/400`}
                    className="md:col-span-3"
                  >
                    <textarea
                      rows={3}
                      value={form.bio}
                      onChange={(e) => setForm((f) => ({ ...f, bio: e.target.value }))}
                      maxLength={400}
                      placeholder="Briefly describe your department responsibilities, shift timings, or specializations..."
                      className={`${ERP_CONTROL_CLS} h-auto py-2.5 resize-y`}
                    />
                  </ErpField>
                </div>
              </ErpFormSection>

              <ErpFormFooter
                onReset={() => {
                  setForm(buildInitialForm(user));
                  setBanner(null);
                }}
                submitLabel="Save My Profile"
                submitting={saving}
                submitColor="indigo"
                leftNote="Photos upload immediately; click Save My Profile for text details."
              />
            </ErpFormShell>
          </div>
        </div>
      ) : (
        /* TEAM DIRECTORY TAB */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                JPS Factory Team Directory ({filteredMembers.length})
              </h3>
              <p className="text-xs text-slate-500">
                Click any staff card to view full photo, designation, department & contact info
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={teamSearch}
                  onChange={(e) => setTeamSearch(e.target.value)}
                  placeholder="Search name, code, role..."
                  className="h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-indigo-500 w-56"
                />
              </div>
              <ErpSelect
                uiSize="sm"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="!h-9 min-w-[175px]"
              >
                <option value="ALL">All Departments</option>
                {Object.entries(DEPARTMENT_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </ErpSelect>
              <button
                type="button"
                onClick={() => setPhotoOnly((p) => !p)}
                className={`h-9 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                  photoOnly
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                With Photo ({photoCount})
              </button>
            </div>
          </div>

          <div className="p-5">
            {teamLoading && members.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                Loading factory team directory...
              </div>
            ) : filteredMembers.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                No staff members match your current filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredMembers.map((m) => {
                  const isMe = m.id === user.userId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMember(m)}
                      className={`text-left rounded-xl border p-4 transition-all hover:shadow-md cursor-pointer ${
                        isMe
                          ? 'border-indigo-300 bg-indigo-50/30 hover:border-indigo-400'
                          : 'border-slate-200 bg-white hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-start gap-3.5">
                        <UserAvatar name={m.name} avatarUrl={m.avatarUrl} size="lg" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-sm text-slate-900 truncate">
                              {m.name}
                            </span>
                            {isMe && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">
                                YOU
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-indigo-600 truncate mt-0.5">
                            {m.designation || formatRoleTier(m.tier)}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold">
                              {m.empCode}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-semibold">
                              {DEPARTMENT_LABELS[m.departmentCode] || m.departmentName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-semibold">
                              {formatRoleTier(m.tier)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {m.bio && (
                        <p className="mt-3 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {m.bio}
                        </p>
                      )}

                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="flex items-center gap-1 font-mono truncate">
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          {m.phone}
                        </span>
                        {m.bloodGroup && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-bold border border-rose-200 shrink-0">
                            {m.bloodGroup}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Colleague Profile Lightbox Modal */}
      {selectedMember && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedMember(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-20 bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 relative flex justify-end p-3">
              <button
                type="button"
                onClick={() => setSelectedMember(null)}
                className="w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 pb-6">
              <div className="-mt-12 flex flex-col items-center text-center">
                <UserAvatar
                  name={selectedMember.name}
                  avatarUrl={selectedMember.avatarUrl}
                  size="xl"
                  className="ring-4 ring-white shadow-lg"
                />
                <h3 className="mt-3 text-lg font-bold text-slate-900">{selectedMember.name}</h3>
                <p className="text-xs font-semibold text-indigo-600">
                  {selectedMember.designation || formatRoleTier(selectedMember.tier)}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
                    {selectedMember.empCode}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 text-[11px] font-semibold">
                    {formatRoleTier(selectedMember.tier)}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[11px] font-semibold">
                    {DEPARTMENT_LABELS[selectedMember.departmentCode] || selectedMember.departmentName}
                  </span>
                </div>
              </div>

              {selectedMember.bio && (
                <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs text-slate-700 leading-relaxed">
                  {selectedMember.bio}
                </div>
              )}

              <div className="mt-4 space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-emerald-500" /> Phone
                  </span>
                  <span className="font-mono font-semibold text-slate-800">
                    {selectedMember.phone}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-violet-500" /> Email
                  </span>
                  <span className="font-medium text-slate-800">
                    {selectedMember.email || '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-indigo-500" /> Designation
                  </span>
                  <span className="font-medium text-slate-800">
                    {selectedMember.designation || '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-sky-500" /> Joining Date
                  </span>
                  <span className="font-medium text-slate-800">
                    {selectedMember.joiningDate || '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-rose-500" /> Blood Group
                  </span>
                  <span className="font-bold text-rose-700">
                    {selectedMember.bloodGroup || '—'}
                  </span>
                </div>
              </div>

              {selectedMember.id === user.userId && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMember(null);
                    setSubTab('edit');
                  }}
                  className="mt-4 w-full h-9 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  Edit My Profile & Photo
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
