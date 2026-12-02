import { hasAnyRole } from "@/types/roles";
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  Users,
  Mail,
  AlertTriangle,
  DollarSign,
  CheckSquare,
  ArrowUpRight,
  Warehouse,
  CookingPot,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { useAuth } from "@/hooks/useAuth";
import type { UserRole } from "@/types/roles";
import { CronogramaDialog } from "./CronogramaDialog";

type SmartAction = {
  tone: "urgent" | "warning" | "ok";
  label: string;
  description: string;
  icon: LucideIcon;
  onClick: () => void;
};

type QuickAction = {
  label: string;
  description: string;
  icon: LucideIcon;
  onClick: () => void;
  roles: UserRole[];
};

const ADMIN_OR_OPERACIONES: UserRole[] = ["admin", "operaciones"];
const ADMIN_OR_COMERCIAL: UserRole[] = ["admin", "comercial"];
const ADMIN_OR_COCINA: UserRole[] = ["admin", "cocina"];

function userHasAny(roles: UserRole[], allowed: UserRole[]): boolean {
  return hasAnyRole(roles, allowed); // entiende roles heredados y por área
}

export function AccionesRapidas() {
  const { roles } = useAuth();
  const [stats, setStats] = useState({
    eventosSinPersonal: 0,
    pagosPendientes: 0,
    conflictos: 0,
    totalEventosProximos: 0,
  });
  const [isCronogramaDialogOpen, setIsCronogramaDialogOpen] = useState(false);
  const navigate = useNavigate();

  const canSeeOpsStats = userHasAny(roles, ADMIN_OR_OPERACIONES);

  useEffect(() => {
    if (!canSeeOpsStats) return;
    let cancelled = false;
    const cargarEstadisticas = async () => {
      try {
        const { data: eventosSinPersonal } = await supabase
          .from("eventos")
          .select(`id, evento_personal(id)`)
          .neq("estado", "cancelado") // F0.5.8
          .gte("fecha_evento", new Date().toISOString().split("T")[0])
          .lte(
            "fecha_evento",
            new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
          );

        const eventosVacios = eventosSinPersonal?.filter((e) => e.evento_personal.length === 0).length || 0;

        const { data: pagosPendientes } = await supabase
          .from("evento_personal")
          .select("id")
          .eq("estado_pago", "pendiente");

        const { data: eventosProximos } = await supabase
          .from("eventos")
          .select("id")
          .neq("estado", "cancelado") // F0.5.8
          .gte("fecha_evento", new Date().toISOString().split("T")[0]);

        if (cancelled) return;
        setStats({
          eventosSinPersonal: eventosVacios,
          pagosPendientes: pagosPendientes?.length || 0,
          conflictos: 0,
          totalEventosProximos: eventosProximos?.length || 0,
        });
      } catch (error) {
        console.error("Error cargando estadísticas:", error);
      }
    };
    cargarEstadisticas();
    return () => {
      cancelled = true;
    };
  }, [canSeeOpsStats]);

  const smart: SmartAction | null = useMemo(() => {
    if (!canSeeOpsStats) return null;
    if (stats.eventosSinPersonal > 0) {
      return {
        tone: "urgent",
        label: "Asignar personal",
        description: `${stats.eventosSinPersonal} evento${stats.eventosSinPersonal > 1 ? "s" : ""} sin cobertura`,
        icon: AlertTriangle,
        onClick: () => navigate("/eventos"),
      };
    }
    if (stats.pagosPendientes > 0) {
      return {
        tone: "warning",
        label: "Liquidar pagos",
        description: `${stats.pagosPendientes} pendiente${stats.pagosPendientes > 1 ? "s" : ""}`,
        icon: DollarSign,
        onClick: () => navigate("/personal"),
      };
    }
    return {
      tone: "ok",
      label: "Todo en orden",
      description: "Sin pendientes inmediatos",
      icon: CheckSquare,
      onClick: () => navigate("/eventos"),
    };
  }, [canSeeOpsStats, stats, navigate]);

  const allActions: QuickAction[] = useMemo(
    () => [
      {
        label: "Nueva cotización",
        description: "Iniciar el flujo de un servicio nuevo",
        icon: Plus,
        onClick: () => navigate("/cotizaciones/nueva"),
        roles: ADMIN_OR_COMERCIAL,
      },
      {
        label: "Agregar empleado",
        description: "Registrar nuevo personal",
        icon: Users,
        onClick: () => navigate("/personal"),
        roles: ADMIN_OR_OPERACIONES,
      },
      {
        label: "Enviar cronogramas",
        description: "Notificar horarios al equipo",
        icon: Mail,
        onClick: () => setIsCronogramaDialogOpen(true),
        roles: ADMIN_OR_OPERACIONES,
      },
      {
        label: "Abrir inventario",
        description: "Movimientos y stock de insumos",
        icon: Warehouse,
        onClick: () => navigate("/inventario"),
        roles: ADMIN_OR_COCINA,
      },
      {
        label: "Abrir recetario",
        description: "Platos e ingredientes",
        icon: CookingPot,
        onClick: () => navigate("/recetario"),
        roles: ADMIN_OR_COCINA,
      },
    ],
    [navigate]
  );

  const quickActions = useMemo(
    () => allActions.filter((a) => userHasAny(roles, a.roles)),
    [allActions, roles]
  );

  return (
    <div>
      <h2 className="text-[16px] font-medium tracking-tight text-foreground">Atajos</h2>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">Herramientas del día</p>

      <div className="mt-4 space-y-6">
        {canSeeOpsStats && (
          <KPIFila>
            <KPI kicker="Eventos próximos" value={stats.totalEventosProximos} />
            <KPI
              kicker="Sin personal (7 días)"
              value={stats.eventosSinPersonal}
              tone={stats.eventosSinPersonal > 0 ? "destructive" : "neutral"}
            />
          </KPIFila>
        )}

        <ul className="border-t border-border">
          {smart && (
            <li>
              <button
                onClick={smart.onClick}
                className="group flex w-full items-center gap-3 border-b border-border px-1 py-3 text-left transition-colors hover:bg-muted/40"
              >
                <span className="min-w-0 flex-1">
                  <EstadoPunto tono={SMART_TONO[smart.tone]} className="text-[13px] font-medium">
                    {smart.label}
                  </EstadoPunto>
                  <span className="block pl-3 text-[12px] text-muted-foreground">{smart.description}</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
              </button>
            </li>
          )}
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <li key={action.label}>
                <button
                  onClick={action.onClick}
                  className="group flex w-full items-center gap-3 border-b border-border px-1 py-3 text-left transition-colors hover:bg-muted/40"
                >
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-foreground">{action.label}</span>
                    <span className="block truncate text-[12px] text-muted-foreground">{action.description}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/60 transition-colors group-hover:text-foreground" />
                </button>
              </li>
            );
          })}
        </ul>

        {quickActions.length === 0 && (
          <p className="text-[12px] text-muted-foreground">Sin atajos disponibles para este rol.</p>
        )}
      </div>

      <CronogramaDialog isOpen={isCronogramaDialogOpen} onClose={() => setIsCronogramaDialogOpen(false)} />
    </div>
  );
}

const SMART_TONO: Record<SmartAction["tone"], TonoEstado> = {
  urgent: "destructive",
  warning: "warning",
  ok: "primary",
};
