// ──────────────────────────────────────────────
// App.tsx — Root component
// Routea por permisos: sin "app.dashboard" → vista móvil; con él → panel.
// ──────────────────────────────────────────────
import { Toaster } from 'sonner';
import { BrandMark } from './components/ui/motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { WaiterMobileView } from './components/WaiterMobileView';
import { ConfirmDialogProvider } from './components/ui/confirm-dialog';
import { ConnectionBanner } from './components/ConnectionBanner';
import { PendingOrders } from './components/PendingOrders';
import { SuperAdminPage } from './pages/SuperAdminPage';

function AuthGate() {
  const { user, loading, can } = useAuth();

  if (loading) {
    return (
      <div className="flex h-[100dvh] items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-muted-foreground">
          <BrandMark animated className="h-14 w-14" />
          <div className="h-1 w-24 overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-full animate-shimmer bg-[linear-gradient(90deg,transparent,#fb6a26,transparent)] bg-[length:200%_100%]" />
          </div>
          <p className="text-sm">Cargando sesión...</p>
        </div>
      </div>
    );
  }

  if (!user) return <LoginPage />;

  return (
    <>
      {/* Aviso visible si se corta la conexión con el servidor (tarea 1.5) */}
      <ConnectionBanner />
      {/* Pedidos guardados sin conexión: se reenvían solos (tarea 1.5) */}
      <PendingOrders />
      {/* Sin acceso al panel (por ejemplo, Mesero): vista móvil de toma de pedidos.
          El resto usa el panel; cada sección se muestra según los permisos del rol. */}
      {can('app.dashboard') ? <DashboardPage /> : <WaiterMobileView />}
    </>
  );
}

/** Panel del super administrador: ruta propia, fuera de la sesión de los restaurantes. */
const IS_SUPERADMIN = window.location.pathname.replace(/\/+$/, '') === '/superadmin';

export default function App() {
  return (
    <AuthProvider>
      <ConfirmDialogProvider>
        {IS_SUPERADMIN ? <SuperAdminPage /> : <AuthGate />}
        <Toaster
          theme="dark"
          position="top-center"
          toastOptions={{
            style: {
              background: 'hsl(20 12% 9% / 0.92)',
              backdropFilter: 'blur(16px)',
              border: '1px solid rgb(255 255 255 / 0.08)',
              borderRadius: '18px',
              color: 'hsl(36 33% 96%)',
              fontFamily: 'inherit',
              boxShadow: '0 20px 40px -16px rgb(0 0 0 / 0.8)',
            },
          }}
        />
      </ConfirmDialogProvider>
    </AuthProvider>
  );
}
