import { misEventos } from "@/integrations/supabase/apiEncargado";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { ErrorPantalla } from "@/components/ErrorPantalla";
import { mensajeError } from "@/lib/errores";
import { toast as sonnerToast } from "sonner";
import { Toaster } from "@/components/ui/toaster";
import { ConfirmHost } from "@/components/ConfirmHost";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider, QueryCache } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
// El layout interno no se descarga en la propuesta pública (F0.7.18).
const cargarLayout = () => import("@/components/Layout/AppLayout");
const AppLayout = lazy(() => cargarLayout().then((m) => ({ default: m.AppLayout })));
// Recorrido #1 · el layout se pide mientras se lee la sesión, no después (salvo en las páginas públicas).
if (typeof window !== "undefined" && !/^\/(compartido|turno|carga|privacidad|auth)/.test(window.location.pathname)) void cargarLayout();
import { ACCESO, hasAnyRole, inicioDeRoles, type UserRole } from "@/types/roles";
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Personal = lazy(() => import("./pages/Personal"));
const PersonalDetalle = lazy(() => import("./pages/PersonalDetalle"));
const AsignacionPersonal = lazy(() => import("./pages/AsignacionPersonal"));
const LiquidacionPage = lazy(() => import("./pages/Liquidacion"));
const ProveedoresPage = lazy(() => import("./pages/Proveedores"));
const ComprasPage = lazy(() => import("./pages/Compras"));
const RecepcionComprasPage = lazy(() => import("./pages/RecepcionCompras"));
const CuentasPorPagarPage = lazy(() => import("./pages/CuentasPorPagar"));
const TurnoPublico = lazy(() => import("./pages/TurnoPublico"));
const PersonalEventoPage = lazy(() => import("./pages/PersonalEvento"));
const Eventos = lazy(() => import("./pages/Eventos"));
const Auth = lazy(() => import("./pages/Auth"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Cotizador = lazy(() => import("./pages/Cotizador"));
const CotizacionesListPage = lazy(() => import("./pages/Cotizaciones"));
const CotizacionEditorPage = lazy(() => import("./pages/CotizacionEditor"));
const VersionEditorWizard = lazy(() => import("./pages/VersionEditorWizard"));
const EventoDetallePage = lazy(() => import("./pages/EventoDetalle"));
const BodegaPage = lazy(() => import("./pages/Bodega"));
const AlistamientoPage = lazy(() => import("./pages/Alistamiento"));
const AlistamientoDiaPage = lazy(() => import("./pages/AlistamientoDia"));
const DevolucionBloquePage = lazy(() => import("./pages/DevolucionBloque"));
const HoyPage = lazy(() => import("./pages/Hoy"));
const ActaPage = lazy(() => import("./pages/Acta"));
const RecetarioPage = lazy(() => import("./pages/Recetario"));
const CocinaProduccionPage = lazy(() => import("./pages/CocinaProduccion"));
const HoyEnCocinaPage = lazy(() => import("./pages/HoyEnCocina"));
const InventarioPage = lazy(() => import("./pages/Inventario"));
const ClientesPage = lazy(() => import("./pages/Clientes"));
const CarteraPage = lazy(() => import("./pages/Cartera"));
const CotizacionPublica = lazy(() => import("./pages/CotizacionPublica"));
const Privacidad = lazy(() => import("./pages/Privacidad"));
const CargaDatos = lazy(() => import("./pages/CargaDatos"));
const CargaEditor = lazy(() => import("./pages/CargaEditor"));
const CatalogosPage = lazy(() => import("./pages/Catalogos"));
const PipelinePage = lazy(() => import("./pages/Pipeline"));
const TransportePage = lazy(() => import("./pages/Transporte"));
const LogisticaPage = lazy(() => import("./pages/Logistica"));
const MiRutaPage = lazy(() => import("./pages/MiRuta"));
const FlujoCajaPage = lazy(() => import("./pages/FlujoCaja"));
const ConciliacionPage = lazy(() => import("./pages/Conciliacion"));
const GerenciaPage = lazy(() => import("./pages/Gerencia"));
const FichaEventoGerenciaPage = lazy(() => import("./pages/FichaEventoGerencia"));
const SaludSistemaPage = lazy(() => import("./pages/SaludSistema"));
// Solo en desarrollo: vista previa de componentes móviles con datos de ejemplo (no existe en producción).
const VistaPreviaMovil = import.meta.env.DEV ? lazy(() => import("./pages/dev/VistaPreviaMovil")) : null;
const EstadoResultadosPage = lazy(() => import("./pages/EstadoResultados"));
const UsuariosPage = lazy(() => import("./pages/Usuarios"));
const AprobacionesPage = lazy(() => import("./pages/Aprobaciones"));
const ParametrosPage = lazy(() => import("./pages/Parametros"));
const ListasPrecioPage = lazy(() => import("./pages/ListasPrecio"));
const SinAcceso = lazy(() => import("./pages/SinAcceso"));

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

function ProtectedRoute({ children, allowedRoles, sinMenu }: { children: React.ReactNode; allowedRoles?: UserRole[]; sinMenu?: boolean }) {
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

  if (allowedRoles && !hasAnyRole(roles, allowedRoles)) {
    return <Navigate to={inicioDeRoles(roles)} replace />;
  }

  // QA3 · "Hoy en cocina" va a pantalla completa en la tableta fija, sin el menú.
  if (sinMenu) return <>{children}</>;
  return <AppLayout>{children}</AppLayout>;
}

/** F0.3.7 · cada rol aterriza en su pantalla al entrar. */
function InicioPorRol() {
  const { user, loading, roles, rolesLoaded } = useAuth();
  // F1.4.1 · el encargado de un evento hoy aterriza en "Mis eventos de hoy".
  const eventosHoy = useQuery({
    queryKey: ["mis-eventos-inicio", user?.id],
    queryFn: () => misEventos().catch(() => []),
    enabled: !!user && rolesLoaded && roles.length > 0,
  });
  if (loading || (user && !rolesLoaded)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-10 w-10 rounded-full bg-muted/70 animate-pulse" />
      </div>
    );
  }
  if (!user) return <Navigate to="/auth" replace />;
  if (roles.length === 0) return <Navigate to="/sin-acceso" replace />;
  if (eventosHoy.isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="h-10 w-10 rounded-full bg-muted/70 animate-pulse" />
      </div>
    );
  }
  if ((eventosHoy.data ?? []).length > 0) return <Navigate to="/hoy" replace />;
  return <Navigate to={inicioDeRoles(roles)} replace />;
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

// QA 21-dic (hallazgo 12): una pantalla que no carga muestra un aviso con "Reintentar", no una página en blanco.
function ConErrorPantalla({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorPantalla clave={pathname}>{children}</ErrorPantalla>;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <ConfirmHost />
      <Sonner />
      <AuthProvider>
        <BrowserRouter>
          <ConErrorPantalla>
          <Suspense
              fallback={
                <div className="flex h-[100dvh] items-center justify-center bg-paper">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-primary" />
                </div>
              }
            >
            <Routes>
            <Route path="/auth" element={<Auth />} />
            <Route path="/compartido/:token" element={<CotizacionPublica />} />
            <Route path="/privacidad" element={<Privacidad />} />
            <Route path="/turno/:token" element={<TurnoPublico />} />
            {VistaPreviaMovil && <Route path="/dev/movil" element={<VistaPreviaMovil />} />}
            {/* Públicas a propósito: se le mandan al cliente para que complete
                su catálogo, y no tiene usuario en la app.
                  /carga         → las plantillas .xlsx para descargar
                  /carga/:token  → el editor que escribe directo a la base
                Lo que autoriza a escribir en el editor es el token, que validan
                por dentro las funciones fn_carga_publica_* (SECURITY DEFINER).
                Ver supabase/migrations/20260823000000_carga_publica.sql. */}
            {/* QA 21-dic: la página de plantillas ya no es pública (la carga inicial terminó). */}
            <Route path="/carga" element={<ProtectedRoute allowedRoles={["admin"]}><CargaDatos /></ProtectedRoute>} />
            <Route path="/carga/:token" element={<CargaEditor />} />
            <Route path="/" element={<InicioPorRol />} />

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
                <ProtectedRoute allowedRoles={ACCESO.personal}>
                  <Personal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cuentas-por-pagar"
              element={
                <ProtectedRoute allowedRoles={ACCESO.cuentasPorPagar}>
                  <CuentasPorPagarPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/compras"
              element={
                <ProtectedRoute allowedRoles={ACCESO.compras}>
                  <ComprasPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/proveedores"
              element={
                <ProtectedRoute allowedRoles={ACCESO.proveedores}>
                  <ProveedoresPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/personal/liquidacion"
              element={
                <ProtectedRoute allowedRoles={ACCESO.personal}>
                  <LiquidacionPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/personal/asignacion"
              element={
                <ProtectedRoute allowedRoles={ACCESO.asignacion}>
                  <AsignacionPersonal />
                </ProtectedRoute>
              }
            />
            <Route
              path="/personal/:id"
              element={
                <ProtectedRoute allowedRoles={ACCESO.personal}>
                  <PersonalDetalle />
                </ProtectedRoute>
              }
            />

            <Route
              path="/eventos"
              element={
                <ProtectedRoute allowedRoles={ACCESO.eventos}>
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
                <ProtectedRoute allowedRoles={ACCESO.cotizacionesVer}>
                  <CotizacionesListPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cotizaciones/nueva"
              element={
                <ProtectedRoute allowedRoles={ACCESO.cotizacionesEditar}>
                  <Cotizador />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cotizaciones/:id"
              element={
                <ProtectedRoute allowedRoles={ACCESO.cotizacionesVer}>
                  <CotizacionEditorPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cotizaciones/:id/editar/:versionId"
              element={
                <ProtectedRoute allowedRoles={ACCESO.cotizacionesEditar}>
                  <VersionEditorWizard />
                </ProtectedRoute>
              }
            />

            {/* Pipeline */}
            <Route
              path="/pipeline"
              element={
                <ProtectedRoute allowedRoles={ACCESO.pipeline}>
                  <PipelinePage />
                </ProtectedRoute>
              }
            />

            {/* Cartera */}
            <Route
              path="/cartera"
              element={
                <ProtectedRoute allowedRoles={ACCESO.cartera}>
                  <CarteraPage />
                </ProtectedRoute>
              }
            />

            {/* Clientes */}
            <Route
              path="/clientes"
              element={
                <ProtectedRoute allowedRoles={ACCESO.clientes}>
                  <ClientesPage />
                </ProtectedRoute>
              }
            />

            {/* Backward-compat redirects */}
            <Route
              path="/aprobaciones"
              element={
                <ProtectedRoute>
                  <AprobacionesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/listas-precio"
              element={
                <ProtectedRoute allowedRoles={ACCESO.listasPrecio}>
                  <ListasPrecioPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/parametros"
              element={
                <ProtectedRoute allowedRoles={ACCESO.parametros}>
                  <ParametrosPage />
                </ProtectedRoute>
              }
            />
            <Route path="/cotizador" element={<Navigate to="/cotizaciones/nueva" replace />} />
            <Route path="/cotizador/nueva" element={<Navigate to="/cotizaciones/nueva" replace />} />
            <Route path="/cotizador/:id" element={<Navigate to="/cotizaciones" replace />} />

            {/* F3.1.3 · Logística de la semana */}
            <Route
              path="/logistica"
              element={
                <ProtectedRoute allowedRoles={ACCESO.logistica}>
                  <LogisticaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/mi-ruta"
              element={
                <ProtectedRoute allowedRoles={ACCESO.miRuta}>
                  <MiRutaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/salud"
              element={
                <ProtectedRoute allowedRoles={ACCESO.salud}>
                  <SaludSistemaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gerencia"
              element={
                <ProtectedRoute allowedRoles={ACCESO.gerenciaFinanciera}>
                  <GerenciaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gerencia/eventos/:id"
              element={
                <ProtectedRoute allowedRoles={ACCESO.gerenciaFinanciera}>
                  <FichaEventoGerenciaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/conciliacion"
              element={
                <ProtectedRoute allowedRoles={ACCESO.conciliacion}>
                  <ConciliacionPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/flujo-caja"
              element={
                <ProtectedRoute allowedRoles={ACCESO.gerenciaFinanciera}>
                  <FlujoCajaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/resultados"
              element={
                <ProtectedRoute allowedRoles={ACCESO.gerenciaFinanciera}>
                  <EstadoResultadosPage />
                </ProtectedRoute>
              }
            />

            {/* Transporte */}
            <Route
              path="/transporte"
              element={
                <ProtectedRoute allowedRoles={ACCESO.transporte}>
                  <TransportePage />
                </ProtectedRoute>
              }
            />

            {/* Bodega / Menaje */}
            <Route
              path="/bodega"
              element={
                <ProtectedRoute allowedRoles={ACCESO.bodega}>
                  <BodegaPage />
                </ProtectedRoute>
              }
            />
            {/* F1.3.7 · conteo en sitio: también el encargado del evento (lo filtra la base) */}
            {/* F1.4.1 · vista del encargado: cualquier rol (filtra la base) */}
            <Route path="/hoy" element={<ProtectedRoute><HoyPage /></ProtectedRoute>} />
            <Route path="/hoy/personal/:eventoId" element={<ProtectedRoute><PersonalEventoPage /></ProtectedRoute>} />
            {/* F1.4.7 · acta de cierre (el permiso lo filtra la base) */}
            <Route path="/acta/:eventoId" element={<ProtectedRoute><ActaPage /></ProtectedRoute>} />
            {/* El menaje solo se cuenta en bodega (2026-12-01): los enlaces viejos van a Mis eventos de hoy. */}
            <Route path="/conteo/*" element={<Navigate to="/hoy" replace />} />
            <Route
              path="/bodega/salida/:fecha"
              element={
                <ProtectedRoute allowedRoles={ACCESO.bodega}>
                  <AlistamientoDiaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/bodega/devolucion"
              element={
                <ProtectedRoute allowedRoles={ACCESO.bodega}>
                  <DevolucionBloquePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/bodega/alistamiento/:id"
              element={
                <ProtectedRoute allowedRoles={ACCESO.bodega}>
                  <AlistamientoPage />
                </ProtectedRoute>
              }
            />

            {/* Recepción de compras en bodega (2026-12-05) */}
            <Route
              path="/recepcion"
              element={
                <ProtectedRoute allowedRoles={ACCESO.recepcionCompras}>
                  <RecepcionComprasPage />
                </ProtectedRoute>
              }
            />

            {/* Inventario de Insumos */}
            <Route
              path="/inventario"
              element={
                <ProtectedRoute allowedRoles={ACCESO.inventarioVer}>
                  <InventarioPage />
                </ProtectedRoute>
              }
            />

            {/* Catálogos — master data, solo admin */}
            <Route
              path="/catalogos"
              element={
                <ProtectedRoute allowedRoles={ACCESO.catalogos}>
                  <CatalogosPage />
                </ProtectedRoute>
              }
            />

            {/* Recetario */}
            <Route
              path="/recetario"
              element={
                <ProtectedRoute allowedRoles={ACCESO.recetario}>
                  <RecetarioPage />
                </ProtectedRoute>
              }
            />

            {/* Cocina — producción del día/semana */}
            <Route
              path="/cocina"
              element={
                <ProtectedRoute allowedRoles={ACCESO.produccion}>
                  <CocinaProduccionPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cocina/hoy"
              element={
                <ProtectedRoute allowedRoles={ACCESO.produccion} sinMenu>
                  <HoyEnCocinaPage />
                </ProtectedRoute>
              }
            />

            {/* Gestión de usuarios — solo admin */}
            <Route
              path="/usuarios"
              element={
                <ProtectedRoute allowedRoles={ACCESO.usuarios}>
                  <UsuariosPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<NotFound />} />
          </Routes>
            </Suspense>
          </ConErrorPantalla>
        </BrowserRouter>
      </AuthProvider>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
