import React, { useState } from 'react';
import { ShieldCheck, Lock, User } from 'lucide-react';
import { apiFetch, setStoredToken, type SessionUser } from '../lib/api';
import { ErpBanner, ErpField, ErpInput } from './erp/ErpFormKit';

interface LoginViewProps {
  onSuccess: (user: SessionUser) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Owner / Admin (Full Access + Rates)', id: 'OWN001', color: 'border-indigo-200 bg-indigo-50/70 text-indigo-950 hover:bg-indigo-100/80' },
  { label: 'Store Manager (Store Only)', id: 'MGR001', color: 'border-emerald-200 bg-emerald-50/70 text-emerald-950 hover:bg-emerald-100/80' },
  { label: 'Store Operator (Store Only)', id: 'OPR001', color: 'border-teal-200 bg-teal-50/70 text-teal-950 hover:bg-teal-100/80' },
  { label: 'Accounts Manager (All + Rates)', id: 'MGR002', color: 'border-sky-200 bg-sky-50/70 text-sky-950 hover:bg-sky-100/80' },
  { label: 'Loom Supervisor (Production Only)', id: 'MGR003', color: 'border-amber-200 bg-amber-50/70 text-amber-950 hover:bg-amber-100/80' },
  { label: 'Lamination Supervisor (Production Only)', id: 'MGR004', color: 'border-purple-200 bg-purple-50/70 text-purple-950 hover:bg-purple-100/80' },
  { label: 'Dispatch Clerk (Dispatch Only)', id: 'OPR003', color: 'border-rose-200 bg-rose-50/70 text-rose-950 hover:bg-rose-100/80' },
];

export function LoginView({ onSuccess }: LoginViewProps) {
  const [identifier, setIdentifier] = useState('OWN001');
  const [password, setPassword] = useState('Jps@1234');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: SessionUser }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setStoredToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-indigo-50/60 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200/80 ring-1 ring-slate-900/5 shadow-[0_20px_50px_-16px_rgba(15,23,42,0.18)] overflow-hidden">
        <div className="h-1.5 bg-gradient-to-r from-indigo-600 via-violet-500 to-sky-500" />
        <div className="p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-1.5">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/25">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">JPS Cloud ERP</h1>
            <p className="text-xs text-slate-500">Woven Sack &amp; Packaging ERP Portal</p>
          </div>

          <ErpBanner banner={error ? { type: 'err', text: error } : null} />

          <form onSubmit={handleSubmit} className="space-y-4">
            <ErpField label="Employee Code / Phone" required>
              <ErpInput
                type="text"
                icon={<User className="w-4 h-4" />}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="OWN001 or 9999000001"
                required
              />
            </ErpField>

            <ErpField label="Password" required>
              <ErpInput
                type="password"
                icon={<Lock className="w-4 h-4" />}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </ErpField>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-sm font-semibold shadow-md shadow-indigo-500/20 transition-all disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Sign In to ERP'}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 text-center">
              Quick Fill Staff Accounts (Pass: Jps@1234)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    setIdentifier(acc.id);
                    setPassword('Jps@1234');
                  }}
                  className={`text-left px-3 py-2 rounded-xl border text-xs font-medium transition-all cursor-pointer ${acc.color}`}
                >
                  <div className="font-bold font-mono">{acc.id}</div>
                  <div className="truncate text-[11px] opacity-85">{acc.label}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
