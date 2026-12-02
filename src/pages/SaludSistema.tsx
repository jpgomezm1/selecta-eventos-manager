import { useQuery } from "@tanstack/react-query";
import { PageHeader, KPI } from "@/components/Layout/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EstadoError } from "@/components/EstadoError";
import { saludSistema } from "@/integrations/supabase/apiSalud";
import { formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

const cuando = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" }) : "—";

const NOMBRE_PROCESO: Record<string, string> = {
  "congelar-eventos": "Congelar eventos próximos",
  "enviar-cobranza": "Enviar correos de cobranza",
  "generar-cobranza": "Generar correos de cobranza",
  "revisar-cuotas": "Revisar cuotas vencidas",
  "sync-facturas-correo": "Leer facturas del correo",
  "sync-soportes-pago": "Leer soportes de pago del correo",
  generar_tramos_proximos: "Generar tramos de transporte",
  "refrescar-indicadores": "Refrescar indicadores de gerencia",
  "reporte-gerencia": "Reporte de gerencia del lunes",
  "limpieza-registros": "Limpieza de registros",
  "revisar-salud": "Revisar la salud del sistema",
};

/** T.2 · salud del sistema (administración). */
export default function SaludSistemaPage() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["salud-sistema"], queryFn: saludSistema, refetchInterval: 60_000 });

  return (
    <div className="space-y-6">
      <PageHeader kicker="Sistema" title="Salud del sistema" description="Procesos automáticos, funciones, uso de APIs y errores que ven los usuarios." />
      {error ? (
        <EstadoError titulo="No se pudo cargar la salud del sistema" error={error} onRetry={() => refetch()} />
      ) : isLoading || !data ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-x-8 gap-y-6 border-y border-border py-6 md:grid-cols-4">
            <KPI kicker="Procesos con fallas (24 h)" value={String(data.procesos.filter((p) => p.fallas_24h > 0).length)} tone={data.procesos.some((p) => p.fallas_24h > 0) ? "destructive" : "neutral"} />
            <KPI kicker="Funciones con error (6 h)" value={`${data.funciones.errores_6h} de ${data.funciones.respuestas_6h}`} tone={data.funciones.errores_6h ? "destructive" : "neutral"} />
            {data.apis_hoy.map((a) => (
              <KPI
                key={a.api}
                kicker={`${a.api === "anthropic" ? "Anthropic" : "Google Maps"} hoy${a.tope ? ` · tope ${formatNumero(a.tope)}` : " · sin tope"}`}
                value={formatNumero(a.llamadas)}
                tone={a.rechazadas > 0 || (a.tope > 0 && a.llamadas >= a.tope * 0.8) ? "destructive" : "neutral"}
              />
            ))}
          </div>

          <section className="space-y-2">
            <h2 className="text-sm font-medium">Procesos automáticos</h2>
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Proceso</th>
                    <th className="px-4 py-2 font-medium">Última corrida</th>
                    <th className="px-4 py-2 text-right font-medium">Corridas 24 h</th>
                    <th className="px-4 py-2 text-right font-medium">Fallas 24 h</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.procesos.map((p) => (
                    <tr key={p.nombre}>
                      <td className="px-4 py-2">
                        {NOMBRE_PROCESO[p.nombre] ?? p.nombre}
                        <span className="block font-mono text-xs text-muted-foreground">{p.horario}{p.activo ? "" : " · pausado"}</span>
                      </td>
                      <td className="px-4 py-2">
                        {p.ultima ? (
                          <>
                            <Badge variant="outline" className={cn("font-normal", p.ultima.estado === "failed" && "border-destructive/50 text-destructive")}>
                              {p.ultima.estado === "succeeded" ? "Bien" : p.ultima.estado === "failed" ? "Falló" : p.ultima.estado}
                            </Badge>
                            <span className="ml-2 text-xs text-muted-foreground">{cuando(p.ultima.inicio)}</span>
                            {p.ultima.estado === "failed" && p.ultima.mensaje && <span className="block text-xs text-destructive">{p.ultima.mensaje}</span>}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">Aún no ha corrido</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{p.corridas_24h}</td>
                      <td className={cn("px-4 py-2 text-right tabular-nums", p.fallas_24h > 0 && "text-destructive")}>{p.fallas_24h}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </section>

          {data.funciones.ultimos_errores.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-medium">Errores de las funciones (últimas 6 horas)</h2>
              <Card className="divide-y divide-border text-[13px]">
                {data.funciones.ultimos_errores.map((e, i) => (
                  <div key={i} className="px-4 py-2">
                    <span className="text-xs text-muted-foreground">{cuando(e.cuando)} · {e.estado ?? "sin respuesta"}</span>
                    <span className="block break-all">{e.detalle}</span>
                  </div>
                ))}
              </Card>
            </section>
          )}

          <section className="space-y-2">
            <h2 className="text-sm font-medium">Errores que vieron los usuarios ({data.errores_cliente_24h} en 24 h)</h2>
            {data.errores_cliente.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Sin errores registrados.</p>
            ) : (
              <Card className="divide-y divide-border text-[13px]">
                {data.errores_cliente.map((e, i) => (
                  <div key={i} className="px-4 py-2">
                    <span className="text-xs text-muted-foreground">{cuando(e.cuando)} · {e.usuario} · {e.ruta ?? "—"}</span>
                    <span className="block break-all">{e.mensaje}</span>
                  </div>
                ))}
              </Card>
            )}
          </section>
          <p className="text-xs text-muted-foreground">
            Si un proceso falla o las funciones devuelven errores, administración recibe una notificación (una vez cada 6 horas por problema).
            Los topes diarios de Anthropic y Google Maps están en Parámetros → Sistema (0 = sin tope); al 80 % llega un aviso.
          </p>
        </>
      )}
    </div>
  );
}
