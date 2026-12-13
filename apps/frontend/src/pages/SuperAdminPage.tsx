// ──────────────────────────────────────────────
// SuperAdminPage.tsx — Panel del super administrador (/superadmin)
// Restaurantes de esta instalación: alta (ID + primer Administrador), datos,
// usuarios y baja/reactivación del acceso. Nunca borra datos.
// ──────────────────────────────────────────────
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  Building2, KeyRound, Loader2, LogOut, Pencil, Plus, Power, RefreshCw, ShieldCheck, Store, UserPlus, Users,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { BrandMark, PageHeader } from '../components/ui/motion';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { ApiError } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { cn } from '../lib/utils';
import {
  PLATFORM_SESSION_EXPIRED, platformApi, platformToken,
  type PlatformAdmin, type PlatformRestaurant, type PlatformRole, type PlatformUser,
} from '../lib/platform-api';

const errMsg = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export function SuperAdminPage() {
  const [admin, setAdmin] = useState<PlatformAdmin | null>(null);
  const [checking, setChecking] = useState(() => !!platformToken.get());

  useEffect(() => {
    if (!platformToken.get()) return;
    platformApi.me()
      .then(r => setAdmin(r.admin))
      .catch(() => platformToken.clear())
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    const onExpired = () => { setAdmin(null); toast.error('La sesión del panel venció. Volvé a entrar.'); };
    window.addEventListener(PLATFORM_SESSION_EXPIRED, onExpired);
    return () => window.removeEventListener(PLATFORM_SESSION_EXPIRED, onExpired);
  }, []);

  if (checking) {
    return <div className="flex h-[100dvh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!admin) return <PlatformLogin onLogin={setAdmin} />;
  return <PlatformPanel admin={admin} onLogout={() => { platformToken.clear(); setAdmin(null); }} />;
}

// ── Login ──

function PlatformLogin({ onLogin }: { onLogin: (a: PlatformAdmin) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { admin, token } = await platformApi.login(username.trim(), password);
      platformToken.set(token);
      onLogin(admin);
    } catch (err) {
      setError(errMsg(err, 'No se pudo iniciar sesión.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-white/[0.03] p-7">
        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-400">RestOS</p>
            <h1 className="font-display text-xl font-bold">Super administrador</h1>
          </div>
        </div>
        <Field label="Usuario" id="pa-user">
          <Input id="pa-user" autoComplete="username" value={username} onChange={e => setUsername(e.target.value)} disabled={busy} autoFocus />
        </Field>
        <Field label="Contraseña" id="pa-pass">
          <Input id="pa-pass" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy} />
        </Field>
        {error && <p className="rounded-xl bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !username.trim() || !password}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Entrar
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          ¿Sos usuario de un restaurante? <a href="/" className="text-brand-400 hover:underline">Entrá acá</a>
        </p>
      </form>
    </div>
  );
}

// ── Panel ──

function PlatformPanel({ admin, onLogout }: { admin: PlatformAdmin; onLogout: () => void }) {
  const [restaurants, setRestaurants] = useState<PlatformRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<PlatformRestaurant | null>(null);
  const [suspending, setSuspending] = useState<PlatformRestaurant | null>(null);
  const [usersOf, setUsersOf] = useState<PlatformRestaurant | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRestaurants((await platformApi.restaurants()).restaurants);
    } catch (err) {
      toast.error(errMsg(err, 'No se pudieron cargar los restaurantes'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const weekAgo = Date.now() - 7 * 24 * 3600_000;
    return {
      total: restaurants.length,
      active: restaurants.filter(r => r.active).length,
      suspended: restaurants.filter(r => !r.active).length,
      selling: restaurants.filter(r => r.active && r.lastSaleAt && new Date(r.lastSaleAt).getTime() >= weekAgo).length,
    };
  }, [restaurants]);

  async function reactivate(r: PlatformRestaurant) {
    try {
      await platformApi.setRestaurantStatus(r.id, true);
      toast.success(`"${r.name}" vuelve a tener acceso`);
      load();
    } catch (err) {
      toast.error(errMsg(err, 'No se pudo reactivar'));
    }
  }

  return (
    <div className="mx-auto min-h-[100dvh] max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandMark className="h-9 w-9" />
          <span className="text-sm text-muted-foreground">Super administrador · <span className="text-foreground">{admin.name}</span></span>
        </div>
        <Button variant="ghost" size="sm" onClick={onLogout}><LogOut className="h-4 w-4" /> Salir</Button>
      </div>

      <PageHeader
        eyebrow="Plataforma"
        title="Restaurantes"
        description="Los restaurantes de esta instalación. Dar de baja bloquea el acceso sin borrar datos."
        actions={<>
          <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /> Actualizar</Button>
          <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> Nuevo restaurante</Button>
        </>}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Restaurantes" value={stats.total} />
        <Stat label="Con acceso" value={stats.active} tone="text-emerald-300" />
        <Stat label="Vendieron esta semana" value={stats.selling} tone="text-brand-300" />
        <Stat label="Dados de baja" value={stats.suspended} tone={stats.suspended ? 'text-rose-300' : undefined} />
      </div>

      {loading && !restaurants.length ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !restaurants.length ? (
        <div className="rounded-3xl border border-dashed border-white/10 p-10 text-center text-muted-foreground">
          <Store className="mx-auto mb-3 h-8 w-8" />
          Todavía no hay restaurantes. Creá el primero con "Nuevo restaurante".
        </div>
      ) : (
        <div className="grid gap-3">
          {restaurants.map(r => (
            <div key={r.id} className={cn(
              'flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center',
              r.active ? 'border-white/10 bg-white/[0.03]' : 'border-rose-500/30 bg-rose-500/[0.04]',
            )}>
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-white/[0.06]">
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">ID</span>
                <span className="font-display text-xl font-bold tabular-nums">{r.id}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate font-semibold">{r.name}</h3>
                  <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium',
                    r.active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300')}>
                    {r.active ? 'Con acceso' : 'Dado de baja'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {r.activeUserCount}/{r.userCount} usuarios activos · {r.salesLast7Days} ventas en 7 días ·
                  última venta {r.lastSaleAt ? formatDateTime(r.lastSaleAt) : 'nunca'} · alta {formatDateTime(r.createdAt)}
                </p>
                {!r.active && r.disabledReason && (
                  <p className="mt-1 text-xs text-rose-300">Baja {formatDateTime(r.disabledAt)}: {r.disabledReason}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setUsersOf(r)}><Users className="h-4 w-4" /> Usuarios</Button>
                <Button variant="outline" size="sm" onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /> Datos</Button>
                {r.active ? (
                  <Button variant="ghost" size="sm" className="text-rose-300" onClick={() => setSuspending(r)}>
                    <Power className="h-4 w-4" /> Dar de baja
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" className="text-emerald-300" onClick={() => reactivate(r)}>
                    <Power className="h-4 w-4" /> Reactivar
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <NewRestaurantDialog open={creating} onClose={() => setCreating(false)} onCreated={load} />
      <EditRestaurantDialog restaurant={editing} onClose={() => setEditing(null)} onSaved={load} />
      <SuspendDialog restaurant={suspending} onClose={() => setSuspending(null)} onDone={load} />
      <UsersDialog restaurant={usersOf} onClose={() => { setUsersOf(null); load(); }} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-display text-2xl font-bold tabular-nums', tone)}>{value}</p>
    </div>
  );
}

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

// ── Alta de restaurante ──

const emptyNew = { name: '', phone: '', address: '', email: '', adminName: '', adminUser: 'admin', adminPass: '' };

function NewRestaurantDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [f, setF] = useState(emptyNew);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: number; name: string; username: string } | null>(null);
  const set = (k: keyof typeof emptyNew) => (e: { target: { value: string } }) => setF(prev => ({ ...prev, [k]: e.target.value }));

  function close() {
    setF(emptyNew);
    setDone(null);
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await platformApi.createRestaurant({
        name: f.name.trim(), phone: f.phone.trim() || null, address: f.address.trim() || null, email: f.email.trim() || null,
        admin: { name: f.adminName.trim(), username: f.adminUser.trim(), password: f.adminPass },
      });
      setDone({ id: res.restaurant.id, name: res.restaurant.name, username: res.admin.username });
      onCreated();
    } catch (err) {
      toast.error(errMsg(err, 'No se pudo crear el restaurante'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) close(); }}>
      <DialogContent className="max-w-xl">
        {done ? (
          <>
            <DialogHeader>
              <DialogTitle>Restaurante creado</DialogTitle>
              <DialogDescription>Pasale estos datos al cliente para el primer ingreso.</DialogDescription>
            </DialogHeader>
            <div className="space-y-2 rounded-2xl bg-white/[0.04] p-4 text-sm">
              <p><span className="text-muted-foreground">Restaurante:</span> {done.name}</p>
              <p><span className="text-muted-foreground">ID de restaurante:</span> <span className="font-display text-2xl font-bold">{done.id}</span></p>
              <p><span className="text-muted-foreground">Usuario:</span> {done.username}</p>
              <p><span className="text-muted-foreground">Contraseña:</span> la que escribiste (no se puede volver a ver)</p>
            </div>
            <DialogFooter><Button onClick={close}>Listo</Button></DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><Building2 className="h-5 w-5" /> Nuevo restaurante</DialogTitle>
              <DialogDescription>Se crea con un ID nuevo, los roles Administrador, Mesero y Cajero, y su primer Administrador.</DialogDescription>
            </DialogHeader>
            <Field label="Nombre del restaurante" id="nr-name">
              <Input id="nr-name" value={f.name} onChange={set('name')} required minLength={2} maxLength={120} autoFocus />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Teléfono (opcional)" id="nr-phone"><Input id="nr-phone" value={f.phone} onChange={set('phone')} maxLength={40} /></Field>
              <Field label="Email (opcional)" id="nr-email"><Input id="nr-email" type="email" value={f.email} onChange={set('email')} /></Field>
            </div>
            <Field label="Dirección (opcional)" id="nr-address"><Input id="nr-address" value={f.address} onChange={set('address')} maxLength={191} /></Field>
            <div className="rounded-2xl border border-white/10 p-4">
              <p className="mb-3 text-sm font-medium">Primer Administrador</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nombre" id="nr-aname"><Input id="nr-aname" value={f.adminName} onChange={set('adminName')} required maxLength={120} /></Field>
                <Field label="Usuario" id="nr-auser" hint="Letras, números, punto o guion">
                  <Input id="nr-auser" value={f.adminUser} onChange={set('adminUser')} required minLength={3} maxLength={50} pattern="[A-Za-z0-9._\-]+" autoComplete="off" />
                </Field>
              </div>
              <div className="mt-3">
                <Field label="Contraseña" id="nr-apass" hint="Mínimo 8 caracteres. El cliente después la puede cambiar.">
                  <Input id="nr-apass" type="password" value={f.adminPass} onChange={set('adminPass')} required minLength={8} autoComplete="new-password" />
                </Field>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Crear restaurante</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Datos del restaurante ──

function EditRestaurantDialog({ restaurant, onClose, onSaved }: {
  restaurant: PlatformRestaurant | null; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({ name: '', phone: '', address: '', email: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (restaurant) setF({ name: restaurant.name, phone: restaurant.phone ?? '', address: restaurant.address ?? '', email: restaurant.email ?? '' });
  }, [restaurant]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(prev => ({ ...prev, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!restaurant) return;
    setBusy(true);
    try {
      await platformApi.updateRestaurant(restaurant.id, {
        name: f.name.trim(), phone: f.phone.trim() || null, address: f.address.trim() || null, email: f.email.trim() || null,
      });
      toast.success('Datos guardados');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errMsg(err, 'No se pudieron guardar los datos'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!restaurant} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Datos del restaurante #{restaurant?.id}</DialogTitle>
          </DialogHeader>
          <Field label="Nombre" id="er-name"><Input id="er-name" value={f.name} onChange={set('name')} required minLength={2} maxLength={120} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Teléfono" id="er-phone"><Input id="er-phone" value={f.phone} onChange={set('phone')} maxLength={40} /></Field>
            <Field label="Email" id="er-email"><Input id="er-email" type="email" value={f.email} onChange={set('email')} /></Field>
          </div>
          <Field label="Dirección" id="er-address"><Input id="er-address" value={f.address} onChange={set('address')} maxLength={191} /></Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Baja ──

function SuspendDialog({ restaurant, onClose, onDone }: { restaurant: PlatformRestaurant | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setReason(''); }, [restaurant]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!restaurant) return;
    setBusy(true);
    try {
      await platformApi.setRestaurantStatus(restaurant.id, false, reason.trim());
      toast.success(`"${restaurant.name}" quedó sin acceso`);
      onDone();
      onClose();
    } catch (err) {
      toast.error(errMsg(err, 'No se pudo dar de baja'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!restaurant} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Dar de baja "{restaurant?.name}"</DialogTitle>
            <DialogDescription>
              Nadie del restaurante va a poder entrar, y las sesiones abiertas se cierran ahora mismo
              (también la de los mozos en servicio). No se borra ningún dato: lo podés reactivar cuando quieras.
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo" id="sd-reason">
            <Textarea id="sd-reason" value={reason} onChange={e => setReason(e.target.value)} required maxLength={500} placeholder="Ej.: falta de pago, cierre del local" autoFocus />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" variant="destructive" disabled={busy || !reason.trim()}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Dar de baja
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Usuarios del restaurante ──

const emptyUser = { name: '', username: '', password: '', roleId: '' };

function UsersDialog({ restaurant, onClose }: { restaurant: PlatformRestaurant | null; onClose: () => void }) {
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [roles, setRoles] = useState<PlatformRole[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nu, setNu] = useState(emptyUser);
  const [busy, setBusy] = useState(false);
  const [pwFor, setPwFor] = useState<PlatformUser | null>(null);
  const [newPw, setNewPw] = useState('');

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await platformApi.users(id);
      setUsers(res.users);
      setRoles(res.roles);
    } catch (err) {
      toast.error(errMsg(err, 'No se pudieron cargar los usuarios'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setAdding(false); setNu(emptyUser); setPwFor(null); setNewPw('');
    if (restaurant) load(restaurant.id);
  }, [restaurant, load]);

  async function toggle(u: PlatformUser) {
    if (!restaurant) return;
    try {
      await platformApi.setUserStatus(restaurant.id, u.id, !u.active);
      toast.success(u.active ? `${u.name} ya no puede entrar` : `${u.name} vuelve a tener acceso`);
      load(restaurant.id);
    } catch (err) {
      toast.error(errMsg(err, 'No se pudo cambiar el usuario'));
    }
  }

  async function createUser(e: FormEvent) {
    e.preventDefault();
    if (!restaurant) return;
    setBusy(true);
    try {
      await platformApi.createUser(restaurant.id, {
        name: nu.name.trim(), username: nu.username.trim(), password: nu.password, roleId: Number(nu.roleId),
      });
      toast.success('Usuario creado');
      setNu(emptyUser);
      setAdding(false);
      load(restaurant.id);
    } catch (err) {
      toast.error(errMsg(err, 'No se pudo crear el usuario'));
    } finally {
      setBusy(false);
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    if (!restaurant || !pwFor) return;
    setBusy(true);
    try {
      await platformApi.setUserPassword(restaurant.id, pwFor.id, newPw);
      toast.success(`Contraseña de ${pwFor.name} cambiada`);
      setPwFor(null);
      setNewPw('');
    } catch (err) {
      toast.error(errMsg(err, 'No se pudo cambiar la contraseña'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!restaurant} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Usuarios de "{restaurant?.name}" (ID {restaurant?.id})</DialogTitle>
          <DialogDescription>Para que alguien no pueda entrar más, desactivalo: se le cierra la sesión en el acto.</DialogDescription>
        </DialogHeader>

        {loading && !users.length ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="divide-y divide-white/5 rounded-2xl border border-white/10">
            {users.map(u => (
              <div key={u.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className={cn('text-sm font-medium', !u.active && 'text-muted-foreground line-through')}>{u.name}</p>
                  <p className="text-xs text-muted-foreground">{u.username} · {u.roleName ?? 'sin rol'}{!u.active && ' · desactivado'}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => { setPwFor(u); setNewPw(''); }}><KeyRound className="h-4 w-4" /> Contraseña</Button>
                <Button variant="outline" size="sm" className={u.active ? 'text-rose-300' : 'text-emerald-300'} onClick={() => toggle(u)}>
                  {u.active ? 'Desactivar' : 'Activar'}
                </Button>
              </div>
            ))}
            {!users.length && <p className="p-4 text-sm text-muted-foreground">Sin usuarios.</p>}
          </div>
        )}

        {pwFor && (
          <form onSubmit={savePassword} className="space-y-3 rounded-2xl border border-white/10 p-4">
            <p className="text-sm font-medium">Contraseña nueva para {pwFor.name}</p>
            <Input type="password" value={newPw} onChange={e => setNewPw(e.target.value)} minLength={8} required autoComplete="new-password" placeholder="Mínimo 8 caracteres" autoFocus />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setPwFor(null)}>Cancelar</Button>
              <Button type="submit" size="sm" disabled={busy || newPw.length < 8}>Guardar contraseña</Button>
            </div>
          </form>
        )}

        {adding ? (
          <form onSubmit={createUser} className="space-y-3 rounded-2xl border border-white/10 p-4">
            <p className="text-sm font-medium">Usuario nuevo</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre" id="nu-name"><Input id="nu-name" value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} required maxLength={120} autoFocus /></Field>
              <Field label="Usuario" id="nu-user">
                <Input id="nu-user" value={nu.username} onChange={e => setNu({ ...nu, username: e.target.value })} required minLength={3} maxLength={50} pattern="[A-Za-z0-9._\-]+" autoComplete="off" />
              </Field>
              <Field label="Contraseña" id="nu-pass">
                <Input id="nu-pass" type="password" value={nu.password} onChange={e => setNu({ ...nu, password: e.target.value })} required minLength={8} autoComplete="new-password" />
              </Field>
              <Field label="Rol" id="nu-role">
                <Select id="nu-role" value={nu.roleId} onChange={e => setNu({ ...nu, roleId: e.target.value })} required>
                  <option value="">Elegí un rol</option>
                  {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancelar</Button>
              <Button type="submit" size="sm" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Crear usuario</Button>
            </div>
          </form>
        ) : (
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Nuevo usuario</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
