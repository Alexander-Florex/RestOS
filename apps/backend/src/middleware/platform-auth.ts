// ──────────────────────────────────────────────
// platform-auth.ts — Autenticación del super administrador
// Solo acepta tokens de plataforma (un token de restaurante no entra) y
// verifica en la base que el super admin siga activo en cada pedido.
// ──────────────────────────────────────────────
import type { Request, Response, NextFunction } from 'express';
import { verifyPlatformToken } from '../lib/jwt.js';
import { HttpError } from '../lib/http-error.js';
import { platformService, type PlatformAdminDto } from '../modules/platform/platform.service.js';

declare global {
  namespace Express {
    interface Request {
      platformAdmin?: PlatformAdminDto;
    }
  }
}

export function authenticatePlatform(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(HttpError.unauthorized('Falta token de autorización'));
  let adminId: number;
  try {
    adminId = verifyPlatformToken(header.slice(7).trim()).platformAdminId;
  } catch {
    return next(HttpError.unauthorized('Token inválido o expirado'));
  }
  platformService.getActiveAdmin(adminId)
    .then((admin) => {
      if (!admin) return next(HttpError.unauthorized('Sesión inválida'));
      req.platformAdmin = admin;
      next();
    })
    .catch(next);
}
