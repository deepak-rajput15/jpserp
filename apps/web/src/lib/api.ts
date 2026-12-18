import type { DepartmentCode, ErpModuleCode, RoleTier } from '@jps/shared';

export interface SessionUser {
  userId: string;
  empCode: string;
  name: string;
  phone?: string;
  email?: string | null;
  designation?: string | null;
  bio?: string | null;
  emergencyContact?: string | null;
  address?: string | null;
  dob?: string | null;
  bloodGroup?: string | null;
  joiningDate?: string | null;
  avatarUrl?: string | null;
  tier: RoleTier;
  departmentCode: DepartmentCode;
  departmentName?: string;
  canViewRates: boolean;
  effectiveCanViewRates: boolean;
  allowedModules?: string[];
  effectiveModules?: ErpModuleCode[];
}

const TOKEN_KEY = 'jps_erp_token';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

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

  const res = await fetch(apiUrl(path), { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  const method = (options.method || 'GET').toUpperCase();
  if (method !== 'GET' && !path.includes('/notifications/') && !path.includes('/auth/')) {
    window.dispatchEvent(new Event('jps-alerts-refresh'));
  }
  return data as T;
}

export async function apiFetchBlob(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const token = getStoredToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(apiUrl(path), { headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Download failed (${res.status})`);
  }
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  const blob = await res.blob();
  return { blob, filename: match ? match[1] : null };
}
