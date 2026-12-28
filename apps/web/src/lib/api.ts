export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:4000';

export interface CurrentUser {
  id: string;
  email: string;
  employeeId: string | null;
  departmentId: string | null;
  teamId: string | null;
  isSuperAdmin: boolean;
  roles: Array<{ code: string; scopeType: string }>;
  permissions: Record<string, { scopes: Array<{ scopeType: string }>; denied: boolean }>;
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('gfe_access_token');
}

export function setTokens(accessToken: string, refreshToken?: string) {
  if (typeof window === 'undefined') return;
  localStorage.setItem('gfe_access_token', accessToken);
  if (refreshToken) localStorage.setItem('gfe_refresh_token', refreshToken);
}

export function clearTokens() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('gfe_access_token');
  localStorage.removeItem('gfe_refresh_token');
  localStorage.removeItem('gfe_user');
}

export function getStoredUser(): CurrentUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('gfe_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CurrentUser;
  } catch {
    return null;
  }
}

export function hasPermission(user: CurrentUser | null, code: string): boolean {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const entry = user.permissions?.[code];
  return Boolean(entry && !entry.denied && entry.scopes.length > 0);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      message = Array.isArray(err.message) ? err.message.join(', ') : err.message || message;
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}
