// ──────────────────────────────────────────────
// platform.db.test.ts — Panel del super administrador por HTTP:
// tokens separados, alta de restaurante, baja (corta login y sesiones abiertas),
// usuarios, auditoría y que nada borre datos.
// Correr con: npm run test:db
// ──────────────────────────────────────────────
import './db-env.js';
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';
import { buildApp } from '../src/server.js';
import { initSocket } from '../src/sockets/index.js';
import { loginLimiter } from '../src/lib/login-limiter.js';
import { invalidateAccess } from '../src/modules/roles/roles.service.js';
import { DEFAULT_STORAGE_AREAS } from '../src/lib/default-storage-areas.js';

const server = http.createServer(buildApp());
let base = '';

before(async () => {
  initSocket(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await prisma.restaurant.deleteMany();
  await prisma.platformAdmin.deleteMany();
  await prisma.$disconnect();
  server.close();
});

beforeEach(async () => {
  await prisma.restaurant.deleteMany();
  await prisma.platformAdmin.deleteMany();
  invalidateAccess();
  loginLimiter.reset();
});

const SUPER_PASS = 'clave-del-super-admin';

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

async function superToken(): Promise<string> {
  await prisma.platformAdmin.create({
    data: { username: 'alex', name: 'Alex', password: await bcrypt.hash(SUPER_PASS, 4) },
  });
  const res = await call('POST', '/platform/auth/login', undefined, { username: 'alex', password: SUPER_PASS });
  assert.equal(res.status, 200);
  return res.data.token;
}

async function newRestaurant(token: string, name = 'La Esquina') {
  const res = await call('POST', '/platform/restaurants', token, {
    name, admin: { username: 'duenio', password: 'clave-del-duenio', name: 'Dueño' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data.restaurant.id as number;
}

const restaurantLogin = (restaurantId: number, username = 'duenio', password = 'clave-del-duenio') =>
  call('POST', '/auth/login', undefined, { restaurantId, username, password });

test('alta de restaurante: roles de sistema, sectores, Administrador que puede entrar y auditoría', async () => {
  const token = await superToken();
  const id = await newRestaurant(token);

  const roles = await prisma.role.findMany({ where: { restaurantId: id } });
  assert.deepEqual(roles.map(r => r.key).sort(), ['ADMIN', 'CASHIER', 'WAITER']);
  assert.equal(await prisma.storageArea.count({ where: { restaurantId: id } }), DEFAULT_STORAGE_AREAS.length);

  const login = await restaurantLogin(id);
  assert.equal(login.status, 200);
  assert.equal(login.data.user.roleName, 'Administrador');

  const log = await prisma.auditLog.findFirst({ where: { restaurantId: id, action: 'platform.restaurant.create' } });
  assert.equal(log?.userName, 'Super admin: Alex');
  assert.equal(log?.userId, null);

  const list = await call('GET', '/platform/restaurants', token);
  assert.equal(list.status, 200);
  assert.equal(list.data.restaurants.length, 1);
  assert.equal(list.data.restaurants[0].userCount, 1);
  assert.equal(list.data.restaurants[0].active, true);
});

test('los tokens no se cruzan: uno de restaurante no entra al panel y el del panel no entra a un restaurante', async () => {
  const token = await superToken();
  const id = await newRestaurant(token);
  const restaurantToken = (await restaurantLogin(id)).data.token as string;

  assert.equal((await call('GET', '/platform/restaurants', restaurantToken)).status, 401);
  assert.equal((await call('GET', '/platform/restaurants')).status, 401);
  assert.equal((await call('GET', '/auth/me', token)).status, 401);
  assert.equal((await call('GET', '/users', token)).status, 401);
});

test('super admin desactivado: su sesión se corta y no puede volver a entrar', async () => {
  const token = await superToken();
  await prisma.platformAdmin.updateMany({ data: { active: false } });
  assert.equal((await call('GET', '/platform/restaurants', token)).status, 401);
  const res = await call('POST', '/platform/auth/login', undefined, { username: 'alex', password: SUPER_PASS });
  assert.equal(res.status, 401);
});

test('login del panel: 5 intentos fallidos bloquean, aun con la contraseña correcta', async () => {
  await superToken();
  for (let i = 0; i < 4; i++) {
    assert.equal((await call('POST', '/platform/auth/login', undefined, { username: 'alex', password: 'mal' })).status, 401);
  }
  assert.equal((await call('POST', '/platform/auth/login', undefined, { username: 'alex', password: 'mal' })).status, 429);
  assert.equal((await call('POST', '/platform/auth/login', undefined, { username: 'alex', password: SUPER_PASS })).status, 429);
});

test('baja del restaurante: corta las sesiones abiertas, rechaza el login y no borra datos; reactivar devuelve el acceso', async () => {
  const token = await superToken();
  const id = await newRestaurant(token);
  const restaurantToken = (await restaurantLogin(id)).data.token as string;
  assert.equal((await call('GET', '/auth/me', restaurantToken)).status, 200);
  const usersBefore = await prisma.user.count({ where: { restaurantId: id } });

  assert.equal((await call('POST', `/platform/restaurants/${id}/status`, token, { active: false })).status, 400,
    'sin motivo no se da de baja');

  const off = await call('POST', `/platform/restaurants/${id}/status`, token, { active: false, reason: 'Falta de pago' });
  assert.equal(off.status, 200);
  assert.equal(off.data.restaurant.active, false);
  assert.equal(off.data.restaurant.disabledReason, 'Falta de pago');

  assert.equal((await call('GET', '/auth/me', restaurantToken)).status, 401);
  assert.equal((await call('GET', '/users', restaurantToken)).status, 401);
  const blocked = await restaurantLogin(id);
  assert.equal(blocked.status, 403);
  assert.match(blocked.data.error, /suspendido/);
  // Con la contraseña mal no se revela que está suspendido
  assert.equal((await restaurantLogin(id, 'duenio', 'otra-clave')).status, 401);

  assert.equal(await prisma.user.count({ where: { restaurantId: id } }), usersBefore);
  assert.equal(await prisma.role.count({ where: { restaurantId: id } }), 3);

  const on = await call('POST', `/platform/restaurants/${id}/status`, token, { active: true });
  assert.equal(on.data.restaurant.active, true);
  assert.equal(on.data.restaurant.disabledReason, null);
  assert.equal((await restaurantLogin(id)).status, 200);

  const toggles = await prisma.auditLog.findMany({ where: { restaurantId: id, action: 'platform.restaurant.toggle' } });
  assert.equal(toggles.length, 2);
  assert.equal(toggles.find(t => t.reason)?.reason, 'Falta de pago');
});

test('usuarios: crear con un rol del restaurante, desactivar corta la sesión, contraseña nueva', async () => {
  const token = await superToken();
  const id = await newRestaurant(token);
  const other = await newRestaurant(token, 'Otro local');

  const { data } = await call('GET', `/platform/restaurants/${id}/users`, token);
  const waiterRole = data.roles.find((r: { key: string }) => r.key === 'WAITER');
  const otherRoles = (await call('GET', `/platform/restaurants/${other}/users`, token)).data.roles;

  // Un rol de otro restaurante no sirve
  const wrongRole = await call('POST', `/platform/restaurants/${id}/users`, token, {
    username: 'mozo1', name: 'Mozo', password: 'clave-del-mozo', roleId: otherRoles[0].id,
  });
  assert.equal(wrongRole.status, 400);

  const created = await call('POST', `/platform/restaurants/${id}/users`, token, {
    username: 'mozo1', name: 'Mozo', password: 'clave-del-mozo', roleId: waiterRole.id,
  });
  assert.equal(created.status, 201);
  const userId = created.data.user.id as number;

  const dup = await call('POST', `/platform/restaurants/${id}/users`, token, {
    username: 'mozo1', name: 'Otro', password: 'clave-del-mozo', roleId: waiterRole.id,
  });
  assert.equal(dup.status, 409);

  const mozoToken = (await restaurantLogin(id, 'mozo1', 'clave-del-mozo')).data.token as string;
  assert.equal((await call('POST', `/platform/restaurants/${id}/users/${userId}/status`, token, { active: false })).status, 204);
  assert.equal((await call('GET', '/auth/me', mozoToken)).status, 401);
  assert.equal((await restaurantLogin(id, 'mozo1', 'clave-del-mozo')).status, 401);

  // El usuario es de `id`: desde el otro restaurante no se encuentra
  assert.equal((await call('POST', `/platform/restaurants/${other}/users/${userId}/status`, token, { active: true })).status, 404);

  await call('POST', `/platform/restaurants/${id}/users/${userId}/status`, token, { active: true });
  assert.equal((await call('POST', `/platform/restaurants/${id}/users/${userId}/password`, token, { password: 'corta' })).status, 400);
  assert.equal((await call('POST', `/platform/restaurants/${id}/users/${userId}/password`, token, { password: 'clave-nueva-del-mozo' })).status, 204);
  assert.equal((await restaurantLogin(id, 'mozo1', 'clave-del-mozo')).status, 401);
  assert.equal((await restaurantLogin(id, 'mozo1', 'clave-nueva-del-mozo')).status, 200);

  const actions = (await prisma.auditLog.findMany({ where: { restaurantId: id, entity: 'User' } })).map(a => a.action).sort();
  assert.deepEqual(actions, ['platform.user.create', 'platform.user.password', 'platform.user.toggle', 'platform.user.toggle']);
  const pwLog = await prisma.auditLog.findFirst({ where: { action: 'platform.user.password' } });
  assert.ok(!JSON.stringify(pwLog).includes('clave-nueva-del-mozo'), 'la auditoría no guarda contraseñas');
});

test('editar datos del restaurante: solo cambia lo enviado', async () => {
  const token = await superToken();
  const id = await newRestaurant(token);
  await call('PATCH', `/platform/restaurants/${id}`, token, { phone: '11-5555-0000' });
  const res = await call('PATCH', `/platform/restaurants/${id}`, token, { name: 'La Esquina de Ramos' });
  assert.equal(res.data.restaurant.name, 'La Esquina de Ramos');
  assert.equal(res.data.restaurant.phone, '11-5555-0000');
});

test('el panel no tiene forma de borrar restaurantes ni usuarios', async () => {
  const token = await superToken();
  const id = await newRestaurant(token);
  const userId = (await prisma.user.findFirstOrThrow({ where: { restaurantId: id } })).id;
  assert.equal((await call('DELETE', `/platform/restaurants/${id}`, token)).status, 404);
  assert.equal((await call('DELETE', `/platform/restaurants/${id}/users/${userId}`, token)).status, 404);
  assert.equal(await prisma.restaurant.count(), 1);
});
