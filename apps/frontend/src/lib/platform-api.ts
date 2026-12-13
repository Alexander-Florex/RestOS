// ──────────────────────────────────────────────
// platform-api.ts — Cliente del panel del super administrador (/superadmin)
// Token propio, guardado aparte del de los restaurantes: entrar al panel no
// cierra ni pisa la sesión de un usuario del local en el mismo navegador.
// ──────────────────────────────────────────────
import { ApiError } from './api';

const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'restos_platform_token';

export const platformToken = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t: string) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

/** Se dispara cuando el servidor rechaza la sesión del panel (vencida o desactivada). */
export const PLATFORM_SESSION_EXPIRED = 'restos:platform-session-expired';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = platformToken.get();
  const res = await fetch(`${BASE}/api/platform${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && token) {
    platformToken.clear();
    window.dispatchEvent(new Event(PLATFORM_SESSION_EXPIRED));
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) {
    const err = data as { error?: string; details?: unknown } | null;
    throw new ApiError(res.status, err?.error || `Error HTTP ${res.status}`, err?.details);
  }
  return data as T;
}

export interface PlatformAdmin { id: number; username: string; name: string }

export interface PlatformRestaurant {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  active: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
  userCount: number;
  activeUserCount: number;
  lastSaleAt: string | null;
  salesLast7Days: number;
}

export interface PlatformUser {
  id: number;
  username: string;
  email: string;
  name: string;
  roleId: number | null;
  roleName: string | null;
  isAdmin: boolean;
  active: boolean;
  createdAt: string;
}

export interface PlatformRole { id: number; name: string; key: string | null }

export interface RestaurantFields {
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
}

export const platformApi = {
  login: (username: string, password: string) =>
    request<{ admin: PlatformAdmin; token: string }>('POST', '/auth/login', { username, password }),
  me: () => request<{ admin: PlatformAdmin }>('GET', '/auth/me'),

  restaurants: () => request<{ restaurants: PlatformRestaurant[] }>('GET', '/restaurants'),
  createRestaurant: (body: RestaurantFields & { admin: { username: string; password: string; name: string; email?: string | null } }) =>
    request<{ restaurant: PlatformRestaurant; admin: { id: number; username: string; name: string } }>('POST', '/restaurants', body),
  updateRestaurant: (id: number, body: Partial<RestaurantFields>) =>
    request<{ restaurant: PlatformRestaurant }>('PATCH', `/restaurants/${id}`, body),
  setRestaurantStatus: (id: number, active: boolean, reason?: string) =>
    request<{ restaurant: PlatformRestaurant }>('POST', `/restaurants/${id}/status`, { active, reason }),

  users: (id: number) => request<{ users: PlatformUser[]; roles: PlatformRole[] }>('GET', `/restaurants/${id}/users`),
  createUser: (id: number, body: { username: string; name: string; password: string; roleId: number; email?: string | null }) =>
    request<{ user: { id: number } }>('POST', `/restaurants/${id}/users`, body),
  setUserStatus: (id: number, userId: number, active: boolean) =>
    request<void>('POST', `/restaurants/${id}/users/${userId}/status`, { active }),
  setUserPassword: (id: number, userId: number, password: string) =>
    request<void>('POST', `/restaurants/${id}/users/${userId}/password`, { password }),
};
