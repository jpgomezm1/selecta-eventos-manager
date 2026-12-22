import { useEffect, useState } from "react";
import { listPerfiles } from "@/integrations/supabase/apiUsuarios";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/integrations/supabase/rpc";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { ImpactoCambio, type Impacto } from "./ImpactoCambio";

type PlatoReq = { plato_id: string; nombre: string; cantidad: number; precio_unitario: number };
type PlatoCatalogo = { id: string; nombre: string; precio: number | null; categoria: string | null };
type PersonalReq = { id: string; rol: string; cantidad: number; subtotal: number | null };

/** Datos para decidir qué se hace con la diferencia cuando el evento baja (fn_opciones_baja_evento). */
type OpcionesBaja = {
  tiene_cuotas: boolean;
  diferencia: number;
  pagado: number;
  por_pagar: number;
  pagado_de_mas: number;
  facturado: boolean;
  eventos_destino: { id: string; nombre: string; fecha: string; por_pagar: number }[];
};
/** Datos para decidir cómo se cobra la diferencia cuando el evento sube (fn_opciones_alza_evento). */
type OpcionesAlza = {
  diferencia: number;
  tiene_cuotas: boolean;
  proxima_cuota: { tipo: string; fecha: string; monto: number } | null;
  fecha_cuota_aparte: string;
};
type Destino = "retener" | "descontar" | "saldo_favor" | "devolver" | "cierre" | "sumar_cuota" | "cuota_aparte" | "cortesia";
const DESTINOS_ALZA: Destino[] = ["cierre", "sumar_cuota", "cuota_aparte", "cortesia"];

const opcionesBaja = (eventoId: string, delta: number) =>
  rpc<OpcionesBaja>("fn_opciones_baja_evento", { p_evento_id: eventoId, p_delta: delta });
const opcionesAlza = (eventoId: string, delta: number) =>
  rpc<OpcionesAlza>("fn_opciones_alza_evento", { p_evento_id: eventoId, p_delta: delta });

/**
 * Cambio del evento después de aprobado (F1.2.3): invitados, horario,
 * cantidades de platos, platos nuevos y personal (B4: el personal que escala con los invitados se
 * ajusta solo en la base; aquí se puede corregir). Antes del congelamiento se aplica; congelado, va a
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
  const [personal, setPersonal] = useState<Record<string, string>>({});
  const [nuevoPlato, setNuevoPlato] = useState("");
  const [nuevos, setNuevos] = useState<{ plato_id: string; nombre: string; precio: number }[]>([]);
  const [motivo, setMotivo] = useState("");
  const [impacto, setImpacto] = useState<Impacto | null>(null);
  // Si el evento baja de precio y ya tiene plan de pagos: qué se hace con la diferencia (decisión de JP).
  const [destino, setDestino] = useState<Destino | "">("");
  const [eventoDestino, setEventoDestino] = useState("");
  const baja = impacto != null && impacto.delta_precio < 0;
  const { data: opciones } = useQuery({
    queryKey: ["opciones-baja", eventoId, impacto?.delta_precio],
    enabled: abierto && baja,
    queryFn: () => opcionesBaja(eventoId, impacto!.delta_precio),
  });
  // Si sube: cómo se cobra la diferencia (decisión de JP).
  const alza = impacto != null && impacto.delta_precio > 0;
  const { data: opcAlza } = useQuery({
    queryKey: ["opciones-alza", eventoId, impacto?.delta_precio],
    enabled: abierto && alza,
    queryFn: () => opcionesAlza(eventoId, impacto!.delta_precio),
  });
  // Una opción de bajada no sirve si el cambio ahora sube, y al revés.
  const destinoValido = destino && (alza ? DESTINOS_ALZA.includes(destino) : baja ? !DESTINOS_ALZA.includes(destino) : true);

  const { data: platos = [] } = useQuery({
    queryKey: ["cambio-evento-platos", eventoId], // QA2 #10 · "evento-platos" es de ConsumosPanel, con otra forma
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
  const { data: catalogo = [] } = useQuery({
    queryKey: ["platos-catalogo-cambio"],
    enabled: abierto,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("platos_catalogo").select("id, nombre, precio, categoria, es_subreceta").order("nombre");
      if (error) throw error;
      // Las subrecetas no se venden solas.
      return ((data ?? []) as unknown as (PlatoCatalogo & { es_subreceta: boolean | null })[]).filter((p) => !p.es_subreceta);
    },
  });
  const { data: reqPersonal = [] } = useQuery({
    queryKey: ["evento-personal-req", eventoId],
    enabled: abierto,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("evento_requerimiento_personal")
        .select("id, rol, cantidad, subtotal")
        .eq("evento_id", eventoId)
        .order("rol");
      if (error) throw error;
      return (data ?? []) as PersonalReq[];
    },
  });
  const { data: versiones = [] } = useQuery({
    queryKey: ["evento-versiones", eventoId],
    enabled: abierto,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("evento_versiones")
        .select("numero, motivo, created_at, autor, impacto")
        .eq("evento_id", eventoId)
        .order("numero", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((v) => ({
        numero: v.numero as number,
        motivo: v.motivo as string | null,
        created_at: v.created_at as string,
        autor: v.autor as string | null,
        deltaPrecio: Number((v.impacto as { delta_precio?: number } | null)?.delta_precio ?? 0),
      }));
    },
  });
  // QA2 #17 · el historial dice quién hizo cada cambio y cuánto movió el precio.
  const { data: perfiles = [] } = useQuery({ queryKey: ["perfiles"], queryFn: listPerfiles, enabled: abierto });
  const nombreAutor = (id: string | null) => (id ? perfiles.find((p) => p.user_id === id)?.nombre : null) ?? "—";

  useEffect(() => {
    if (!abierto) return;
    setNInvitados(invitados ? String(invitados) : "");
    setHIni(horaInicio?.slice(0, 5) ?? "");
    setHFin(horaFin?.slice(0, 5) ?? "");
    setCantidades({});
    setPersonal({});
    setNuevoPlato("");
    setNuevos([]);
    setMotivo("");
    setImpacto(null);
    setDestino("");
    setEventoDestino("");
  }, [abierto, invitados, horaInicio, horaFin]);

  const cambio = () => ({
    ...(nInvitados && Number(nInvitados) !== invitados ? { invitados: Number(nInvitados) } : {}),
    ...(hIni && hIni !== horaInicio?.slice(0, 5) ? { hora_inicio: hIni } : {}),
    ...(hFin && hFin !== horaFin?.slice(0, 5) ? { hora_fin: hFin } : {}),
    platos: Object.entries(cantidades)
      .filter(([id, v]) => v !== "" && Number(v) !== (platos.find((p) => p.plato_id === id)?.cantidad ?? 0))
      .map(([plato_id, v]) => ({ plato_id, cantidad: Math.max(0, Number(v)) })),
    personal: Object.entries(personal)
      .filter(([, v]) => v !== "")
      .map(([requerimiento_id, v]) => ({ requerimiento_id, cantidad: Math.max(0, Number(v)) })),
    ...(destinoValido ? { destino_diferencia: destino, ...(destino === "saldo_favor" ? { evento_destino_id: eventoDestino } : {}) } : {}),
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
      // Si el precio cambia y no se ha elegido qué hacer con la diferencia, se muestra la elección primero.
      if (!destinoValido) {
        const imp = await supabase.rpc("fn_impacto_cambio_evento", { p_evento_id: eventoId, p_cambio: cambio() });
        if (imp.error) throw imp.error;
        const i = imp.data as unknown as Impacto;
        if (i.delta_precio < 0 && (await opcionesBaja(eventoId, i.delta_precio)).tiene_cuotas) {
          setImpacto(i);
          throw new Error("El evento baja de precio: elige abajo qué se hace con la diferencia.");
        }
        if (i.delta_precio > 0) {
          setImpacto(i);
          throw new Error("El evento sube de precio: elige abajo cómo se cobra la diferencia.");
        }
      }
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
  const hayCambio = !!(c.invitados || c.hora_inicio || c.hora_fin || c.platos.length || c.personal.length);
  const disponibles = catalogo.filter((p) => !platos.some((x) => x.plato_id === p.id) && !nuevos.some((x) => x.plato_id === p.id));
  const agregarPlato = (id: string) => {
    const p = catalogo.find((x) => x.id === id);
    if (!p) return;
    setNuevos((n) => [...n, { plato_id: p.id, nombre: p.nombre, precio: Number(p.precio ?? 0) }]);
    setCantidades((c) => ({ ...c, [p.id]: nInvitados || String(invitados ?? "") }));
    setNuevoPlato("");
  };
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
            {nuevos.length > 0 && (
              <ul className="divide-y divide-border rounded-md border border-primary/30">
                {nuevos.map((p) => (
                  <li key={p.plato_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="flex-1">
                      {p.nombre} <span className="text-xs text-muted-foreground">(nuevo)</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">{formatCOP(p.precio)} c/u</span>
                    <Input
                      aria-label={`Cantidad de ${p.nombre}`}
                      inputMode="numeric"
                      className="h-8 w-20 text-right tabular-nums"
                      value={cantidades[p.plato_id] ?? ""}
                      onChange={(e) => setCantidades((c) => ({ ...c, [p.plato_id]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-xs"
                      onClick={() => {
                        setNuevos((n) => n.filter((x) => x.plato_id !== p.plato_id));
                        setCantidades(({ [p.plato_id]: _quitado, ...resto }) => resto);
                      }}
                    >
                      Quitar
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <Select value={nuevoPlato} onValueChange={agregarPlato}>
              <SelectTrigger aria-label="Agregar un plato nuevo" className="h-9">
                <SelectValue placeholder="Agregar un plato que el evento no tiene…" />
              </SelectTrigger>
              <SelectContent>
                {disponibles.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nombre} · {formatCOP(Number(p.precio ?? 0))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Si cambian los invitados, los platos por persona se ajustan solos en la misma proporción (mira el impacto). Escribe una cantidad solo para corregirla (0 = quitar el plato). Un plato nuevo entra al precio del catálogo.
            </p>
          </div>

          {reqPersonal.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Personal</p>
              <ul className="divide-y divide-border rounded-md border border-border">
                {reqPersonal.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="flex-1">{p.rol}</span>
                    <Input
                      aria-label={`Cantidad de ${p.rol}`}
                      inputMode="numeric"
                      className="h-8 w-20 text-right tabular-nums"
                      placeholder={String(p.cantidad)}
                      value={personal[p.id] ?? ""}
                      onChange={(e) => setPersonal((c) => ({ ...c, [p.id]: e.target.value }))}
                    />
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                Si cambian los invitados, meseros, barman, parrilleros, servicio de alimentos y stewards se ajustan solos en la misma proporción
                (mira el impacto). Escribe una cantidad solo para corregirla.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cambio-motivo">Motivo *</Label>
            <Textarea id="cambio-motivo" rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: el cliente confirmó 20 invitados más" />
          </div>

          {impacto && <ImpactoCambio impacto={impacto} />}

          {baja && opciones?.tiene_cuotas && (
            <div className="space-y-2 rounded-md border border-border p-3 text-sm">
              <p className="font-medium">
                El evento baja {formatCOP(opciones.diferencia)} con IVA. ¿Qué se hace con la diferencia?
              </p>
              <p className="text-xs text-muted-foreground">
                El cliente ha pagado {formatCOP(opciones.pagado)} y le faltan {formatCOP(opciones.por_pagar)}.
                {opciones.pagado_de_mas >= 1 && ` Con el precio nuevo, pagó ${formatCOP(opciones.pagado_de_mas)} de más.`}
              </p>
              <Select value={destino} onValueChange={(v) => setDestino(v as Destino)}>
                <SelectTrigger aria-label="Qué se hace con la diferencia">
                  <SelectValue placeholder="Elige una opción" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="retener">No se devuelve: se cobra lo acordado</SelectItem>
                  <SelectItem value="descontar" disabled={opciones.pagado_de_mas >= 1}>
                    Se descuenta de lo que falta por pagar
                  </SelectItem>
                  <SelectItem value="saldo_favor" disabled={opciones.pagado_de_mas < 1 || opciones.eventos_destino.length === 0}>
                    Saldo a favor para otro evento del cliente
                  </SelectItem>
                  <SelectItem value="devolver" disabled={opciones.pagado_de_mas < 1}>
                    Se le devuelve al cliente
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {opciones.pagado_de_mas >= 1
                  ? "Lo que falta por pagar no alcanza para descontar toda la diferencia."
                  : "El cliente no ha pagado de más: no hay nada que pasar a otro evento ni que devolver."}
                {opciones.pagado_de_mas >= 1 && opciones.eventos_destino.length === 0 && " El cliente no tiene otro evento con saldo por pagar."}
              </p>
              {destino === "saldo_favor" && (
                <Select value={eventoDestino} onValueChange={setEventoDestino}>
                  <SelectTrigger aria-label="Evento que recibe el saldo">
                    <SelectValue placeholder="Evento que recibe el saldo" />
                  </SelectTrigger>
                  <SelectContent>
                    {opciones.eventos_destino.map((e) => (
                      <SelectItem key={e.id} value={e.id} disabled={e.por_pagar + 0.5 < opciones.pagado_de_mas}>
                        {e.nombre} · {formatFecha(e.fecha)} · le faltan {formatCOP(e.por_pagar)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {opciones.facturado && destino && destino !== "retener" && (
                <p className="text-xs text-warning">El evento ya tiene factura: finanzas tendrá que hacer la nota crédito.</p>
              )}
            </div>
          )}

          {alza && opcAlza && (
            <div className="space-y-2 rounded-md border border-border p-3 text-sm">
              <p className="font-medium">El evento sube {formatCOP(opcAlza.diferencia)} con IVA. ¿Cómo se cobra la diferencia?</p>
              <Select value={DESTINOS_ALZA.includes(destino as Destino) ? destino : ""} onValueChange={(v) => setDestino(v as Destino)}>
                <SelectTrigger aria-label="Cómo se cobra la diferencia">
                  <SelectValue placeholder="Elige una opción" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cierre">Se cobra al cierre</SelectItem>
                  <SelectItem value="sumar_cuota" disabled={!opcAlza.proxima_cuota}>
                    Se suma a lo que falta por pagar
                    {opcAlza.proxima_cuota && ` (cuota del ${formatFecha(opcAlza.proxima_cuota.fecha)})`}
                  </SelectItem>
                  <SelectItem value="cuota_aparte" disabled={!opcAlza.tiene_cuotas}>
                    Cuota aparte que vence el {formatFecha(opcAlza.fecha_cuota_aparte)}
                  </SelectItem>
                  <SelectItem value="cortesia">Cortesía: no se cobra</SelectItem>
                </SelectContent>
              </Select>
              {!opcAlza.proxima_cuota && (
                <p className="text-xs text-muted-foreground">No queda una cuota pendiente sin factura a la cual sumarlo.</p>
              )}
              {destino === "cortesia" && (
                <p className="text-xs text-warning">
                  No se le cobra al cliente: en el margen sale como descuento. Va a aprobación (Catalina o Sandra) aunque el evento no esté congelado.
                </p>
              )}
            </div>
          )}

          {versiones.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">Historial de cambios ({versiones.length})</summary>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {versiones.map((v) => (
                  <li key={v.numero}>
                    Cambio {v.numero} · {formatFecha(v.created_at)} · {nombreAutor(v.autor)}
                    {Math.round(v.deltaPrecio) !== 0 && ` · ${v.deltaPrecio > 0 ? "+" : "−"}${formatCOP(Math.abs(v.deltaPrecio))}`} · {v.motivo}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={!hayCambio || verImpacto.isPending} onClick={() => verImpacto.mutate()}>
              Ver impacto
            </Button>
            <Button
              disabled={!hayCambio || !motivo.trim() || enviar.isPending || (destino === "saldo_favor" && !eventoDestino)}
              onClick={() => enviar.mutate()}
            >
              {congelado || (alza && destino === "cortesia") ? "Pedir aprobación" : "Aplicar cambio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
