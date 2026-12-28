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

function handleUnauthorized(status: number, hadToken: boolean, path: string) {
  if (status === 401 && hadToken && !path.includes('/auth/login')) {
    setStoredToken(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('jps-auth-expired'));
    }
  }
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

  const isAiLongCall = path.includes('/extract') || path.includes('/assistant/');
  const signal =
    options.signal ?? (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(isAiLongCall ? 90_000 : 30_000)
      : undefined);

  const res = await fetch(apiUrl(path), { ...options, headers, signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    handleUnauthorized(res.status, Boolean(token), path);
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

  const signal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(30_000)
      : undefined;
  const res = await fetch(apiUrl(path), { headers, signal });
  if (!res.ok) {
    handleUnauthorized(res.status, Boolean(token), path);
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Download failed (${res.status})`);
  }
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  const blob = await res.blob();
  return { blob, filename: match ? match[1] : null };
}

export interface NdjsonStreamEvent<T = unknown> {
  type: 'stage' | 'tick' | 'done' | 'error';
  stage?: string;
  status?: 'running' | 'done';
  detail?: string;
  elapsedMs?: number;
  data?: T;
  error?: string;
}

export async function apiFetchNdjsonStream<T>(
  path: string,
  options: RequestInit,
  onEvent: (ev: NdjsonStreamEvent<T>) => void
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(apiUrl(path), { ...options, headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('ndjson') || !res.body) {
    const data = (await res.json()) as T;
    return data;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalData: T | undefined;

  while (true) {
    const { done, value } = await reader.read();
    if (value) {
      buffer += decoder.decode(value, { stream: !done });
      let nlIdx = buffer.indexOf('\n');
      while (nlIdx >= 0) {
        const line = buffer.slice(0, nlIdx).trim();
        buffer = buffer.slice(nlIdx + 1);
        if (line) {
          const ev = JSON.parse(line) as NdjsonStreamEvent<T>;
          onEvent(ev);
          if (ev.type === 'error') {
            throw new Error(ev.error || 'Streaming request failed');
          }
          if (ev.type === 'done' && ev.data !== undefined) {
            finalData = ev.data;
          }
        }
        nlIdx = buffer.indexOf('\n');
      }
    }
    if (done) break;
  }

  const tail = buffer.trim();
  if (tail) {
    const ev = JSON.parse(tail) as NdjsonStreamEvent<T>;
    onEvent(ev);
    if (ev.type === 'error') {
      throw new Error(ev.error || 'Streaming request failed');
    }
    if (ev.type === 'done' && ev.data !== undefined) {
      finalData = ev.data;
    }
  }

  if (finalData === undefined) {
    throw new Error('AI extraction stream closed before returning final result');
  }
  return finalData;
}
