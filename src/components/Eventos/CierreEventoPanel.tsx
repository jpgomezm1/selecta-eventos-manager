import { PrefacturaCard } from "./PrefacturaCard";
import { useCan } from "@/hooks/useCan";
import { FaltanteEvidencia } from "./FaltanteEvidencia";
import { mensajeError } from "@/lib/errores";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle,
  Clock,
  Download,
  Loader2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { getReporteFacturacion } from "@/integrations/supabase/apiFacturacionEvento";
import { generateReporteFacturacionPDF } from "@/lib/reporte-facturacion-pdf";
import { formatCOP } from "@/lib/formato";

/**
 * Cierre del evento: el reporte para emitir la factura.
 *
 * Antes este panel comparaba "cotizado vs costo real" y sumaba
 * `evento_requerimiento_menaje.subtotal` dentro del costo — pero ese subtotal es
 * el ALQUILER que paga el cliente, o sea un ingreso, no un costo. El "costo
 * real" salía inflado. Los costos ya los calcula bien el panel de Rentabilidad
 * (que usa el recetario y los pagos reales al personal), así que esa cuenta se
 * quitó de acá en vez de arrastrar un número equivocado en dos pantallas.
 *
 * Lo que queda es lo que pidió el cliente: cuánto se le cobró, cuánto hay que
 * sumarle por menaje roto o no devuelto, y el detalle para poder sustentarlo.
 * Todo sale de `fn_reporte_facturacion_evento`; acá no se suma nada.
 */

type Props = {
  eventoId: string;
};

const money = (n: number) => formatCOP(Math.round(n || 0));

export default function CierreEventoPanel({ eventoId }: Props) {
  const { toast } = useToast();
  const can = useCan();
  const [descargando, setDescargando] = useState(false);

  const { data: r, isLoading, error } = useQuery({
    queryKey: ["reporte-facturacion", eventoId],
    queryFn: () => getReporteFacturacion(eventoId),
  });

  const descargar = useMutation({
    mutationFn: async () => {
      setDescargando(true);
      await generateReporteFacturacionPDF(r!);
    },
    onError: (e: Error) =>
      toast({ title: "No se pudo generar el PDF", description: mensajeError(e), variant: "destructive" }),
    onSettled: () => setDescargando(false),
  });

  if (isLoading) return <Skeleton className="h-72 w-full" />;

  if (error || !r) {
    return (
      <p className="text-[13px] text-destructive">
        No se pudo cargar el reporte: {error instanceof Error ? error.message : "error desconocido"}
      </p>
    );
  }

  const perdidas = r.menaje.filter((m) => m.merma + m.faltante > 0);

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <p className="text-[12px] text-muted-foreground">Cotizado al cliente</p>
            <p className="mt-1 text-[17px] font-semibold tabular-nums text-foreground">
              {money(r.cotizado - r.menaje_no_despachado)}
            </p>
            {r.menaje_no_despachado > 0 && (
              <p className="mt-1 text-[12px] text-muted-foreground">
                {money(r.cotizado)} − {money(r.menaje_no_despachado)} de menaje que no salió (
                {r.menaje_no_despachado_items.map((m) => `${m.no_despachado} ${m.nombre}`).join(", ")})
              </p>
            )}
          </div>
          <div>
            <p className="text-[12px] text-muted-foreground">Consumos adicionales</p>
            <p
              className={`mt-1 text-[17px] font-semibold tabular-nums ${
                r.consumos_adicionales > 0 ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {r.consumos_adicionales > 0 ? `+ ${money(r.consumos_adicionales)}` : money(0)}
            </p>
          </div>
          <div>
            <p className="text-[12px] text-muted-foreground">Menaje no devuelto</p>
            <p
              className={`mt-1 text-[17px] font-semibold tabular-nums ${
                r.menaje_perdido > 0 ? "text-warning" : "text-muted-foreground"
              }`}
            >
              {r.menaje_perdido > 0 ? `+ ${money(r.menaje_perdido)}` : money(0)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
          <div className="flex items-baseline gap-3">
            <span className="text-[13px] font-medium text-foreground">Total a facturar</span>
            <span className="text-[20px] font-semibold tabular-nums text-foreground">{money(r.total_a_facturar)}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={descargando}
            onClick={() => descargar.mutate()}
          >
            {descargando ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-4 w-4" />
            )}
            Descargar PDF
          </Button>
        </div>
      </div>

      {/* Un reporte incompleto que no lo dice es peor que no tener reporte:
          se factura de menos y nadie se entera. */}
      {(!r.estado.hubo_despacho ||
        !r.estado.hubo_devolucion ||
        r.estado.sin_costo_reposicion) && (
        <div className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <ul className="space-y-1 text-[13px] leading-relaxed text-foreground">
            {!r.estado.hubo_despacho && (
              <li>No hay despacho de menaje registrado para este evento.</li>
            )}
            {r.estado.hubo_despacho && !r.estado.hubo_devolucion && (
              <li>
                El menaje todavía no se ha devuelto — las pérdidas pueden cambiar y este total
                aún no es definitivo.
              </li>
            )}
            {r.estado.sin_costo_reposicion && (
              <li>
                Hay artículos perdidos <strong className="font-semibold">sin costo de reposición</strong>{" "}
                cargado: el total está subestimado. Cárgalo en Menaje → Inventario.
              </li>
            )}
          </ul>
        </div>
      )}

      {r.prefactura && <PrefacturaCard p={r.prefactura} />}

      {r.menaje.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[14px] font-semibold text-foreground">
            Menaje del evento
            {perdidas.length > 0 && (
              <span className="font-normal text-muted-foreground">{` · ${perdidas.length} con pérdidas`}</span>
            )}
          </h3>
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Artículo</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Salió</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Volvió</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Roto</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Falta</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Reposición</TableHead>
                <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">A cobrar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.menaje.map((m) => {
                const perdido = m.merma + m.faltante;
                return (
                  <TableRow key={m.menaje_id} className="border-border">
                    <TableCell className="py-2.5">
                      <div className="text-[13.5px] font-medium text-foreground">{m.nombre}</div>
                      {m.notas && m.evidencia.length === 0 && (
                        <div className="text-[12px] text-muted-foreground">{m.notas}</div>
                      )}
                      {perdido > 0 && (
                        <div className="mt-1">
                          <FaltanteEvidencia
                            eventoId={eventoId}
                            m={m}
                            puedePedir={can(["admin", "comercial"]) && !r.estado.ya_facturado}
                            puedeDecidir={can(["admin", "finanzas"]) && !r.estado.ya_facturado}
                          />
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-right tabular-nums">{m.despachado}</TableCell>
                    <TableCell className="py-2.5 text-right tabular-nums">{m.devuelto}</TableCell>
                    <TableCell
                      className={`py-2.5 text-right tabular-nums ${m.merma > 0 ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {m.merma || "—"}
                    </TableCell>
                    <TableCell
                      className={`py-2.5 text-right tabular-nums ${m.faltante > 0 ? "text-destructive" : "text-muted-foreground"}`}
                    >
                      {m.faltante || "—"}
                    </TableCell>
                    <TableCell className="py-2.5 text-right tabular-nums text-muted-foreground">
                      {m.costo_reposicion > 0 ? (
                        money(m.costo_reposicion)
                      ) : perdido > 0 ? (
                        <span className="text-warning">sin cargar</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-right font-medium tabular-nums">
                      {m.valor_perdido > 0 ? money(m.valor_perdido) : <span className="text-muted-foreground">—</span>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {r.cargos.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[14px] font-semibold text-foreground">
            Consumos adicionales <span className="font-normal text-muted-foreground">· {r.cargos.length}</span>
          </h3>
          <div className="divide-y divide-border border-y border-border">
            {r.cargos.map((c) => (
              <div key={c.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-foreground">{c.concepto}</p>
                  <p className="text-[12px] tabular-nums text-muted-foreground">
                    {c.cantidad} × {money(c.precio_unitario)}
                    {c.notas && ` · ${c.notas}`}
                  </p>
                </div>
                <span className="shrink-0 text-[13.5px] font-medium tabular-nums">
                  {money(c.subtotal)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-[14px] font-semibold text-foreground">Estado de cierre</h3>
        <div className="divide-y divide-border border-y border-border">
          <Fila etiqueta="Menaje devuelto" listo={r.estado.hubo_devolucion} textoListo="Devuelto" />
          <Fila
            etiqueta="Personal liquidado"
            listo={r.evento?.estado_liquidacion === "liquidado"}
            textoListo="Liquidado"
          />
          <Fila etiqueta="Factura emitida" listo={r.estado.ya_facturado} textoListo="Facturado" />
        </div>
        {/* Recorrido #107 · la factura se registra desde aquí, con cliente, empresa y valores del cierre */}
        {!r.estado.ya_facturado && can(["admin", "finanzas"]) && (
          <Button asChild size="sm" variant="outline">
            <Link to={`/cartera?registrar=${eventoId}`}>Registrar la factura</Link>
          </Button>
        )}
        <p className="text-[12px] text-muted-foreground">
          Los costos del evento y el margen están en la sección Rentabilidad de esta misma pestaña.
        </p>
      </div>
    </div>
  );
}

function Fila({
  etiqueta,
  listo,
  textoListo,
}: {
  etiqueta: string;
  listo: boolean;
  textoListo: string;
}) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-[13px] text-foreground">{etiqueta}</span>
      {listo ? (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-primary">
          <CheckCircle className="h-3.5 w-3.5" />
          {textoListo}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-warning">
          <Clock className="h-3.5 w-3.5" />
          Pendiente
        </span>
      )}
    </div>
  );
}
