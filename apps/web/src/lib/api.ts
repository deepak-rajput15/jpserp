import type { DepartmentCode, RoleTier } from '@jps/shared';

export interface SessionUser {
  userId: string;
  empCode: string;
  name: string;
  phone?: string;
  tier: RoleTier;
  departmentCode: DepartmentCode;
  departmentName?: string;
  canViewRates: boolean;
  effectiveCanViewRates: boolean;
}

const TOKEN_KEY = 'jps_erp_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}
