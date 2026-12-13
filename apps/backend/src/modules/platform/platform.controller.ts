// ──────────────────────────────────────────────
// platform.controller.ts — Handlers HTTP del panel del super administrador
// ──────────────────────────────────────────────
import type { Request, Response } from 'express';
import { z } from 'zod';
import { platformService, type PlatformActor } from './platform.service.js';
import { HttpError } from '../../lib/http-error.js';
import { loginLimiter } from '../../lib/login-limiter.js';
import { logger } from '../../lib/logger.js';

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().nullable().transform(v => (v ? v : null));
const optionalEmail = z.string().trim().email('Email inválido').max(191).optional().nullable()
  .or(z.literal('').transform(() => null));

const username = z.string().trim().min(3, 'El usuario necesita al menos 3 caracteres').max(50)
  .regex(/^[A-Za-z0-9._-]+$/, 'El usuario solo puede tener letras, números, punto, guion y guion bajo');
const password = z.string().min(8, 'La contraseña necesita al menos 8 caracteres').max(200);
const personName = z.string().trim().min(1, 'Nombre requerido').max(120);

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Usuario requerido').max(100),
  password: z.string().min(1, 'Contraseña requerida').max(200),
});

const restaurantFields = {
  name: z.string().trim().min(2, 'Nombre del restaurante requerido').max(120),
  email: optionalEmail,
  phone: optionalText(40),
  address: optionalText(191),
};

const createRestaurantSchema = z.object({
  ...restaurantFields,
  admin: z.object({ username, password, name: personName, email: optionalEmail }),
});

const updateRestaurantSchema = z.object({
  name: restaurantFields.name.optional(),
  email: optionalEmail,
  phone: optionalText(40),
  address: optionalText(191),
});

const statusSchema = z.object({ active: z.boolean(), reason: z.string().trim().max(500).optional() });
const createUserSchema = z.object({
  username, password, name: personName, email: optionalEmail,
  roleId: z.coerce.number({ invalid_type_error: 'Elegí un rol' }).int().positive('Elegí un rol'),
});
const userStatusSchema = z.object({ active: z.boolean() });
const passwordSchema = z.object({ password });

const idParam = z.object({ id: z.coerce.number().int().positive() });
const userParams = z.object({ id: z.coerce.number().int().positive(), userId: z.coerce.number().int().positive() });

function actor(req: Request): PlatformActor {
  if (!req.platformAdmin) throw HttpError.unauthorized();
  return { id: req.platformAdmin.id, name: req.platformAdmin.name };
}

function tooMany(retryAfterSec: number) {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  return HttpError.tooManyRequests(
    `Demasiados intentos fallidos. Probá de nuevo en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`,
    retryAfterSec,
  );
}

export const platformController = {
  /** Mismo límite de intentos que el login de los restaurantes, con su propia clave. */
  async login(req: Request, res: Response) {
    const { username: user, password: pass } = loginSchema.parse(req.body);
    const ip = req.ip ?? 'unknown';
    const userKey = `platform:${user.toLowerCase()}`;
    const limit = loginLimiter.check(ip, userKey);
    if (!limit.allowed) throw tooMany(limit.retryAfterSec);
    try {
      const result = await platformService.login(user, pass);
      loginLimiter.recordSuccess(userKey);
      logger.info('platform_login', { platformAdminId: result.admin.id, ip, requestId: req.requestId });
      res.json(result);
    } catch (err) {
      if (err instanceof HttpError && err.statusCode === 401) {
        loginLimiter.recordFailure(ip, userKey);
        const after = loginLimiter.check(ip, userKey);
        if (!after.allowed) {
          logger.warn('platform_login_locked', { ip, retryAfterSec: after.retryAfterSec, requestId: req.requestId });
          throw tooMany(after.retryAfterSec);
        }
      }
      throw err;
    }
  },

  async me(req: Request, res: Response) {
    if (!req.platformAdmin) throw HttpError.unauthorized();
    res.json({ admin: req.platformAdmin });
  },

  async listRestaurants(_req: Request, res: Response) {
    res.json({ restaurants: await platformService.listRestaurants() });
  },

  async createRestaurant(req: Request, res: Response) {
    const data = createRestaurantSchema.parse(req.body);
    res.status(201).json(await platformService.createRestaurant(actor(req), data));
  },

  async updateRestaurant(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    const data = updateRestaurantSchema.parse(req.body);
    // Solo los campos que vinieron: un campo ausente no se borra
    const patch = Object.fromEntries(Object.entries(data).filter(([k]) => k in (req.body ?? {})));
    res.json({ restaurant: await platformService.updateRestaurant(actor(req), id, patch) });
  },

  async setRestaurantStatus(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    const { active, reason } = statusSchema.parse(req.body);
    res.json({ restaurant: await platformService.setRestaurantActive(actor(req), id, active, reason) });
  },

  async listUsers(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    const [users, roles] = await Promise.all([platformService.listUsers(id), platformService.listRoles(id)]);
    res.json({ users, roles });
  },

  async createUser(req: Request, res: Response) {
    const { id } = idParam.parse(req.params);
    const data = createUserSchema.parse(req.body);
    res.status(201).json({ user: await platformService.createUser(actor(req), id, data) });
  },

  async setUserStatus(req: Request, res: Response) {
    const { id, userId } = userParams.parse(req.params);
    const { active } = userStatusSchema.parse(req.body);
    await platformService.setUserActive(actor(req), id, userId, active);
    res.status(204).end();
  },

  async setUserPassword(req: Request, res: Response) {
    const { id, userId } = userParams.parse(req.params);
    const { password: pass } = passwordSchema.parse(req.body);
    await platformService.setUserPassword(actor(req), id, userId, pass);
    res.status(204).end();
  },
};
