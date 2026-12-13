// ──────────────────────────────────────────────
// superadmin.ts — Crea o administra super administradores (panel /superadmin)
//
//   npm run superadmin -- --crear --usuario alex --nombre "Alex"
//   npm run superadmin -- --clave --usuario alex          (contraseña nueva)
//   npm run superadmin -- --desactivar --usuario alex
//   npm run superadmin -- --activar --usuario alex
//   npm run superadmin -- --listar
//
// La contraseña se pide por teclado y no se ve al escribirla (no queda en el
// historial de la consola). Mínimo 12 caracteres. No hay usuarios de demo.
// ──────────────────────────────────────────────
import 'dotenv/config';
import readline from 'node:readline';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const ROUNDS = Number(process.env.BCRYPT_ROUNDS || 10);
const MIN_PASSWORD = 12;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

/** Pide un texto sin mostrarlo en pantalla. */
function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Corré el comando en una consola interactiva para escribir la contraseña.');
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let muted = false;
    out._writeToOutput = (s: string) => { if (!muted) process.stdout.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
    muted = true;
  });
}

async function askNewPassword(): Promise<string> {
  const first = await askHidden(`Contraseña nueva (mínimo ${MIN_PASSWORD} caracteres): `);
  if (first.length < MIN_PASSWORD) throw new Error(`La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`);
  const second = await askHidden('Repetila: ');
  if (first !== second) throw new Error('Las contraseñas no coinciden.');
  return bcrypt.hash(first, ROUNDS);
}

function requireUser(): string {
  const u = arg('usuario')?.trim();
  if (!u) throw new Error('Falta --usuario <nombre>');
  if (!/^[A-Za-z0-9._-]{3,50}$/.test(u)) throw new Error('El usuario: 3 a 50 letras, números, punto, guion o guion bajo.');
  return u;
}

async function main() {
  if (flag('listar')) {
    const admins = await prisma.platformAdmin.findMany({ orderBy: { id: 'asc' } });
    if (!admins.length) console.log('No hay super administradores. Creá uno con --crear.');
    for (const a of admins) {
      console.log(`#${a.id}  ${a.username}  (${a.name})  ${a.active ? 'activo' : 'DESACTIVADO'}  último ingreso: ${a.lastLoginAt?.toISOString() ?? 'nunca'}`);
    }
    return;
  }

  const username = requireUser();
  const existing = await prisma.platformAdmin.findUnique({ where: { username } });

  if (flag('crear')) {
    if (existing) throw new Error(`Ya existe el super administrador "${username}". Para cambiarle la contraseña usá --clave.`);
    const name = arg('nombre')?.trim() || username;
    const password = await askNewPassword();
    await prisma.platformAdmin.create({ data: { username, name, password } });
    console.log(`✅ Super administrador "${username}" creado. Entrá en /superadmin.`);
    return;
  }

  if (!existing) throw new Error(`No existe el super administrador "${username}".`);

  if (flag('clave')) {
    await prisma.platformAdmin.update({ where: { id: existing.id }, data: { password: await askNewPassword() } });
    console.log('✅ Contraseña cambiada.');
  } else if (flag('desactivar') || flag('activar')) {
    const active = flag('activar');
    await prisma.platformAdmin.update({ where: { id: existing.id }, data: { active } });
    console.log(`✅ "${username}" ${active ? 'activado' : 'desactivado (su sesión se corta en el acto)'}.`);
  } else {
    throw new Error('Indicá qué hacer: --crear, --clave, --activar, --desactivar o --listar.');
  }
}

main()
  .catch((e) => { console.error(`❌ ${e instanceof Error ? e.message : e}`); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
