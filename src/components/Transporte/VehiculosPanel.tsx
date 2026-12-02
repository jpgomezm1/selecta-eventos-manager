import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { hasAnyRole } from "@/types/roles";
import { formatCOP, formatNumero } from "@/lib/formato";
import { listPersonal } from "@/integrations/supabase/apiPersonal";
import { UsuarioConductor } from "@/components/Transporte/UsuarioConductor";
import {
  DIAS_PICO_PLACA,
  capacidadUtil,
  guardarVehiculo,
  listarDepositos,
  listarVehiculos,
  type Vehiculo,
  type VehiculoInput,
} from "@/integrations/supabase/apiVehiculos";

const NUEVO: VehiculoInput = {
  nombre: "",
  placa: null,
  tipo: "propio",
  capacidad_m3: 14,
  capacidad_kg: 3000,
  factor_llenado: 0.85,
  costo_km: 456,
  costo_hora_conductor: 11038,
  costo_hora_desgaste: 6700,
  conductor_id: null,
  deposito_base_id: null,
  dia_pico_placa: null,
  apto_alimentos: true,
  activo: true,
  notas: null,
  categoria_peaje: 3,
};

const NINGUNO = "__ninguno__";

/** Categorías de peaje más usadas en Antioquia (el recibo del peaje dice cuál cobran). */
const CATEGORIAS_PEAJE: Array<[number, string]> = [
  [1, "Automóvil o camioneta"],
  [2, "Bus o buseta"],
  [3, "Camión pequeño de dos ejes"],
  [4, "Camión grande de dos ejes"],
  [5, "Camión de tres o cuatro ejes"],
  [6, "Camión de cinco ejes"],
];

/** F2.4.1 · flota: capacidad, costos y restricciones de cada vehículo. */
export function VehiculosPanel() {
  const { roles } = useAuth();
  const puedeEditar = hasAnyRole(roles, ["admin", "logistica"]);
  const qc = useQueryClient();
  const [edicion, setEdicion] = useState<{ id: string | null; datos: VehiculoInput } | null>(null);

  const { data: vehiculos = [], isLoading } = useQuery({ queryKey: ["vehiculos"], queryFn: listarVehiculos });
  const { data: depositos = [] } = useQuery({ queryKey: ["depositos"], queryFn: listarDepositos, enabled: !!edicion });
  const { data: personal = [] } = useQuery({ queryKey: ["personal"], queryFn: listPersonal, enabled: !!edicion });

  const guardar = useMutation({
    mutationFn: () => guardarVehiculo(edicion!.id, edicion!.datos),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["vehiculos"] });
      toast.success(edicion?.id ? "Vehículo actualizado" : "Vehículo agregado");
      setEdicion(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const abrir = (v?: Vehiculo) => {
    if (!v) return setEdicion({ id: null, datos: { ...NUEVO, deposito_base_id: depositos[0]?.id ?? null } });
    const { id, conductor: _c, deposito_base: _d, ...datos } = v;
    setEdicion({ id, datos });
  };

  const set = <K extends keyof VehiculoInput>(k: K, v: VehiculoInput[K]) =>
    setEdicion((e) => (e ? { ...e, datos: { ...e.datos, [k]: v } } : e));
  const num = (k: keyof VehiculoInput, factor = 1) => (ev: React.ChangeEvent<HTMLInputElement>) =>
    set(k, (Number(ev.target.value) / factor) as never);

  const d = edicion?.datos;
  const invalido = !d || !d.nombre.trim() || d.capacidad_m3 <= 0 || d.capacidad_kg <= 0 || d.factor_llenado <= 0 || d.factor_llenado > 1;

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Flota</h2>
          <p className="text-[13px] text-muted-foreground">
            Capacidad y costos que usa el cálculo del transporte. Los valores iniciales son supuestos: confirmar placa, pico y placa y capacidad real.
          </p>
        </div>
        {puedeEditar && (
          <Button size="sm" onClick={() => abrir()}>
            <Plus className="mr-1.5 h-3.5 w-3.5" /> Vehículo
          </Button>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm italic text-muted-foreground">Cargando flota…</p>
      ) : vehiculos.length === 0 ? (
        <p className="border-y border-border px-4 py-8 text-center text-[13px] text-muted-foreground">No hay vehículos registrados.</p>
      ) : (
        <div className="grid gap-x-10 border-t border-border md:grid-cols-2">
          {vehiculos.map((v) => (
            <div key={v.id} className={`border-b border-border py-4 ${v.activo ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                  <span className="text-[14px] font-medium text-foreground">{v.nombre}</span>
                  <span className="text-[12.5px] tabular-nums text-muted-foreground">{v.placa ?? "sin placa"}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {v.tipo === "apoyo" && <EstadoPunto tono="warning">Apoyo</EstadoPunto>}
                  {!v.activo && <EstadoPunto tono="muted">Inactivo</EstadoPunto>}
                  {puedeEditar && (
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => abrir(v)} aria-label={`Editar ${v.nombre}`}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[12.5px]">
                <dt className="text-muted-foreground">Capacidad útil</dt>
                <dd>{formatNumero(capacidadUtil(v))} m³ de {formatNumero(v.capacidad_m3)} · {formatNumero(v.capacidad_kg)} kg</dd>
                <dt className="text-muted-foreground">Costo por km</dt>
                <dd>{formatCOP(v.costo_km)}</dd>
                <dt className="text-muted-foreground">Costo por hora</dt>
                <dd>{formatCOP(v.costo_hora_conductor + v.costo_hora_desgaste)} (conductor + desgaste)</dd>
                <dt className="text-muted-foreground">Conductor</dt>
                <dd>{v.conductor ?? "Sin asignar"}</dd>
                <dt className="text-muted-foreground">Sale de</dt>
                <dd>{v.deposito_base ?? "—"}</dd>
                <dt className="text-muted-foreground">Pico y placa</dt>
                <dd className={v.dia_pico_placa ? "" : "text-warning"}>{v.dia_pico_placa ? DIAS_PICO_PLACA[v.dia_pico_placa] : "Por confirmar"}</dd>
                <dt className="text-muted-foreground">Peajes</dt>
                <dd>Categoría {v.categoria_peaje}</dd>
                <dt className="text-muted-foreground">Lleva alimentos</dt>
                <dd>{v.apto_alimentos ? "Sí" : "No"}</dd>
              </dl>
              {v.notas && <p className="mt-2 text-xs text-muted-foreground">{v.notas}</p>}
              {v.tipo === "propio" && <UsuarioConductor vehiculoId={v.id} editable={puedeEditar} />}
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!edicion} onOpenChange={(o) => !o && setEdicion(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{edicion?.id ? `Editar ${edicion.datos.nombre}` : "Nuevo vehículo"}</DialogTitle>
          </DialogHeader>
          {d && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <Campo label="Nombre"><Input value={d.nombre} onChange={(e) => set("nombre", e.target.value)} /></Campo>
              <Campo label="Placa"><Input value={d.placa ?? ""} onChange={(e) => set("placa", e.target.value)} placeholder="ABC123" /></Campo>
              <Campo label="Tipo">
                <Select value={d.tipo} onValueChange={(v) => set("tipo", v as VehiculoInput["tipo"])}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="propio">Propio</SelectItem>
                    <SelectItem value="apoyo">De apoyo (alquilado)</SelectItem>
                  </SelectContent>
                </Select>
              </Campo>
              <Campo label="Pico y placa">
                <Select value={d.dia_pico_placa ? String(d.dia_pico_placa) : NINGUNO} onValueChange={(v) => set("dia_pico_placa", v === NINGUNO ? null : Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NINGUNO}>Por confirmar</SelectItem>
                    {[1, 2, 3, 4, 5].map((n) => <SelectItem key={n} value={String(n)}>{DIAS_PICO_PLACA[n]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Campo>
              <Campo label="Categoría de peaje">
                <Select value={String(d.categoria_peaje)} onValueChange={(v) => set("categoria_peaje", Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIAS_PEAJE.map(([n, t]) => <SelectItem key={n} value={String(n)}>{`${n} · ${t}`}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Campo>
              <Campo label="Capacidad (m³)"><Input type="number" min={0} step="0.5" value={d.capacidad_m3} onChange={num("capacidad_m3")} /></Campo>
              <Campo label="Capacidad (kg)"><Input type="number" min={0} step="100" value={d.capacidad_kg} onChange={num("capacidad_kg")} /></Campo>
              <Campo label="Llenado real (%)"><Input type="number" min={1} max={100} value={Math.round(d.factor_llenado * 100)} onChange={num("factor_llenado", 100)} /></Campo>
              <Campo label="Costo por km"><Input type="number" min={0} value={d.costo_km} onChange={num("costo_km")} /></Campo>
              <Campo label="Conductor por hora"><Input type="number" min={0} value={d.costo_hora_conductor} onChange={num("costo_hora_conductor")} /></Campo>
              <Campo label="Desgaste por hora"><Input type="number" min={0} value={d.costo_hora_desgaste} onChange={num("costo_hora_desgaste")} /></Campo>
              <Campo label="Conductor fijo">
                <Select value={d.conductor_id ?? NINGUNO} onValueChange={(v) => set("conductor_id", v === NINGUNO ? null : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NINGUNO}>Sin asignar</SelectItem>
                    {personal.map((p) => <SelectItem key={p.id} value={p.id}>{p.nombre_completo}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Campo>
              <Campo label="Sale de">
                <Select value={d.deposito_base_id ?? NINGUNO} onValueChange={(v) => set("deposito_base_id", v === NINGUNO ? null : v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NINGUNO}>—</SelectItem>
                    {depositos.map((x) => <SelectItem key={x.id} value={x.id}>{x.nombre}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Campo>
              <label className="col-span-2 flex items-center gap-2">
                <Switch checked={d.apto_alimentos} onCheckedChange={(v) => set("apto_alimentos", v)} /> Puede llevar alimentos
              </label>
              <label className="col-span-2 flex items-center gap-2">
                <Switch checked={d.activo} onCheckedChange={(v) => set("activo", v)} /> Activo (disponible para programar)
              </label>
              <div className="col-span-2">
                <Campo label="Notas"><Textarea rows={2} value={d.notas ?? ""} onChange={(e) => set("notas", e.target.value)} /></Campo>
              </div>
              <p className="col-span-2 text-xs text-muted-foreground">
                Capacidad útil: {formatNumero(capacidadUtil(d))} m³ · costo por hora {formatCOP(d.costo_hora_conductor + d.costo_hora_desgaste)}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdicion(null)}>Cancelar</Button>
            <Button disabled={invalido || guardar.isPending} onClick={() => guardar.mutate()}>
              {guardar.isPending ? "Guardando…" : "Guardar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}
