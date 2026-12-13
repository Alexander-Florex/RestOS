// ──────────────────────────────────────────────
// platform.service.ts — Panel del super administrador (dueño de RestOS)
//
// Ve todos los restaurantes de esta instalación, da de alta restaurantes nuevos,
// les crea usuarios y les corta el acceso. Nunca borra datos: "dar de baja"
// solo bloquea la entrada y se puede revertir.
// Cada acción queda en la auditoría del restaurante afectado, a nombre del super admin.
// ──────────────────────────────────────────────
import bcrypt from 'bcryptjs';
import type { Restaurant } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../lib/http-error.js';
import { signPlatformToken } from '../../lib/jwt.js';
import { audit } from '../../lib/audit.js';
import { legacyUserRole } from '../../lib/permissions.js';
import { placeholderEmail, provisionRestaurant } from '../../lib/provision-restaurant.js';
import { invalidateAccess } from '../roles/roles.service.js';
import { disconnectRestaurant, disconnectUser } from '../../sockets/index.js';

export interface PlatformActor { id: number; name: string }

export interface PlatformAdminDto { id: number; username: string; name: string }

export interface RestaurantSummary {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  active: boolean;
  disabledAt: Date | null;
  disabledReason: string | null;
  createdAt: Date;
  userCount: number;
  activeUserCount: number;
  lastSaleAt: Date | null;
  salesLast7Days: number;
}

export interface PlatformUserDto {
  id: number;
  username: string;
  email: string;
  name: string;
  roleId: number | null;
  roleName: string | null;
  isAdmin: boolean;
  active: boolean;
  createdAt: Date;
}

const actorName = (a: PlatformActor) => `Super admin: ${a.name}`;

function restaurantDto(r: Restaurant): Omit<RestaurantSummary, 'userCount' | 'activeUserCount' | 'lastSaleAt' | 'salesLast7Days'> {
  return {
    id: r.id, name: r.name, email: r.email, phone: r.phone, address: r.address,
    active: r.active, disabledAt: r.disabledAt, disabledReason: r.disabledReason, createdAt: r.createdAt,
  };
}

async function findRestaurant(id: number): Promise<Restaurant> {
  const r = await prisma.restaurant.findUnique({ where: { id } });
  if (!r) throw HttpError.notFound('Restaurante no encontrado');
  return r;
}

export const platformService = {
  /** Login del super administrador. Mensaje genérico ante cualquier falla. */
  async login(username: string, password: string): Promise<{ admin: PlatformAdminDto; token: string }> {
    const admin = await prisma.platformAdmin.findUnique({ where: { username } });
    const ok = admin && admin.active && await bcrypt.compare(password, admin.password);
    if (!admin || !ok) throw HttpError.unauthorized('Usuario o contraseña incorrectos');
    await prisma.platformAdmin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    return {
      admin: { id: admin.id, username: admin.username, name: admin.name },
      token: signPlatformToken({ platformAdminId: admin.id, username: admin.username }),
    };
  },

  /** Super admin activo (se lee en cada pedido: desactivarlo corta su sesión al instante). */
  async getActiveAdmin(id: number): Promise<PlatformAdminDto | null> {
    const admin = await prisma.platformAdmin.findUnique({ where: { id } });
    return admin?.active ? { id: admin.id, username: admin.username, name: admin.name } : null;
  },

  async listRestaurants(): Promise<RestaurantSummary[]> {
    const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000);
    const [restaurants, users, activeUsers, lastSales, recentSales] = await Promise.all([
      prisma.restaurant.findMany({ orderBy: { id: 'asc' } }),
      prisma.user.groupBy({ by: ['restaurantId'], _count: { _all: true } }),
      prisma.user.groupBy({ by: ['restaurantId'], where: { active: true }, _count: { _all: true } }),
      prisma.sale.groupBy({ by: ['restaurantId'], _max: { createdAt: true } }),
      prisma.sale.groupBy({ by: ['restaurantId'], where: { createdAt: { gte: weekAgo } }, _count: { _all: true } }),
    ]);
    const byId = <T extends { restaurantId: number }>(rows: T[]) => new Map(rows.map(r => [r.restaurantId, r]));
    const u = byId(users), au = byId(activeUsers), ls = byId(lastSales), rs = byId(recentSales);
    return restaurants.map(r => ({
      ...restaurantDto(r),
      userCount: u.get(r.id)?._count._all ?? 0,
      activeUserCount: au.get(r.id)?._count._all ?? 0,
      lastSaleAt: ls.get(r.id)?._max.createdAt ?? null,
      salesLast7Days: rs.get(r.id)?._count._all ?? 0,
    }));
  },

  async createRestaurant(actor: PlatformActor, data: {
    name: string; email?: string | null; phone?: string | null; address?: string | null;
    admin: { username: string; password: string; name: string; email?: string | null };
  }) {
    const { restaurant, admin } = await prisma.$transaction(async (tx) => {
      const created = await provisionRestaurant(tx, data, env.BCRYPT_ROUNDS);
      await audit(tx, {
        restaurantId: created.restaurant.id, action: 'platform.restaurant.create', entity: 'Restaurant',
        entityId: created.restaurant.id, userId: null, actorName: actorName(actor),
        after: { name: created.restaurant.name, adminUsername: created.admin.username, adminName: created.admin.name },
      });
      return created;
    });
    return { restaurant: restaurantDto(restaurant), admin: { id: admin.id, username: admin.username, name: admin.name } };
  },

  async updateRestaurant(actor: PlatformActor, id: number, data: {
    name?: string; email?: string | null; phone?: string | null; address?: string | null;
  }) {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.restaurant.findUnique({ where: { id } });
      if (!current) throw HttpError.notFound('Restaurante no encontrado');
      const next = await tx.restaurant.update({ where: { id }, data });
      const keys = ['name', 'email', 'phone', 'address'] as const;
      const changed = keys.filter(k => current[k] !== next[k]);
      if (changed.length) {
        await audit(tx, {
          restaurantId: id, action: 'platform.restaurant.update', entity: 'Restaurant', entityId: id,
          userId: null, actorName: actorName(actor),
          before: Object.fromEntries(changed.map(k => [k, current[k]])),
          after: Object.fromEntries(changed.map(k => [k, next[k]])),
        });
      }
      return next;
    });
    return restaurantDto(updated);
  },

  /**
   * Da de baja o reactiva el acceso de todo el restaurante. Los datos no se tocan.
   * Dar de baja exige motivo; corta en el acto las sesiones y conexiones abiertas.
   */
  async setRestaurantActive(actor: PlatformActor, id: number, active: boolean, reason?: string) {
    if (!active && !reason?.trim()) throw HttpError.badRequest('Indicá el motivo de la baja');
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.restaurant.findUnique({ where: { id } });
      if (!current) throw HttpError.notFound('Restaurante no encontrado');
      if (current.active === active) return current;
      const next = await tx.restaurant.update({
        where: { id },
        data: active
          ? { active: true, disabledAt: null, disabledReason: null }
          : { active: false, disabledAt: new Date(), disabledReason: reason!.trim() },
      });
      await audit(tx, {
        restaurantId: id, action: 'platform.restaurant.toggle', entity: 'Restaurant', entityId: id,
        userId: null, actorName: actorName(actor),
        before: { active: current.active }, after: { active }, reason: reason?.trim() || null,
      });
      return next;
    });
    invalidateAccess();
    if (!active) disconnectRestaurant(id);
    return restaurantDto(updated);
  },

  async listUsers(restaurantId: number): Promise<PlatformUserDto[]> {
    await findRestaurant(restaurantId);
    const users = await prisma.user.findMany({
      where: { restaurantId },
      include: { roleRef: true },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    });
    return users.map(u => ({
      id: u.id, username: u.username, email: u.email, name: u.name,
      roleId: u.roleId, roleName: u.roleRef?.name ?? null, isAdmin: u.roleRef?.key === 'ADMIN',
      active: u.active, createdAt: u.createdAt,
    }));
  },

  async listRoles(restaurantId: number) {
    await findRestaurant(restaurantId);
    const roles = await prisma.role.findMany({ where: { restaurantId }, orderBy: { id: 'asc' } });
    return roles.map(r => ({ id: r.id, name: r.name, key: r.key }));
  },

  async createUser(actor: PlatformActor, restaurantId: number, data: {
    username: string; name: string; password: string; roleId: number; email?: string | null;
  }) {
    const user = await prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.findUnique({ where: { id: restaurantId } });
      if (!restaurant) throw HttpError.notFound('Restaurante no encontrado');
      const role = await tx.role.findFirst({ where: { id: data.roleId, restaurantId } });
      if (!role) throw HttpError.badRequest('El rol indicado no existe en este restaurante');
      const email = data.email || placeholderEmail(data.username, restaurantId);
      const dup = await tx.user.findFirst({
        where: { restaurantId, OR: [{ username: data.username }, { email }] },
        select: { username: true },
      });
      if (dup) {
        throw HttpError.conflict(dup.username === data.username
          ? 'Ya existe un usuario con ese nombre de usuario en este restaurante'
          : 'Ya existe un usuario con ese email en este restaurante');
      }
      const created = await tx.user.create({
        data: {
          restaurantId, username: data.username, email, name: data.name,
          password: await bcrypt.hash(data.password, env.BCRYPT_ROUNDS),
          role: legacyUserRole(role), roleId: role.id,
        },
      });
      await audit(tx, {
        restaurantId, action: 'platform.user.create', entity: 'User', entityId: created.id,
        userId: null, actorName: actorName(actor),
        after: { username: created.username, name: created.name, role: role.name },
      });
      return created;
    });
    return { id: user.id, username: user.username, name: user.name };
  },

  /** Activa o desactiva un usuario; al desactivarlo se le cortan las sesiones abiertas. */
  async setUserActive(actor: PlatformActor, restaurantId: number, userId: number, active: boolean) {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({ where: { id: userId, restaurantId } });
      if (!user) throw HttpError.notFound('Usuario no encontrado');
      if (user.active === active) return;
      await tx.user.update({ where: { id: userId }, data: { active } });
      await audit(tx, {
        restaurantId, action: 'platform.user.toggle', entity: 'User', entityId: userId,
        userId: null, actorName: actorName(actor),
        before: { username: user.username, active: user.active }, after: { active },
      });
    });
    invalidateAccess(userId);
    if (!active) disconnectUser(userId);
  },

  /** Contraseña nueva (por ejemplo, el Administrador del local se la olvidó). */
  async setUserPassword(actor: PlatformActor, restaurantId: number, userId: number, password: string) {
    const hashed = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({ where: { id: userId, restaurantId } });
      if (!user) throw HttpError.notFound('Usuario no encontrado');
      await tx.user.update({ where: { id: userId }, data: { password: hashed } });
      await audit(tx, {
        restaurantId, action: 'platform.user.password', entity: 'User', entityId: userId,
        userId: null, actorName: actorName(actor), before: { username: user.username },
      });
    });
  },
};
