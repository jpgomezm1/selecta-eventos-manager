import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle, FileText, Inbox, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EstadoError } from "@/components/EstadoError";
import {
  confirmarEventoFactura,
  descartarFacturaCorreo,
  listFacturasCorreo,
  resolverFacturaCorreo,
  type FacturaCorreo,
} from "@/integrations/supabase/apiFacturasCorreo";
import { listClientes } from "@/integrations/supabase/apiClientes";
import type { EmpresaEmisora } from "@/types/cartera";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";

const CREAR = "__crear__";

function PorRevisar({ f, emisoras, onListo }: { f: FacturaCorreo; emisoras: EmpresaEmisora[]; onListo: () => void }) {
  const d = f.datos;
  const legible = d.tipo === "factura" && d.numero && d.total != null;
  const [emisora, setEmisora] = useState("");
  const [cliente, setCliente] = useState(d.cliente_nit ? CREAR : "");
  const [busca, setBusca] = useState("");
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: listClientes, enabled: !!legible });
  const lista = clientes
    .filter((c) => !busca.trim() || `${c.nombre} ${c.nit ?? ""}`.toLowerCase().includes(busca.trim().toLowerCase()))
    .slice(0, 50);

  const resolver = useMutation({
    mutationFn: () => resolverFacturaCorreo(f.id, emisora, cliente === CREAR ? null : cliente, cliente === CREAR),
    onSuccess: (r) => {
      toast.success(r === "duplicada" ? "Esa factura ya estaba en la cartera" : `Factura ${d.numero} creada en la cartera`);
      onListo();
    },
    onError: (e) => toast.error("No se pudo crear la factura", { description: mensajeError(e) }),
  });
  const descartar = useMutation({
    mutationFn: (motivo: string) => descartarFacturaCorreo(f.id, motivo),
    onSuccess: () => {
      toast.success("Correo descartado");
      onListo();
    },
    onError: (e) => toast.error("No se pudo descartar", { description: mensajeError(e) }),
  });

  return (
    <div className="space-y-3 border-b border-border px-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[14px] font-medium">
            {d.numero ? `Factura ${d.numero}` : f.asunto ?? "Correo sin asunto"}
            {d.total != null && <span className="ml-2 tabular-nums text-muted-foreground">{formatCOP(Number(d.total))}</span>}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {d.fecha ? `Emitida ${formatFecha(d.fecha)}` : ""}
            {d.vencimiento ? ` · vence ${formatFecha(d.vencimiento)}` : ""} · llegó {formatFecha(f.recibido_at)}
            {f.remitente ? ` · de ${f.remitente}` : ""}
          </p>
        </div>
        <EstadoPunto tono="warning">Por revisar</EstadoPunto>
      </div>
      <p className="text-[13px] text-warning">{f.motivo}</p>
      {legible && (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-[13px] sm:grid-cols-2">
          <div><dt className="inline text-muted-foreground">Emisor: </dt><dd className="inline">{d.emisor_nombre ?? "—"} (NIT {d.emisor_nit ?? "?"})</dd></div>
          <div><dt className="inline text-muted-foreground">Cliente: </dt><dd className="inline">{d.cliente_nombre ?? "—"} (NIT {d.cliente_nit ?? "?"})</dd></div>
        </dl>
      )}
      {legible ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Select value={emisora} onValueChange={setEmisora}>
            <SelectTrigger aria-label="Empresa que factura"><SelectValue placeholder="¿Qué empresa factura?" /></SelectTrigger>
            <SelectContent>
              {emisoras.map((e) => <SelectItem key={e.id} value={e.id}>{e.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="space-y-1">
            <Select value={cliente} onValueChange={setCliente}>
              <SelectTrigger aria-label="Cliente"><SelectValue placeholder="¿De qué cliente es?" /></SelectTrigger>
              <SelectContent>
                {d.cliente_nit && <SelectItem value={CREAR}>Crear «{d.cliente_nombre ?? d.cliente_nit}» con los datos de la factura</SelectItem>}
                {lista.map((c) => <SelectItem key={c.id} value={c.id}>{c.nombre}{c.nit ? ` · ${c.nit}` : ""}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input aria-label="Buscar cliente" className="h-8 text-xs" placeholder="Buscar cliente por nombre o NIT" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          disabled={descartar.isPending}
          onClick={async () => {
            if (await confirmar({ title: "¿Descartar este correo?", description: "No crea ninguna factura. Queda registrado como descartado." }))
              descartar.mutate(legible ? "Descartada por finanzas" : "No es una factura legible");
          }}
        >
          Descartar
        </Button>
        {legible && (
          <Button disabled={!emisora || !cliente || resolver.isPending} onClick={() => resolver.mutate()}>
            {resolver.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Crear factura
          </Button>
        )}
      </div>
      {legible && emisora && <p className="text-[12px] text-muted-foreground">El NIT del emisor queda guardado en la empresa: las próximas facturas suyas entran solas.</p>}
    </div>
  );
}

/**
 * Facturas electrónicas que llegan al buzón (F1.5.2): las que no se pudieron
 * asociar solas quedan por revisar; las creadas con un evento sugerido
 * (F1.5.3) esperan que finanzas lo confirme.
 */
export function BandejaFacturasCorreo({ emisoras }: { emisoras: EmpresaEmisora[] }) {
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["facturas-correo"], queryFn: listFacturasCorreo });
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["facturas-correo"] });
    qc.invalidateQueries({ queryKey: ["cartera-facturas"] });
    qc.invalidateQueries({ queryKey: ["cartera-resumen"] });
  };
  const confirmarEv = useMutation({
    mutationFn: (p: { id: string; evento: string }) => confirmarEventoFactura(p.id, p.evento),
    onSuccess: () => {
      toast.success("Factura ligada al evento");
      refrescar();
    },
    onError: (e) => toast.error("No se pudo confirmar", { description: mensajeError(e) }),
  });

  if (error) return <EstadoError titulo="No se pudieron cargar las facturas por correo" error={error} onRetry={() => refetch()} />;
  if (isLoading) return <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>;

  const porRevisar = data.filter((f) => f.estado === "por_revisar");
  const conSugerencia = data.filter((f) => f.estado === "creada" && f.evento_sugerido_id && !f.evento_confirmado);
  const recientes = data.filter((f) => !porRevisar.includes(f) && !conSugerencia.includes(f)).slice(0, 15);

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-[13px] text-muted-foreground">
        Las facturas electrónicas que llegan en copia a <span className="font-medium text-foreground">selecta@agentmail.to</span> (XML o ZIP) entran
        solas a la cartera cuando se reconocen la empresa y el cliente por NIT.
      </p>
      {porRevisar.length === 0 && conSugerencia.length === 0 && (
        <div className="flex flex-col items-center gap-2 border-y border-border py-10 text-center">
          <Inbox className="h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="font-medium text-foreground">Nada pendiente</p>
        </div>
      )}
      {(porRevisar.length > 0 || conSugerencia.length > 0) && (
        <section>
          <h3 className="text-[15px] font-semibold text-foreground">Por revisar</h3>
          <div className="mt-2 border-t border-border">
      {porRevisar.map((f) => <PorRevisar key={f.id} f={f} emisoras={emisoras} onListo={refrescar} />)}
      {conSugerencia.map((f) => (
        <div key={f.id} className="flex flex-wrap items-center gap-3 border-b border-border px-2 py-3">
          <FileText className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">Factura {f.datos.numero} · {formatCOP(Number(f.datos.total ?? 0))}</p>
            <p className="text-muted-foreground">
              Evento sugerido: <span className="text-foreground">{f.evento?.nombre_evento ?? "—"}</span>
              {f.evento ? ` (${formatFecha(f.evento.fecha_evento)})` : ""} · la prefactura se acerca al monto
            </p>
          </div>
          <Button size="sm" disabled={confirmarEv.isPending} onClick={() => confirmarEv.mutate({ id: f.id, evento: f.evento_sugerido_id! })}>
            <CheckCircle className="mr-1 h-4 w-4" />Es de ese evento
          </Button>
        </div>
      ))}
          </div>
        </section>
      )}
      {recientes.length > 0 && (
        <section>
          <h3 className="text-[15px] font-semibold text-foreground">Recientes</h3>
          <div className="mt-2 divide-y divide-border border-y border-border">
          {recientes.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 px-2 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{f.datos.numero ? `Factura ${f.datos.numero}` : f.asunto}</span>
              <span className="tabular-nums text-muted-foreground">{f.datos.total != null ? formatCOP(Number(f.datos.total)) : ""}</span>
              <EstadoPunto tono={f.estado === "creada" ? "primary" : "muted"} className="capitalize">{f.estado}{f.evento_confirmado ? " · con evento" : ""}</EstadoPunto>
            </div>
          ))}
          </div>
        </section>
      )}
    </div>
  );
}
