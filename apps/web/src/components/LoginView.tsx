import React, { useState } from 'react';
import { ShieldCheck, Lock, User, AlertCircle } from 'lucide-react';
import { apiFetch, setStoredToken, type SessionUser } from '../lib/api';

interface LoginViewProps {
  onSuccess: (user: SessionUser) => void;
}

const DEMO_ACCOUNTS = [
  { label: 'Owner / Admin (Full Access + Rates)', id: 'OWN001', color: 'border-indigo-300 bg-indigo-50 text-indigo-900' },
  { label: 'Store Manager (Store Only)', id: 'MGR001', color: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  { label: 'Store Operator (Store Only)', id: 'OPR001', color: 'border-teal-300 bg-teal-50 text-teal-900' },
  { label: 'Accounts Manager (All + Rates)', id: 'MGR002', color: 'border-sky-300 bg-sky-50 text-sky-900' },
  { label: 'Loom Supervisor (Production Only)', id: 'MGR003', color: 'border-amber-300 bg-amber-50 text-amber-900' },
  { label: 'Lamination Supervisor (Production Only)', id: 'MGR004', color: 'border-purple-300 bg-purple-50 text-purple-900' },
  { label: 'Dispatch Clerk (Dispatch Only)', id: 'OPR003', color: 'border-rose-300 bg-rose-50 text-rose-900' },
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
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1.5">
          <div className="mx-auto w-12 h-12 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">JPS Cloud ERP</h1>
          <p className="text-xs text-slate-500">Woven Sack &amp; Packaging ERP Portal</p>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Employee Code / Phone</span>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="OWN001 or 9999000001"
                required
              />
            </div>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Password</span>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Sign In to ERP'}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-200 space-y-2">
          <p className="text-xs font-medium text-slate-500 text-center">Quick Fill Staff Accounts (Pass: Jps@1234)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  setIdentifier(acc.id);
                  setPassword('Jps@1234');
                }}
                className={`text-left px-2.5 py-2 rounded-lg border text-xs font-medium transition-opacity hover:opacity-90 ${acc.color}`}
              >
                <div className="font-bold">{acc.id}</div>
                <div className="truncate">{acc.label}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
