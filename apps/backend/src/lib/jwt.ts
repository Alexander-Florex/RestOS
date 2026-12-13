// ──────────────────────────────────────────────
// jwt.ts — Helpers para firmar y verificar JWTs
//
// Hay dos tipos de token y uno nunca sirve como el otro:
// - de restaurante (usuarios del local): payload con userId/restaurantId, sin `scope`;
// - de plataforma (super administrador): `scope: 'platform'`, vida corta.
// ──────────────────────────────────────────────
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface JwtPayload {
  userId: number;
  restaurantId: number;
  username: string;
  /** Legado e informativo: los permisos se resuelven en la base (requirePermission). */
  role: 'ADMIN' | 'WAITER' | 'STAFF';
}

export interface PlatformJwtPayload {
  scope: 'platform';
  platformAdminId: number;
  username: string;
}

/** Vida del token del super administrador: no se renueva, se vuelve a entrar. */
export const PLATFORM_TOKEN_TTL = '4h';

export function signToken(payload: JwtPayload): string {
  const options: SignOptions = { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

/** Token de un usuario de restaurante. Rechaza los de plataforma y los incompletos. */
export function verifyToken(token: string): JwtPayload {
  const p = jwt.verify(token, env.JWT_SECRET) as Partial<JwtPayload> & { scope?: unknown };
  if (p.scope !== undefined || !Number.isInteger(p.userId) || !Number.isInteger(p.restaurantId)) {
    throw new Error('Token de otro tipo');
  }
  return p as JwtPayload;
}

export function signPlatformToken(payload: Omit<PlatformJwtPayload, 'scope'>): string {
  return jwt.sign({ ...payload, scope: 'platform' }, env.JWT_SECRET, { expiresIn: PLATFORM_TOKEN_TTL });
}

/** Token del super administrador. Rechaza los de restaurante. */
export function verifyPlatformToken(token: string): PlatformJwtPayload {
  const p = jwt.verify(token, env.JWT_SECRET) as Partial<PlatformJwtPayload>;
  if (p.scope !== 'platform' || !Number.isInteger(p.platformAdminId)) throw new Error('Token de otro tipo');
  return p as PlatformJwtPayload;
}
