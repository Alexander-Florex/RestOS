// ──────────────────────────────────────────────
// provision-restaurant.ts — Alta de un restaurante nuevo (tenant)
//
// Crea el restaurante, sus roles de sistema (Administrador, Mesero, Cajero),
// los sectores de stock por defecto y su primer usuario Administrador.
// Lo usan el panel del super administrador y prisma/reset-restaurant.ts.
// Sin sockets ni dependencias de la app: corre dentro de la transacción que le pasen.
// ──────────────────────────────────────────────
import { UserRole, type Prisma, type Restaurant, type User } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { SYSTEM_ROLES, type SystemRoleKey } from './permissions.js';
import { createDefaultStorageAreas } from './default-storage-areas.js';

export interface ProvisionData {
  id?: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  admin: { username: string; password: string; name: string; email?: string | null };
}

/** Email interno cuando el Administrador no tiene uno (el campo es obligatorio y único por restaurante). */
export function placeholderEmail(username: string, restaurantId: number): string {
  return `${username}@${restaurantId}.restos.local`;
}

export async function provisionRestaurant(
  tx: Prisma.TransactionClient,
  data: ProvisionData,
  bcryptRounds: number,
): Promise<{ restaurant: Restaurant; admin: User }> {
  const restaurant = await tx.restaurant.create({
    data: {
      ...(data.id ? { id: data.id } : {}),
      name: data.name,
      email: data.email || null,
      phone: data.phone || null,
      address: data.address || null,
    },
  });

  let adminRoleId = 0;
  for (const key of Object.keys(SYSTEM_ROLES) as SystemRoleKey[]) {
    const def = SYSTEM_ROLES[key];
    const role = await tx.role.create({
      data: { restaurantId: restaurant.id, key, name: def.name, permissions: [...def.permissions] },
    });
    if (key === 'ADMIN') adminRoleId = role.id;
  }

  // Sectores de guardado de la planilla de stock (tarea 3.1)
  await createDefaultStorageAreas(tx, restaurant.id);

  const admin = await tx.user.create({
    data: {
      restaurantId: restaurant.id,
      username: data.admin.username,
      email: data.admin.email || placeholderEmail(data.admin.username, restaurant.id),
      password: await bcrypt.hash(data.admin.password, bcryptRounds),
      name: data.admin.name,
      role: UserRole.ADMIN,
      roleId: adminRoleId,
    },
  });

  return { restaurant, admin };
}
