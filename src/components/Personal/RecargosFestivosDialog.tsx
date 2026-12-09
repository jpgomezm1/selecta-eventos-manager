import { useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EstadoError } from "@/components/EstadoError";
import {
  agregarFestivo,
  guardarRegla,
  listFestivos,
  listReglasRecargo,
  quitarFestivo,
  type ReglaRecargo,
  type TipoRecargo,
} from "@/integrations/supabase/apiRecargos";
import { MODALIDADES_COBRO } from "@/types/database";
import { useParametro } from "@/hooks/useParametro";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatFechaLarga } from "@/lib/formato";

const TIPOS: { tipo: TipoRecargo; label: string }[] = [
  { tipo: "nocturno", label: "Nocturno" },
  { tipo: "dominical", label: "Dominical" },
  { tipo: "festivo", label: "Festivo" },
];

function Celda({ r, editable }: { r: ReglaRecargo; editable: boolean }) {
  const qc = useQueryClient();
  const [pct, setPct] = useState(String(r.pct));
  const guardar = useMutation({
    mutationFn: (patch: { pct?: number; activo?: boolean }) => guardarRegla(r.modalidad_cobro, r.tipo, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recargos-reglas"] }),
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });
  return (
    <div className="flex items-center gap-2">
      <Switch
        checked={r.activo}
        disabled={!editable || guardar.isPending}
        onCheckedChange={(v) => guardar.mutate({ activo: v })}
        aria-label={`Recargo ${r.tipo} activo`}
      />
      <Input
        className="h-8 w-16 text-right tabular-nums"
        inputMode="decimal"
        value={pct}
        disabled={!editable}
        onChange={(e) => setPct(e.target.value)}
        onBlur={() => {
          const n = Number(pct.replace(",", "."));
          if (Number.isFinite(n) && n !== r.pct) guardar.mutate({ pct: n });
        }}
        aria-label={`Porcentaje ${r.tipo}`}
      />
      <span className="text-xs text-muted-foreground">%</span>
    </div>
  );
}

/**
 * F2.1.8 · recargos nocturno, dominical y festivo por modalidad (apagados por
 * defecto) y festivos de Colombia. Las reglas las edita administración.
 */
export function RecargosFestivosDialog({ onClose, puedeEditarReglas }: { onClose: () => void; puedeEditarReglas: boolean }) {
  const qc = useQueryClient();
  const [anio, setAnio] = useState(new Date().getFullYear());
  const [nuevaFecha, setNuevaFecha] = useState("");
  const [nuevoNombre, setNuevoNombre] = useState("");
  const ini = useParametro("recargo_nocturno_inicio", "19:00");
  const fin = useParametro("recargo_nocturno_fin", "06:00");
  const reglas = useQuery({ queryKey: ["recargos-reglas"], queryFn: listReglasRecargo });
  const festivos = useQuery({ queryKey: ["festivos", anio], queryFn: () => listFestivos(anio) });

  const agregar = useMutation({
    mutationFn: () => agregarFestivo(nuevaFecha, nuevoNombre.trim()),
    onSuccess: () => {
      setNuevaFecha("");
      setNuevoNombre("");
      qc.invalidateQueries({ queryKey: ["festivos"] });
    },
    onError: (e) => toast.error("No se pudo agregar", { description: mensajeError(e) }),
  });
  const quitar = useMutation({
    mutationFn: quitarFestivo,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["festivos"] }),
    onError: (e) => toast.error("No se pudo quitar", { description: mensajeError(e) }),
  });

  const modalidades = MODALIDADES_COBRO.filter((m) => m.value !== "por_evento");
  const regla = (m: string, t: TipoRecargo) => (reglas.data ?? []).find((r) => r.modalidad_cobro === m && r.tipo === t);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Recargos y festivos</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="recargos">
          <TabsList>
            <TabsTrigger value="recargos">Recargos</TabsTrigger>
            <TabsTrigger value="festivos">Festivos</TabsTrigger>
          </TabsList>
          <TabsContent value="recargos" className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Se suman al pago de la persona sobre el valor de su hora, por las horas de su turno que caen de noche ({String(ini)}–{String(fin)}, se cambia en Parámetros), en domingo o en festivo.
              Vienen apagados; los porcentajes son referencia de ley. La modalidad "por evento" no lleva recargo.
              {!puedeEditarReglas && " Solo administración los cambia."}
            </p>
            {reglas.error ? (
              <EstadoError titulo="No se pudieron cargar las reglas" error={reglas.error} onRetry={() => reglas.refetch()} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="py-1 font-medium">Modalidad</th>
                      {TIPOS.map((t) => <th key={t.tipo} className="py-1 font-medium">{t.label}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {modalidades.map((m) => (
                      <tr key={m.value}>
                        <td className="py-2 pr-3">{m.label}</td>
                        {TIPOS.map((t) => {
                          const r = regla(m.value, t.tipo);
                          return <td key={t.tipo} className="py-2 pr-3">{r ? <Celda r={r} editable={puedeEditarReglas} /> : "—"}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>
          <TabsContent value="festivos" className="space-y-3">
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setAnio(anio - 1)} aria-label="Año anterior">‹</Button>
              <span className="w-14 text-center font-medium tabular-nums">{anio}</span>
              <Button size="sm" variant="outline" onClick={() => setAnio(anio + 1)} aria-label="Año siguiente">›</Button>
              <span className="text-xs text-muted-foreground">Calculados con la Ley Emiliani (2025–2030). Se pueden agregar días a mano.</span>
            </div>
            <div className="max-h-[45vh] divide-y divide-border overflow-y-auto border-y border-border">
              {(festivos.data ?? []).length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Sin festivos cargados para ese año.</p>}
              {(festivos.data ?? []).map((f) => (
                <div key={f.fecha} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
                  <span>
                    <span className="first-letter:uppercase">{formatFechaLarga(f.fecha)}</span>
                    <span className="text-muted-foreground"> · {f.nombre}{f.manual ? " (agregado)" : ""}</span>
                  </span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label={`Quitar ${f.nombre}`}
                    onClick={async () => {
                      if (await confirmar({ title: `¿Quitar el festivo ${f.nombre}?`, confirmText: "Quitar", destructive: true })) quitar.mutate(f.fecha);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <CampoFecha className="w-40" value={nuevaFecha} onChange={(v) => setNuevaFecha(v)} aria-label="Fecha del festivo" />
              <Input className="flex-1" placeholder="Nombre (ej.: día cívico)" value={nuevoNombre} onChange={(e) => setNuevoNombre(e.target.value)} />
              <Button disabled={!nuevaFecha || !nuevoNombre.trim() || agregar.isPending} onClick={() => agregar.mutate()}>
                <Plus className="mr-1 h-4 w-4" />Agregar
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
