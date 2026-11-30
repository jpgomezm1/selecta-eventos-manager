import { mensajeError } from "@/lib/errores";
import { toast as sonnerToast } from "sonner";
import { Toaster } from "@/components/ui/toaster";
import { ConfirmHost } from "@/components/ConfirmHost";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider, QueryCache } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { AppLayout } from "@/components/Layout/AppLayout";
import type { UserRole } from "@/types/roles";
import Dashboard from "./pages/Dashboard";
import Personal from "./pages/Personal";
import PersonalDetalle from "./pages/PersonalDetalle";
import Eventos from "./pages/Eventos";
import Auth from "./pages/Auth";
import NotFound from "./pages/NotFound";
import Cotizador from "./pages/Cotizador";
import CotizacionesListPage from "./pages/Cotizaciones";
import CotizacionEditorPage from "./pages/CotizacionEditor";
import VersionEditorWizard from "./pages/VersionEditorWizard";
import EventoDetallePage from "./pages/EventoDetalle";
import BodegaPage from "./pages/Bodega"; // ⬅️ NUEVO
import RecetarioPage from "./pages/Recetario";
import CocinaProduccionPage from "./pages/CocinaProduccion";
import InventarioPage from "./pages/Inventario";
import ClientesPage from "./pages/Clientes";
import CarteraPage from "./pages/Cartera";
import CotizacionPublica from "./pages/CotizacionPublica";
import CargaDatos from "./pages/CargaDatos";
import CargaEditor from "./pages/CargaEditor";
import CatalogosPage from "./pages/Catalogos";
import PipelinePage from "./pages/Pipeline";
import TransportePage from "./pages/Transporte";
import UsuariosPage from "./pages/Usuarios";
import SinAcceso from "./pages/SinAcceso";

// F0.7.20 · 30 s de datos frescos: navegar entre pantallas no recarga todo.
// Al volver a la ventana sí se recarga lo viejo (varias personas editan a la vez),
// y las mutaciones siguen invalidando lo que cambian.
// F0.7.10 · red global: si una carga inicial falla, se avisa con "Reintentar"
// en lugar de mostrar una lista vacía como si no hubiera datos.
const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000 } },
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.state.data !== undefined) return; // ya hay datos en pantalla
      sonnerToast.error("No se pudieron cargar los datos", {
        id: "error-de-carga", // varios fallos juntos = un solo aviso
        description: mensajeError(error),
        action: {
          label: "Reintentar",
          onClick: () => queryClient.refetchQueries({ type: "active", predicate: (q) => q.state.status === "error" }),
        },
      });
    },
  }),
});

function ProtectedRoute({ children, allowedRoles }: { children: React.ReactNode; allowedRoles?: UserRole[] }) {
  const { user, loading, roles, rolesLoaded } = useAuth();
  const location = useLocation();

  if (loading || (user && !rolesLoaded)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-10 w-10 rounded-full bg-muted/70 animate-pulse" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (rolesLoaded && roles.length === 0 && location.pathname !== "/sin-acceso") {
    return <Navigate to="/sin-acceso" replace />;
  }

  if (allowedRoles && !roles.some((r) => allowedRoles.includes(r))) {
    return <Navigate to="/panorama" replace />;
  }

  return <AppLayout>{children}</AppLayout>;
}

function AuthOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-10 w-10 rounded-full bg-muted/70 animate-pulse" />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/auth" replace />;
  }
  return <>{children}</>;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <ConfirmHost />
      <Sonner />
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/auth" element={<Auth />} />
            <Route path="/compartido/:token" element={<CotizacionPublica />} />
            {/* Públicas a propósito: se le mandan al cliente para que complete
                su catálogo, y no tiene usuario en la app.
                  /carga         → las plantillas .xlsx para descargar
                  /carga/:token  → el editor que escribe directo a la base
                Lo que autoriza a escribir en el editor es el token, que validan
                por dentro las funciones fn_carga_publica_* (SECURITY DEFINER).
                Ver supabase/migrations/20260823000000_carga_publica.sql. */}
            <Route path="/carga" element={<CargaDatos />} />
            <Route path="/carga/:token" element={<CargaEditor />} />
            <Route path="/" element={<Navigate to="/panorama" replace />} />

            {/* Pantalla cuando el usuario está logueado pero no tiene rol asignado */}
            <Route
              path="/sin-acceso"
              element={
                <AuthOnlyRoute>
                  <SinAcceso />
                </AuthOnlyRoute>
              }
            />

            <Route
              path="/panorama"
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              }
            />

            <Route
              path="/personal"
              element={
                <ProtectedRoute allowedRoles={["admin", "operaciones"]}>
                  <Personal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/personal/:id"
              element={
                <ProtectedRoute allowedRoles={["admin", "operaciones"]}>
                  <PersonalDetalle />
                </ProtectedRoute>
              }
            />

            <Route
              path="/eventos"
              element={
                <ProtectedRoute>
                  <Eventos />
                </ProtectedRoute>
              }
            />
            <Route
              path="/eventos/:id"
              element={
                <ProtectedRoute>
                  <EventoDetallePage />
                </ProtectedRoute>
              }
            />

            {/* Cotizaciones */}
            <Route
              path="/cotizaciones"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial", "operaciones"]}>
                  <CotizacionesListPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cotizaciones/nueva"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial"]}>
                  <Cotizador />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cotizaciones/:id"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial", "operaciones"]}>
                  <CotizacionEditorPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cotizaciones/:id/editar/:versionId"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial"]}>
                  <VersionEditorWizard />
                </ProtectedRoute>
              }
            />

            {/* Pipeline */}
            <Route
              path="/pipeline"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial"]}>
                  <PipelinePage />
                </ProtectedRoute>
              }
            />

            {/* Cartera */}
            <Route
              path="/cartera"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial"]}>
                  <CarteraPage />
                </ProtectedRoute>
              }
            />

            {/* Clientes */}
            <Route
              path="/clientes"
              element={
                <ProtectedRoute allowedRoles={["admin", "comercial"]}>
                  <ClientesPage />
                </ProtectedRoute>
              }
            />

            {/* Backward-compat redirects */}
            <Route path="/cotizador" element={<Navigate to="/cotizaciones/nueva" replace />} />
            <Route path="/cotizador/nueva" element={<Navigate to="/cotizaciones/nueva" replace />} />
            <Route path="/cotizador/:id" element={<Navigate to="/cotizaciones" replace />} />

            {/* Transporte */}
            <Route
              path="/transporte"
              element={
                <ProtectedRoute allowedRoles={["admin", "operaciones"]}>
                  <TransportePage />
                </ProtectedRoute>
              }
            />

            {/* Bodega / Menaje */}
            <Route
              path="/bodega"
              element={
                <ProtectedRoute allowedRoles={["admin", "operaciones"]}>
                  <BodegaPage />
                </ProtectedRoute>
              }
            />

            {/* Inventario de Insumos */}
            <Route
              path="/inventario"
              element={
                <ProtectedRoute allowedRoles={["admin", "cocina"]}>
                  <InventarioPage />
                </ProtectedRoute>
              }
            />

            {/* Catálogos — master data, solo admin */}
            <Route
              path="/catalogos"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <CatalogosPage />
                </ProtectedRoute>
              }
            />

            {/* Recetario */}
            <Route
              path="/recetario"
              element={
                <ProtectedRoute allowedRoles={["admin", "cocina"]}>
                  <RecetarioPage />
                </ProtectedRoute>
              }
            />

            {/* Cocina — producción del día/semana */}
            <Route
              path="/cocina"
              element={
                <ProtectedRoute allowedRoles={["admin", "cocina"]}>
                  <CocinaProduccionPage />
                </ProtectedRoute>
              }
            />

            {/* Gestión de usuarios — solo admin */}
            <Route
              path="/usuarios"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <UsuariosPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
