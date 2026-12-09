import { useEffect, useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { crearFactura, datosFacturaEvento, guardarBaseFactura, listEventosDeCliente } from "@/integrations/supabase/apiCartera";
import { formatFecha } from "@/lib/formato";
import { getReporteFacturacion } from "@/integrations/supabase/apiFacturacionEvento";
import { listClientes } from "@/integrations/supabase/apiClientes";
import type { EmpresaEmisora } from "@/types/cartera";
import { hoyISO, money } from "./formato";

/**
 * Alta manual de una factura.
 *
 * Las facturas se emiten en el sistema de facturación electrónica del cliente,
 * no acá — decisión tomada. Esto solo registra en el CRM una factura que ya
 * existe afuera, para poder hacerle seguimiento de cobro.
 */

interface Props {
  abierto: boolean;
  onClose: () => void;
  emisoras: EmpresaEmisora[];
  /** Recorrido #107 · abierta desde el evento: cliente, empresa y evento ya elegidos. */
  eventoInicial?: string | null;
}

export default function FacturaDialog({ abierto, onClose, emisoras, eventoInicial }: Props) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [emisoraId, setEmisoraId] = useState(emisoras[0]?.id ?? "");
  const [clienteId, setClienteId] = useState("");
  const [buscaCliente, setBuscaCliente] = useState("");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [diasCredito, setDiasCredito] = useState("30");
  // Recorrido #106 · la factura se registra con su base y su IVA; el valor es la suma.
  const [subtotal, setSubtotal] = useState("");
  const [iva, setIva] = useState("");
  const [notas, setNotas] = useState("");
  const [eventoId, setEventoId] = useState("");

  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes"],
    queryFn: listClientes,
    enabled: abierto,
  });

  const opciones = useMemo(() => {
    const q = buscaCliente.trim().toLowerCase();
    if (!q) return clientes.slice(0, 8);
    return clientes
      .filter(
        (c) =>
          c.nombre.toLowerCase().includes(q) ||
          (c.nit ?? "").includes(q) ||
          (c.cedula ?? "").includes(q)
      )
      .slice(0, 8);
  }, [clientes, buscaCliente]);

  const elegido = clientes.find((c) => c.id === clienteId);

  // F0.2.12: la factura se liga al evento para que el cierre marque "Factura
  // emitida" y la cartera se pueda leer por evento.
  const { data: eventosCliente = [] } = useQuery({
    queryKey: ["eventos-cliente", clienteId],
    queryFn: () => listEventosDeCliente(clienteId),
    enabled: abierto && Boolean(clienteId),
  });
  const { data: reporteEvento } = useQuery({
    queryKey: ["reporte-facturacion", eventoId],
    queryFn: () => getReporteFacturacion(eventoId),
    enabled: abierto && Boolean(eventoId),
  });
  // Las emisoras llegan después de abrir: sin esto el selector mostraba una y el estado quedaba vacío.
  useEffect(() => {
    if (!emisoraId && emisoras[0]) setEmisoraId(emisoras[0].id);
  }, [emisoras, emisoraId]);
  useEffect(() => {
    if (!abierto || !eventoInicial) return;
    let vivo = true;
    datosFacturaEvento(eventoInicial).then((d) => {
      if (!vivo) return;
      if (d.cliente_id) setClienteId(d.cliente_id);
      if (d.empresa_emisora_id) setEmisoraId(d.empresa_emisora_id);
      setEventoId(eventoInicial);
    }).catch(() => undefined);
    return () => { vivo = false; };
  }, [abierto, eventoInicial]);

  const base = Number(subtotal) || 0;
  const montoIva = Number(iva) || 0;
  const monto = base + montoIva;
  const usarCierre = () => {
    const p = reporteEvento?.prefactura;
    if (p) {
      setSubtotal(String(Math.round(p.subtotal)));
      setIva(String(Math.round(p.iva)));
    } else if (reporteEvento) {
      setSubtotal(String(Math.round(reporteEvento.total_a_facturar)));
      setIva("");
    }
  };
  const dias = Number(diasCredito) || 0;

  const vencimiento = useMemo(() => {
    if (!fecha) return "";
    const [y, m, d] = fecha.split("-").map(Number);
    const base = new Date(y, m - 1, d + dias);
    return `${String(base.getDate()).padStart(2, "0")}/${String(base.getMonth() + 1).padStart(2, "0")}/${base.getFullYear()}`;
  }, [fecha, dias]);

  const listo = emisoraId && clienteId && numero.trim() && fecha && monto > 0;
  // F0.7.16 · el botón deshabilitado dice qué falta
  const faltantes = [
    !emisoraId && "empresa que factura",
    !clienteId && "cliente",
    !numero.trim() && "número de factura",
    !fecha && "fecha",
    !(base > 0) && "subtotal",
  ].filter(Boolean) as string[];

  const guardar = useMutation({
    mutationFn: async () => {
      const id = await crearFactura({
        empresa_emisora_id: emisoraId,
        cliente_id: clienteId,
        numero: numero.trim(),
        fecha_emision: fecha,
        dias_credito: dias,
        valor_total: monto,
        evento_id: eventoId || null,
        notas: notas.trim() || null,
      });
      await guardarBaseFactura(id, base, montoIva);
      return id;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cartera-facturas"] });
      qc.invalidateQueries({ queryKey: ["cartera-resumen"] });
      toast({ title: `Factura ${numero.trim()} registrada` });
      setNumero("");
      setSubtotal("");
      setIva("");
      setNotas("");
      setClienteId("");
      setBuscaCliente("");
      setEventoId("");
      onClose();
    },
    onError: (e: Error) => {
      const dup = e.message.includes("duplicate") || e.message.includes("unique");
      toast({
        title: dup ? "Esa factura ya está registrada" : "No se pudo guardar",
        description: dup
          ? `Ya existe una factura ${numero.trim()} para esa empresa.`
          : e.message,
        variant: "destructive",
      });
    },
  });

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Registrar factura</DialogTitle>
          <DialogDescription>
            Se registra una factura que ya se emitió, para hacerle seguimiento de cobro.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label className="text-xs text-muted-foreground">Empresa que factura</Label>
            <select
              value={emisoraId}
              onChange={(e) => setEmisoraId(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {emisoras.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Número de factura</Label>
            <Input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="FECP4890" />
          </div>
        </div>

        <div>
          <Label className="text-xs text-muted-foreground">Cliente</Label>
          {elegido ? (
            <div className="flex h-10 items-center justify-between gap-2 rounded-md border border-input bg-background px-3">
              <span className="truncate text-sm">
                {elegido.nombre}
                <span className="ml-2 text-xs text-muted-foreground">
                  {elegido.nit ?? elegido.cedula ?? "sin documento"}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setClienteId("")}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                cambiar
              </button>
            </div>
          ) : (
            <>
              <Input
                value={buscaCliente}
                onChange={(e) => setBuscaCliente(e.target.value)}
                placeholder="Buscar por nombre o NIT…"
              />
              {opciones.length > 0 && (
                <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-border">
                  {opciones.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => setClienteId(c.id)}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent"
                      >
                        <span className="truncate">{c.nombre}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {c.nit ?? c.cedula ?? "—"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {clienteId && (
          <div>
            <Label htmlFor="factura-evento" className="text-xs text-muted-foreground">
              Evento (opcional)
            </Label>
            <select
              id="factura-evento"
              value={eventoId}
              onChange={(e) => setEventoId(e.target.value)}
              className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              <option value="">Sin evento asociado</option>
              {eventosCliente.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.nombre_evento} · {formatFecha(ev.fecha_evento)}
                </option>
              ))}
            </select>
            {reporteEvento && (
              <p className="mt-1 text-xs text-muted-foreground">
                Según el cierre del evento:{" "}
                <button
                  type="button"
                  className="font-semibold text-primary underline-offset-2 hover:underline"
                  onClick={usarCierre}
                >
                  {reporteEvento.prefactura
                    ? `${money(reporteEvento.prefactura.subtotal)} + IVA ${money(reporteEvento.prefactura.iva)} = ${money(reporteEvento.prefactura.total)}`
                    : money(reporteEvento.total_a_facturar)}{" "}
                  (usar)
                </button>
              </p>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <Label className="text-xs text-muted-foreground">Fecha de emisión</Label>
            <CampoFecha value={fecha} onChange={(v) => setFecha(v)} />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Días de plazo</Label>
            <Input
              value={diasCredito}
              onChange={(e) => setDiasCredito(e.target.value)}
              inputMode="numeric"
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Subtotal (antes de IVA)</Label>
            <Input
              value={subtotal}
              onChange={(e) => setSubtotal(e.target.value)}
              placeholder="2500000"
              inputMode="numeric"
            />
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">IVA</Label>
            <Input
              value={iva}
              onChange={(e) => setIva(e.target.value)}
              placeholder={base > 0 ? String(Math.round(base * 0.19)) : "0"}
              inputMode="numeric"
            />
          </div>
        </div>

        <div>
          <Label className="text-xs text-muted-foreground">Notas (opcional)</Label>
          <Input value={notas} onChange={(e) => setNotas(e.target.value)} />
        </div>

        {monto > 0 && vencimiento && (
          <p className="text-sm text-muted-foreground">
            Total <strong className="text-foreground">{money(monto)}</strong>
            {montoIva === 0 && " (sin IVA)"}, vence el{" "}
            <strong className="text-foreground">{vencimiento}</strong>.
          </p>
        )}

        {faltantes.length > 0 && (
          <p className="text-xs text-muted-foreground">Falta: {faltantes.join(", ")}.</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!listo || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar factura
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
