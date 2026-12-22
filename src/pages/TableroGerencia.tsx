import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, RefreshCw, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { EstadoError } from "@/components/EstadoError";
import { indicadoresGerencia, type IndicadoresSemana } from "@/integrations/supabase/apiGerenciaFinanciera";
import { rangoAgenda, sumarDiasISO } from "@/lib/agendaPagos";
import { mensajeError } from "@/lib/errores";
import { contar, formatCOP, formatFecha, formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

const hoyISO = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const pct = (v: number | null | undefined) => (v == null ? "—" : `${formatNumero(v)} %`);

const TIPO_APROBACION: Record<string, string> = {
  condiciones_pago: "Condiciones de pago",
  levantar_bloqueo_despacho: "Levantar bloqueo de despacho",
  credito_sobre_cupo: "Crédito sobre el cupo",
  descuento: "Descuento",
  cambio_tardio: "Cambio tardío",
  override_total: "Cambio del total",
  no_cobrar_faltante: "No cobrar faltante",
  pausar_cobranza: "Pausar cobranza",
  cambio_emisora: "Cambio de empresa emisora",
  aprobar_vencida: "Aprobar cotización vencida",
  reprogramar: "Reprogramar evento congelado",
};
const CAUSA: Record<string, string> = { error_despacho: "error de despacho", calculo_corto: "cálculo corto", pedido_cliente: "pedido del cliente" };

function Numero({ titulo, valor, detalle, antes, mejorSiSube = true, malo }: {
  titulo: string; valor: string; detalle: string; antes?: { actual: number; anterior: number } | null; mejorSiSube?: boolean; malo?: boolean;
}) {
  let variacion: string | null = null;
  let buena = true;
  if (antes && antes.anterior !== 0) {
    const d = ((antes.actual - antes.anterior) / Math.abs(antes.anterior)) * 100;
    variacion = `${d >= 0 ? "▲" : "▼"} ${formatNumero(Math.abs(Math.round(d)))} % vs. semana anterior`;
    buena = mejorSiSube ? d >= 0 : d <= 0;
  }
  return (
    <div className="min-w-0">
      <p className={cn("font-serif text-[24px] leading-none tracking-[-0.02em] tabular-nums md:text-[26px]", malo && "text-destructive")}>{valor}</p>
      <p className="mt-1.5 text-[12.5px] text-foreground">{titulo}</p>
      <p className="mt-0.5 text-[11.5px] text-muted-foreground">{detalle}</p>
      {variacion && <p className={cn("mt-0.5 text-[11.5px]", buena ? "text-muted-foreground" : "text-warning")}>{variacion}</p>}
    </div>
  );
}

function Eficiencia({ e }: { e: IndicadoresSemana["eficiencia"] }) {
  const crt = e.costo_real_vs_teorico;
  const desvio = crt.teorico > 0 ? ((crt.real - crt.teorico) / crt.teorico) * 100 : null;
  const filas: [string, string, boolean?][] = [
    ["Costo real de alimentos vs. receta", crt.eventos ? `${formatCOP(crt.real)} vs. ${formatCOP(crt.teorico)} (${desvio! >= 0 ? "+" : ""}${formatNumero(Math.round(desvio!))} %, ${crt.eventos} eventos)` : "Sin compras registradas", (desvio ?? 0) > 5],
    ["Compras de urgencia", e.compras_urgencia.cantidad ? `${e.compras_urgencia.cantidad} por ${formatCOP(e.compras_urgencia.monto)} · ${Object.entries(e.compras_urgencia.por_causa).map(([k, v]) => `${v} por ${CAUSA[k] ?? k}`).join(", ")}` : "Ninguna", e.compras_urgencia.cantidad > 0],
    ["Errores de despacho (envíos urgentes)", `${e.envios_urgentes.error_despacho} de ${e.envios_urgentes.cantidad} envíos urgentes`, e.envios_urgentes.error_despacho > 0],
    ["Horas extra cobradas vs. pagadas", `${formatCOP(e.horas_extra.cobradas)} vs. ${formatCOP(e.horas_extra.pagadas)}`, e.horas_extra.pagadas > e.horas_extra.cobradas],
    ["Cambios tardíos", e.cambios_tardios.cantidad ? `${e.cambios_tardios.cantidad} en ${e.cambios_tardios.eventos} evento(s) · ${e.cambios_tardios.aprobados} aprobados, ${e.cambios_tardios.rechazados} rechazados` : "Ninguno"],
    ["Entregas a tiempo", e.entregas.total ? `${e.entregas.a_tiempo} de ${e.entregas.total} (${formatNumero(Math.round((e.entregas.a_tiempo / e.entregas.total) * 100))} %)` : "Sin entregas marcadas por los conductores", e.entregas.total > 0 && e.entregas.a_tiempo / e.entregas.total < 0.9],
    ["Vehículos de apoyo", `${e.apoyo.rutas} de ${e.apoyo.de} rutas · ${formatCOP(e.apoyo.costo)}${e.apoyo.sin_contratar ? ` · ${e.apoyo.sin_contratar} sin registrar contratación` : ""}`, e.apoyo.sin_contratar > 0],
  ];
  return (
    <section className="space-y-2">
      <h2 className="text-[15px] font-semibold">Eficiencia · {formatFecha(e.desde)} – {formatFecha(e.hasta)}</h2>
      <div className="divide-y divide-border border-y border-border">
        {filas.map(([k, v, alerta]) => (
          <div key={k} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-2 py-2.5 text-[13px]">
            <span className="text-muted-foreground">{k}</span>
            <span className={cn("text-right", alerta && "text-warning")}>{v}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** F3.4 · tablero de gerencia: cinco números de la semana, alertas, aprobaciones y eficiencia. */
/** `embebido`: dentro de la pantalla de gerencia (pestaña "La semana"), sin su propio encabezado. */
export default function TableroGerenciaPage({ embebido = false }: { embebido?: boolean }) {
  const qc = useQueryClient();
  const [lunes, setLunes] = useState(rangoAgenda("semana", hoyISO()).desde);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["indicadores-gerencia", lunes], queryFn: () => indicadoresGerencia(lunes) });
  const refrescar = useMutation({
    mutationFn: () => indicadoresGerencia(lunes, true),
    onSuccess: (d) => {
      qc.setQueryData(["indicadores-gerencia", lunes], d);
      toast.success("Indicadores recalculados");
    },
    onError: (e) => toast.error("No se pudieron recalcular", { description: mensajeError(e) }),
  });
  const a = data?.actual;
  const p = data?.anterior;
  const comp = (f: (x: IndicadoresSemana) => number) => (a && p ? { actual: f(a), anterior: f(p) } : null);

  return (
    <div className="space-y-6">
      {!embebido && <PageHeader kicker="Gerencia" title="Tablero de gerencia" description="Los cinco números de la semana, las alertas y lo que espera una decisión." />}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Semana anterior" onClick={() => setLunes(sumarDiasISO(lunes, -7))}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="text-center text-[13px] font-medium tabular-nums sm:min-w-52">{formatFecha(lunes)} – {formatFecha(sumarDiasISO(lunes, 6))}</span>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Semana siguiente" onClick={() => setLunes(sumarDiasISO(lunes, 7))}><ChevronRight className="h-4 w-4" /></Button>
        <span className="order-last w-full text-[12px] text-muted-foreground sm:order-none sm:ml-auto sm:w-auto">
          {a?.calculado_at && `Calculado ${new Date(a.calculado_at).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" })} · se actualiza cada hora`}
        </span>
        <Button variant="ghost" size="sm" disabled={refrescar.isPending} onClick={() => refrescar.mutate()}>
          <RefreshCw className={cn("mr-1 h-4 w-4", refrescar.isPending && "animate-spin")} />Actualizar ahora
        </Button>
      </div>

      {error ? (
        <EstadoError titulo="No se pudo cargar el tablero" error={error} onRetry={() => refetch()} />
      ) : isLoading || !a ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-8 gap-y-6 xl:grid-cols-5">
            <Numero titulo="Ventas confirmadas" valor={formatCOP(a.ventas_confirmadas.monto)} detalle={`${contar(a.ventas_confirmadas.cotizaciones, "cotización aceptada", "cotizaciones aceptadas")}`} antes={comp((x) => x.ventas_confirmadas.monto)} />
            <Numero
              titulo="Margen real de eventos cerrados" valor={pct(a.margen_cerrados.pct)}
              detalle={`${a.margen_cerrados.eventos} evento(s) de las últimas 4 semanas · ${formatCOP(a.margen_cerrados.margen)}`}
              malo={a.margen_cerrados.pct != null && a.margen_cerrados.pct < 20}
            />
            <Numero titulo="Cartera vencida" valor={formatCOP(a.cartera_vencida.monto)} detalle={`${a.cartera_vencida.facturas} factura(s) · ${formatCOP(a.cartera_vencida.mas_de_30)} con más de 30 días`} antes={comp((x) => x.cartera_vencida.monto)} mejorSiSube={false} malo={a.cartera_vencida.mas_de_30 > 0} />
            <Numero titulo="Uso de camiones" valor={pct(a.uso_camiones.pct)} detalle={`${formatNumero(a.uso_camiones.horas)} de ${formatNumero(a.uso_camiones.disponibles)} h · ${a.uso_camiones.apoyos} apoyo(s)`} />
            <Numero titulo="Menaje perdido" valor={formatCOP(a.menaje_perdido.perdido_valor)} detalle={`${a.menaje_perdido.perdidos} perdidas · ${a.menaje_perdido.rotos} rotas (${formatCOP(a.menaje_perdido.roto_valor)})`} antes={comp((x) => x.menaje_perdido.perdido_valor)} mejorSiSube={false} />
          </div>

          <div className="grid gap-10 lg:grid-cols-2 [&>*]:min-w-0">
            <section className="space-y-2">
              <h2 className="text-[15px] font-semibold">Alertas</h2>
              {a.alertas.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">Sin alertas esta semana.</p>
              ) : (
                <ul className="space-y-1.5">
                  {a.alertas.map((t) => <li key={t} className="flex gap-2 text-[13px]"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />{t}</li>)}
                </ul>
              )}
              {a.margen_cerrados.bajo_umbral.length > 0 && (
                <p className="text-xs text-muted-foreground">Margen bajo el 20 %: {a.margen_cerrados.bajo_umbral.map((b) => `${b.evento} (${pct(b.pct)})`).join(", ")}</p>
              )}
            </section>
            <section className="space-y-2">
              <h2 className="text-[15px] font-semibold">Aprobaciones pendientes <span className="font-normal tabular-nums text-muted-foreground">{a.aprobaciones.length}</span></h2>
              {a.aprobaciones.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">No hay nada esperando aprobación.</p>
              ) : (
                <div className="divide-y divide-border border-y border-border">
                  {a.aprobaciones.map((x, i) => (
                    <div key={i} className="flex justify-between gap-3 px-2 py-2.5 text-[13px]">
                      <span>{TIPO_APROBACION[x.tipo] ?? x.tipo}<span className="block text-[12px] text-muted-foreground">{x.motivo}</span></span>
                      <span className={cn("shrink-0 tabular-nums", x.dias >= 2 ? "text-warning" : "text-muted-foreground")}>{x.dias === 0 ? "hoy" : `${x.dias} día(s)`}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <Eficiencia e={a.eficiencia} />
          <p className="text-xs text-muted-foreground">
            Ventas: cotizaciones aceptadas en la semana. Margen: eventos cerrados de las últimas 4 semanas, con el mismo cálculo del panel de rentabilidad.
            Cartera vencida: hoy. Uso de camiones: horas de ruta de la flota propia sobre 7 días de jornada. Menaje: conteos de bodega de la semana, a costo de reposición.
            El lunes a las 7 a. m. sale un correo con este resumen a los destinatarios de Parámetros → Finanzas.
          </p>
        </>
      )}
    </div>
  );
}
