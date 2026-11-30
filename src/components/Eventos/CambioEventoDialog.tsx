import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { ImpactoCambio, type Impacto } from "./ImpactoCambio";

type PlatoReq = { plato_id: string; nombre: string; cantidad: number; precio_unitario: number };

/**
 * Cambio del evento después de aprobado (F1.2.3): invitados, horario y
 * cantidades de platos. Antes del congelamiento se aplica; congelado, va a
 * aprobación con el impacto calculado.
 */
export function CambioEventoDialog({
  eventoId,
  estado,
  invitados,
  horaInicio,
  horaFin,
}: {
  eventoId: string;
  estado: string;
  invitados?: number | null;
  horaInicio?: string | null;
  horaFin?: string | null;
}) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const [nInvitados, setNInvitados] = useState("");
  const [hIni, setHIni] = useState("");
  const [hFin, setHFin] = useState("");
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [motivo, setMotivo] = useState("");
  const [impacto, setImpacto] = useState<Impacto | null>(null);

  const { data: platos = [] } = useQuery({
    queryKey: ["evento-platos", eventoId],
    enabled: abierto,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("evento_requerimiento_platos")
        .select("plato_id, nombre, cantidad, precio_unitario")
        .eq("evento_id", eventoId)
        .order("nombre");
      if (error) throw error;
      return (data ?? []) as PlatoReq[];
    },
  });
  const { data: versiones = [] } = useQuery({
    queryKey: ["evento-versiones", eventoId],
    enabled: abierto,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("evento_versiones")
        .select("numero, motivo, created_at")
        .eq("evento_id", eventoId)
        .order("numero", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!abierto) return;
    setNInvitados(invitados ? String(invitados) : "");
    setHIni(horaInicio?.slice(0, 5) ?? "");
    setHFin(horaFin?.slice(0, 5) ?? "");
    setCantidades({});
    setMotivo("");
    setImpacto(null);
  }, [abierto, invitados, horaInicio, horaFin]);

  const cambio = () => ({
    ...(nInvitados && Number(nInvitados) !== invitados ? { invitados: Number(nInvitados) } : {}),
    ...(hIni && hIni !== horaInicio?.slice(0, 5) ? { hora_inicio: hIni } : {}),
    ...(hFin && hFin !== horaFin?.slice(0, 5) ? { hora_fin: hFin } : {}),
    platos: Object.entries(cantidades)
      .filter(([id, v]) => v !== "" && Number(v) !== platos.find((p) => p.plato_id === id)?.cantidad)
      .map(([plato_id, v]) => ({ plato_id, cantidad: Math.max(0, Number(v)) })),
  });

  const verImpacto = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("fn_impacto_cambio_evento", { p_evento_id: eventoId, p_cambio: cambio() });
      if (error) throw error;
      return data as unknown as Impacto;
    },
    onSuccess: setImpacto,
    onError: (e) => toast.error("No se pudo calcular el impacto", { description: mensajeError(e) }),
  });

  const enviar = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("fn_solicitar_cambio_evento", {
        p_evento_id: eventoId,
        p_cambio: cambio(),
        p_motivo: motivo,
      });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (res) => {
      qc.invalidateQueries();
      toast.success(res === "aplicado" ? "Cambio aplicado y avisado a las áreas" : "Cambio enviado a aprobación");
      setAbierto(false);
    },
    onError: (e) => toast.error("No se pudo enviar el cambio", { description: mensajeError(e) }),
  });

  const c = cambio();
  const hayCambio = !!(c.invitados || c.hora_inicio || c.hora_fin || c.platos.length);
  const congelado = estado === "congelado";

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setAbierto(true)}>
        Cambiar el evento
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Cambiar el evento</DialogTitle>
            <DialogDescription>
              {congelado
                ? "El evento está congelado: el cambio va a aprobación de Catalina o Sandra con su impacto."
                : "El evento todavía no está congelado: el cambio se aplica al enviarlo y se avisa a las áreas."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="cambio-invitados">Invitados</Label>
              <Input id="cambio-invitados" inputMode="numeric" value={nInvitados} onChange={(e) => setNInvitados(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cambio-hini">Hora de inicio</Label>
              <Input id="cambio-hini" type="time" value={hIni} onChange={(e) => setHIni(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cambio-hfin">Hora de fin</Label>
              <Input id="cambio-hfin" type="time" value={hFin} onChange={(e) => setHFin(e.target.value)} />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Platos</p>
            {platos.length === 0 ? (
              <p className="text-sm text-muted-foreground">El evento no tiene platos.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {platos.map((p) => (
                  <li key={p.plato_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="flex-1">{p.nombre}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{formatCOP(p.precio_unitario)} c/u</span>
                    <Input
                      aria-label={`Cantidad de ${p.nombre}`}
                      inputMode="numeric"
                      className="h-8 w-20 text-right tabular-nums"
                      placeholder={String(p.cantidad)}
                      value={cantidades[p.plato_id] ?? ""}
                      onChange={(e) => setCantidades((c) => ({ ...c, [p.plato_id]: e.target.value }))}
                    />
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Escribe solo las cantidades que cambian (0 = quitar el plato).</p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cambio-motivo">Motivo *</Label>
            <Textarea id="cambio-motivo" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: el cliente confirmó 20 invitados más" />
          </div>

          {impacto && <ImpactoCambio impacto={impacto} />}

          {versiones.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">Historial de cambios ({versiones.length})</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {versiones.map((v) => (
                  <li key={v.numero}>
                    Cambio {v.numero} · {formatFecha(v.created_at)} · {v.motivo}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={!hayCambio || verImpacto.isPending} onClick={() => verImpacto.mutate()}>
              Ver impacto
            </Button>
            <Button disabled={!hayCambio || !motivo.trim() || enviar.isPending} onClick={() => enviar.mutate()}>
              {congelado ? "Pedir aprobación" : "Aplicar cambio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
