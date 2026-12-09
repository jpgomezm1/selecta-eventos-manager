import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { despacharEnvioUrgente, enviosUrgentes, marcarEnvioUrgente, type EnvioUrgente } from "@/integrations/supabase/apiEncargado";
import { formatCOP, formatFecha } from "@/lib/formato";
import { useCan } from "@/hooks/useCan";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";

const hace = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return min < 60 ? `hace ${Math.max(min, 1)} min` : `hace ${Math.round(min / 60)} h`;
};

const CAUSA: Record<string, string> = {
  error_despacho: "error de despacho",
  pedido_cliente: "lo pidió el cliente",
  cambio_invitados: "cambio de invitados",
  otro: "otro motivo",
};

/** B7 · despacho real: remisión complementaria (sin firmas, recorrido #71), salida de menaje y, si aplica, cargo al cliente. */
function DespacharDialog({ envio, onCerrar }: { envio: EnvioUrgente; onCerrar: () => void }) {
  const qc = useQueryClient();
  const [cant, setCant] = useState<Record<string, string>>({});
  const [entrega, setEntrega] = useState("");
  const [recibe, setRecibe] = useState("");
  const [doc, setDoc] = useState("");
  const [placa, setPlaca] = useState("");
  const [obs, setObs] = useState("");
  const [cobro, setCobro] = useState(envio.causa === "pedido_cliente" ? "si" : "no");
  const cantidad = (i: EnvioUrgente["items"][number]) => (cant[i.menaje_id] === undefined || cant[i.menaje_id] === "" ? i.cantidad : Number(cant[i.menaje_id]) || 0);
  const algo = envio.items.some((i) => cantidad(i) > 0);

  const despachar = useMutation({
    mutationFn: () =>
      despacharEnvioUrgente({
        id: envio.id,
        items: envio.items.map((i) => ({ menaje_id: i.menaje_id, cantidad: cantidad(i) })),
        entregaNombre: entrega,
        recibeNombre: recibe,
        recibeDocumento: doc,
        placa,
        observaciones: obs,
        cobrar: cobro === "si",
      }),
    onSuccess: (r) => {
      // Recorrido #103 · nombra la remisión y lo que no salió
      const corto = envio.items.filter((i) => cantidad(i) < i.cantidad).map((i) => `${i.cantidad - cantidad(i)} de ${i.nombre}`);
      toast.success(`Envío despachado con la remisión ${r.numero}`, {
        description: corto.length > 0
          ? `No salió ${corto.join(", ")}: logística y el comercial recibieron el aviso.`
          : r.cargos > 0
            ? `Se le cobra al cliente${r.transporte ? `, incluido el transporte (${formatCOP(r.transporte)})` : ""}.`
            : "Lo enviado vuelve con la recogida del evento y se cuenta con la remisión principal.",
      });
      qc.invalidateQueries({ queryKey: ["envios-urgentes"] });
      qc.invalidateQueries({ queryKey: ["bodega-bandeja"] });
      onCerrar();
    },
    onError: (e) => toast.error("No se pudo despachar", { description: mensajeError(e) }),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Despachar envío urgente</DialogTitle>
          <DialogDescription>
            {envio.nombre_evento} · {CAUSA[envio.causa] ?? envio.causa}. Sale con remisión complementaria (sin firmas) y vuelve con la recogida del evento.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <ul className="divide-y divide-border rounded-md border border-border">
            {envio.items.map((i) => (
              <li key={i.menaje_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="flex-1">{i.nombre}</span>
                <span className="text-xs text-muted-foreground">
                  pedido {i.cantidad}
                  {i.libre != null && <span className={i.libre < i.cantidad ? "text-warning" : ""}> · hay {i.libre}</span>}
                </span>
                <Input
                  aria-label={`Cantidad que sale de ${i.nombre}`}
                  inputMode="numeric"
                  className="h-9 w-20 text-right tabular-nums"
                  placeholder={String(i.cantidad)}
                  value={cant[i.menaje_id] ?? ""}
                  onChange={(e) => setCant((c) => ({ ...c, [i.menaje_id]: e.target.value }))}
                />
              </li>
            ))}
          </ul>
          <div className="space-y-1.5">
            <Label>¿Se le cobra al cliente?</Label>
            <Select value={cobro} onValueChange={setCobro}>
              <SelectTrigger aria-label="¿Se le cobra al cliente?"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="si">Sí, se le cobra</SelectItem>
                <SelectItem value="no">No, lo asume Selecta</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {cobro === "si"
                ? "Queda como cargo del evento: alquiler de las piezas al precio del catálogo más el transporte urgente."
                : "No se le cobra nada al cliente; el viaje entra al costo del evento."}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="urg-entrega">Entrega (bodega)</Label>
              <Input id="urg-entrega" value={entrega} onChange={(e) => setEntrega(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="urg-recibe">Recibe (conductor)</Label>
              <Input id="urg-recibe" value={recibe} onChange={(e) => setRecibe(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="urg-doc">Documento de quien recibe</Label>
              <Input id="urg-doc" inputMode="numeric" value={doc} onChange={(e) => setDoc(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="urg-placa">Placa</Label>
              <Input id="urg-placa" value={placa} onChange={(e) => setPlaca(e.target.value)} />
            </div>
          </div>
          <Textarea rows={2} placeholder="Observaciones (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar}>Cancelar</Button>
          <Button
            disabled={!algo || !entrega.trim() || !recibe.trim() || despachar.isPending}
            onClick={() => despachar.mutate()}
          >
            Emitir remisión y despachar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Envíos urgentes (F1.3.11): lo que no llegó al evento según la recepción del
 * encargado, atribuido a error de despacho. Va arriba de la bandeja de bodega.
 */
export function EnviosUrgentes() {
  const qc = useQueryClient();
  const can = useCan();
  const puede = can(["admin", "bodega", "logistica"]);
  const { data = [] } = useQuery({ queryKey: ["envios-urgentes"], queryFn: enviosUrgentes, refetchInterval: 60_000 });
  const [despachando, setDespachando] = useState<EnvioUrgente | null>(null);

  const marcar = useMutation({
    mutationFn: (p: { id: string; estado: "cancelado" }) => marcarEnvioUrgente(p.id, p.estado),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["envios-urgentes"] });
      toast.success("Envío urgente cancelado");
    },
    onError: (e) => toast.error("No se pudo actualizar", { description: mensajeError(e) }),
  });

  if (data.length === 0) return null;
  return (
    <section className="space-y-1 border-l-2 border-destructive pl-4" role="alert">
      <p className="flex items-center gap-2 text-[15px] font-semibold text-destructive">
        <Siren className="h-4 w-4 text-destructive" />
        {data.length === 1 ? "1 envío urgente" : `${data.length} envíos urgentes`}
      </p>
      <ul>
        {data.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 border-b border-border py-2.5 text-[13px] last:border-b-0">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {u.nombre_evento}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  · evento {formatFecha(u.fecha_evento)} · pedido {hace(u.created_at)} · {CAUSA[u.causa] ?? u.causa}
                </span>
              </p>
              <p className="text-muted-foreground">
                {u.items
                  .map((i) => i.no_llego > 0 || i.llego_roto > 0
                    ? `${i.nombre}: ${[i.no_llego > 0 && `${i.no_llego} no llegaron`, i.llego_roto > 0 && `${i.llego_roto} llegaron rotos`].filter(Boolean).join(" y ")}`
                    : `${i.cantidad} × ${i.nombre}${i.libre != null && i.libre < i.cantidad ? ` (hay ${i.libre})` : ""}`)
                  .join(" · ")}
              </p>
              {u.ubicacion && <p className="text-xs text-muted-foreground">Llevar a: {u.ubicacion}</p>}
            </div>
            {puede && (
              <div className="flex w-full gap-2 sm:w-auto">
                <Button size="sm" className="h-11 flex-1 sm:h-9 sm:flex-none" disabled={marcar.isPending} onClick={() => setDespachando(u)}>
                  Despachar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-11 sm:h-9"
                  disabled={marcar.isPending}
                  onClick={async () => {
                    if (await confirmar({ title: `¿Cancelar el envío urgente de ${u.nombre_evento}?`, destructive: true }))
                      marcar.mutate({ id: u.id, estado: "cancelado" });
                  }}
                >
                  Cancelar
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {despachando && <DespacharDialog envio={despachando} onCerrar={() => setDespachando(null)} />}
    </section>
  );
}
