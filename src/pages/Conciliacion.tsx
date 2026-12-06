import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, startOfMonth } from "date-fns";
import { CheckCircle2, Loader2, Plus, Undo2, Upload, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader, KPI, KPIFila } from "@/components/Layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import AbonoDialog from "@/components/Cartera/AbonoDialog";
import PagoVariasFacturasDialog from "@/components/Cartera/PagoVariasFacturasDialog";
import { listEmpresasEmisoras, listFacturas, registrarRecaudo } from "@/integrations/supabase/apiCartera";
import {
  CLASE_LABEL,
  conciliar,
  conciliarAutomatico,
  conciliarCon,
  crearCuenta,
  desconciliar,
  importarExtracto,
  listarCuentas,
  listarMovimientos,
  sinBanco,
  sugerencias,
  type Candidato,
  type ClaseMovimiento,
  type MovimientoBanco,
} from "@/integrations/supabase/apiConciliacion";
import { leerExtractoBancolombia, rangoExtracto, soloDigitos, textoDelArchivo } from "@/lib/extractoBancario";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";
import type { FacturaCartera } from "@/types/cartera";

const hoy = () => format(new Date(), "yyyy-MM-dd");
const TIPO_CANDIDATO: Record<Candidato["tipo"], string> = {
  pago: "Pago registrado",
  factura: "Factura abierta",
  cxp: "Cuenta por pagar",
  liquidacion: "Liquidación",
  registro: "Pago de nómina",
};
const TIPO_SIN_BANCO: Record<string, string> = { ...TIPO_CANDIDATO, recaudo: "Recaudo / saldo a favor" };
const EXPLICAR: ClaseMovimiento[] = ["traslado", "gmf", "intereses", "comision", "otro"];

/**
 * Conciliación bancaria (`/conciliacion`, admin y finanzas). Se sube el extracto del banco y cada
 * movimiento se explica con lo que ya está en la app (pagos de clientes, cuentas por pagar, nómina)
 * o a mano; abajo, lo que está en la app y no aparece en el banco. Lo que ContaPyme no hace.
 */
export default function ConciliacionPage() {
  const qc = useQueryClient();
  const archivo = useRef<HTMLInputElement>(null);
  const [cuentaId, setCuentaId] = useState<string | null>(null);
  const [rango, setRango] = useState<[string, string]>([format(startOfMonth(new Date()), "yyyy-MM-dd"), hoy()]);
  const [soloPendientes, setSoloPendientes] = useState(true);
  const [nueva, setNueva] = useState<{ empresa: string; numero: string; nombre: string } | null>(null);
  const [registrando, setRegistrando] = useState<{ mov: MovimientoBanco; factura: FacturaCartera } | null>(null);
  // B1: una entrada del banco que paga varias facturas del mismo cliente.
  const [pagoVarias, setPagoVarias] = useState<MovimientoBanco | null>(null);
  const [explicando, setExplicando] = useState<{ id: string; clase: ClaseMovimiento; notas: string } | null>(null);

  const { data: emisoras = [] } = useQuery({ queryKey: ["cartera-emisoras"], queryFn: listEmpresasEmisoras });
  const cuentas = useQuery({ queryKey: ["cuentas-bancarias"], queryFn: listarCuentas });
  const cuenta = (cuentas.data ?? []).find((c) => c.id === cuentaId) ?? (cuentas.data ?? [])[0] ?? null;

  const movs = useQuery({
    queryKey: ["banco-movimientos", cuenta?.id, rango[0], rango[1]],
    queryFn: () => listarMovimientos(cuenta!.id, rango[0], rango[1]),
    enabled: Boolean(cuenta),
  });
  const sug = useQuery({
    queryKey: ["banco-sugerencias", cuenta?.id, rango[0], rango[1]],
    queryFn: () => sugerencias(cuenta!.id, rango[0], rango[1]),
    enabled: Boolean(cuenta),
  });
  const faltan = useQuery({
    queryKey: ["banco-sin-banco", cuenta?.id, rango[0], rango[1]],
    queryFn: () => sinBanco(cuenta!.id, rango[0], rango[1]),
    enabled: Boolean(cuenta),
  });
  const facturas = useQuery({
    queryKey: ["cartera-facturas", cuenta?.empresa_emisora_id],
    queryFn: () => listFacturas(cuenta!.empresa_emisora_id),
    enabled: Boolean(cuenta),
  });

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["banco-movimientos"] });
    qc.invalidateQueries({ queryKey: ["banco-sugerencias"] });
    qc.invalidateQueries({ queryKey: ["banco-sin-banco"] });
  };

  const crear = useMutation({
    mutationFn: () => crearCuenta({ empresa_emisora_id: nueva!.empresa, numero: nueva!.numero.trim(), nombre: nueva!.nombre.trim() || null, banco: "Bancolombia" }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ["cuentas-bancarias"] });
      setCuentaId(c.id);
      setNueva(null);
      toast.success("Cuenta agregada");
    },
    onError: (e) => toast.error("No se pudo agregar", { description: mensajeError(e) }),
  });

  const subir = useMutation({
    mutationFn: async (f: File) => {
      const leido = leerExtractoBancolombia(await textoDelArchivo(f));
      if (leido.movimientos.length === 0) throw new Error("El archivo no tiene movimientos con el formato de Bancolombia.");
      if (leido.cuenta && soloDigitos(leido.cuenta) !== soloDigitos(cuenta!.numero)) {
        const ok = await confirmar({
          title: `El extracto es de la cuenta ${leido.cuenta}`,
          description: `Estás en la cuenta ${cuenta!.numero}. ¿Cargarlo de todas formas en esta?`,
          confirmText: "Cargar aquí",
        });
        if (!ok) return null;
      }
      const r = await importarExtracto(cuenta!.id, leido.movimientos);
      return { r, rango: rangoExtracto(leido.movimientos), descartadas: leido.descartadas.length };
    },
    onSuccess: (x) => {
      if (!x) return;
      if (x.rango) setRango(x.rango);
      refrescar();
      toast.success(`${x.r.nuevos} movimientos nuevos`, {
        description: `${x.r.repetidos} ya estaban · ${x.r.cargos_banco} cargos del banco explicados solos${x.descartadas ? ` · ${x.descartadas} filas sin leer` : ""}`,
      });
    },
    onError: (e) => toast.error("No se pudo leer el extracto", { description: mensajeError(e) }),
  });

  const auto = useMutation({
    mutationFn: () => conciliarAutomatico(cuenta!.id, rango[0], rango[1]),
    onSuccess: (n) => {
      refrescar();
      toast.success(n ? `${n} movimientos conciliados` : "No hubo coincidencias exactas para conciliar solas");
    },
    onError: (e) => toast.error("No se pudo conciliar", { description: mensajeError(e) }),
  });

  const accion = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: () => {
      refrescar();
      setExplicando(null);
    },
    onError: (e) => toast.error("No se pudo", { description: mensajeError(e) }),
  });

  const lista = useMemo(() => movs.data ?? [], [movs.data]);
  const kpis = useMemo(() => {
    const ent = lista.filter((m) => m.valor > 0).reduce((a, m) => a + m.valor, 0);
    const sal = lista.filter((m) => m.valor < 0).reduce((a, m) => a - m.valor, 0);
    const pend = lista.filter((m) => m.estado === "pendiente");
    return { ent, sal, pend: pend.length, pendValor: pend.reduce((a, m) => a + Math.abs(m.valor), 0), total: lista.length };
  }, [lista]);
  const visibles = soloPendientes ? lista.filter((m) => m.estado === "pendiente") : lista;

  const usar = (m: MovimientoBanco, c: Candidato) => {
    if (c.tipo === "factura") {
      const f = (facturas.data ?? []).find((x) => x.id === c.ids[0]);
      if (!f) return toast.error("No encontré la factura en la cartera.");
      setRegistrando({ mov: m, factura: f });
      return;
    }
    accion.mutate(() => conciliarCon(m.id, c));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conciliación bancaria"
        description="Cada movimiento del banco, explicado con lo que está en la app."
        actions={
          cuenta ? (
            <>
              <Button size="sm" onClick={() => archivo.current?.click()} disabled={subir.isPending}>
                {subir.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
                Subir extracto
              </Button>
              <Button size="sm" variant="outline" onClick={() => auto.mutate()} disabled={auto.isPending || kpis.pend === 0}>
                <Wand2 className="mr-1.5 h-4 w-4" /> Conciliar exactos
              </Button>
            </>
          ) : undefined
        }
      />
      <input
        ref={archivo}
        type="file"
        accept=".csv,.zip,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) subir.mutate(f);
        }}
      />

      {cuentas.error ? (
        <EstadoError error={cuentas.error} onRetry={() => cuentas.refetch()} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {(cuentas.data ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={cuenta?.id === c.id}
              onClick={() => setCuentaId(c.id)}
              className={cn("h-9 rounded-md border px-3 text-[13px]", cuenta?.id === c.id ? "border-primary bg-muted font-medium" : "border-border text-muted-foreground hover:text-foreground")}
            >
              {c.nombre || c.banco} · {c.numero}
              <span className="ml-1.5 text-[12px] text-muted-foreground">{emisoras.find((e) => e.id === c.empresa_emisora_id)?.nombre}</span>
            </button>
          ))}
          {!nueva && (
            <Button size="sm" variant="ghost" onClick={() => setNueva({ empresa: emisoras[0]?.id ?? "", numero: "", nombre: "" })}>
              <Plus className="mr-1 h-4 w-4" /> Cuenta
            </Button>
          )}
        </div>
      )}

      {nueva && (
        <div className="flex flex-wrap items-end gap-3 rounded-md border border-border p-3">
          <div>
            <Label className="text-xs text-muted-foreground">Empresa dueña</Label>
            <select value={nueva.empresa} onChange={(e) => setNueva({ ...nueva, empresa: e.target.value })} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
              {emisoras.map((e) => (
                <option key={e.id} value={e.id}>{e.nombre}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="cta-num" className="text-xs text-muted-foreground">Número (como sale en el extracto)</Label>
            <Input id="cta-num" className="h-9 w-48" value={nueva.numero} placeholder="000-000000-00" onChange={(e) => setNueva({ ...nueva, numero: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="cta-nom" className="text-xs text-muted-foreground">Nombre (opcional)</Label>
            <Input id="cta-nom" className="h-9 w-48" value={nueva.nombre} placeholder="Ahorros Bancolombia" onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} />
          </div>
          <Button size="sm" disabled={!nueva.empresa || soloDigitos(nueva.numero).length < 6 || crear.isPending} onClick={() => crear.mutate()}>Agregar</Button>
          <Button size="sm" variant="ghost" onClick={() => setNueva(null)}>Cancelar</Button>
        </div>
      )}

      {!cuenta && !cuentas.isLoading && !nueva && (
        <p className="rounded-md border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          Agrega la cuenta del banco (empresa y número) para subir su extracto. Hoy se lee el CSV de Bancolombia, suelto o en el .zip que entrega el banco.
        </p>
      )}

      {cuenta && (
        <>
          <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted-foreground">
            <Label htmlFor="con-desde" className="font-normal">Desde</Label>
            <input id="con-desde" type="date" value={rango[0]} onChange={(e) => setRango([e.target.value, rango[1]])} className="h-9 rounded-md border border-input bg-background px-2 text-foreground" />
            <Label htmlFor="con-hasta" className="font-normal">hasta</Label>
            <input id="con-hasta" type="date" value={rango[1]} onChange={(e) => setRango([rango[0], e.target.value])} className="h-9 rounded-md border border-input bg-background px-2 text-foreground" />
            <label className="ml-auto flex items-center gap-2">
              <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} />
              Solo pendientes
            </label>
          </div>

          <KPIFila>
            <KPI kicker="Entró" value={formatCOP(kpis.ent)} />
            <KPI kicker="Salió" value={formatCOP(kpis.sal)} />
            <KPI kicker="Conciliados" value={`${kpis.total - kpis.pend} de ${kpis.total}`} />
            <KPI kicker="Por explicar" value={kpis.pend ? `${kpis.pend} · ${formatCOP(kpis.pendValor)}` : "Nada"} />
          </KPIFila>

          {movs.error ? (
            <EstadoError error={movs.error} onRetry={() => movs.refetch()} />
          ) : movs.isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Cargando…</p>
          ) : lista.length === 0 ? (
            <p className="rounded-md border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
              No hay movimientos del banco en estas fechas. Sube el extracto.
            </p>
          ) : visibles.length === 0 ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4" /> Todo el período está conciliado.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {visibles.map((m) => {
                const cands = sug.data?.get(m.id) ?? [];
                const exp = explicando?.id === m.id ? explicando : null;
                return (
                  <li key={m.id} className="space-y-2 px-3 py-2.5">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="w-20 shrink-0 text-[13px] tabular-nums text-muted-foreground">{formatFecha(m.fecha)}</span>
                      <span className="min-w-0 flex-1 text-sm">{m.descripcion}</span>
                      <span className={cn("text-sm font-semibold tabular-nums", m.valor < 0 && "text-destructive")}>{formatCOP(m.valor)}</span>
                    </div>
                    {m.estado === "conciliado" ? (
                      <div className="flex items-center gap-2 pl-[92px] text-[12px] text-muted-foreground">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {m.clase ? CLASE_LABEL[m.clase] : "Conciliado"}
                        {m.notas && ` · ${m.notas}`}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-1.5 text-[12px]"
                          onClick={async () => {
                            const ok = await confirmar({ title: `¿Desconciliar el movimiento de ${formatCOP(m.valor)}?`, description: m.descripcion, confirmText: "Desconciliar" });
                            if (ok) accion.mutate(() => desconciliar(m.id));
                          }}
                        >
                          <Undo2 className="mr-1 h-3 w-3" /> Deshacer
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 pl-[92px]">
                        {cands.map((c) => (
                          <Button key={c.tipo + c.ids.join()} size="sm" variant={c.exacto && c.tipo !== "factura" ? "secondary" : "outline"} className="h-auto min-h-7 py-1 text-left text-[12px]" disabled={accion.isPending} onClick={() => usar(m, c)}>
                            <span>
                              {c.tipo === "factura" ? "Registrar pago: " : `${TIPO_CANDIDATO[c.tipo]}: `}
                              {c.etiqueta} · {formatCOP(c.valor)}
                              {c.tipo !== "factura" && ` · ${formatFecha(c.fecha)}`}
                            </span>
                          </Button>
                        ))}
                        {m.valor > 0 && !exp && (
                          <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => setPagoVarias(m)}>
                            Pago de varias facturas
                          </Button>
                        )}
                        {m.valor > 0 && !exp && cuenta && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[12px]"
                            onClick={async () => {
                              const ok = await confirmar({
                                title: `¿Dejar ${formatCOP(m.valor)} como recaudo por identificar?`,
                                description: "Queda en Cartera → Saldos a favor hasta que se sepa de qué cliente es y se aplique a sus facturas.",
                                confirmText: "Dejar por identificar",
                              });
                              if (!ok) return;
                              accion.mutate(
                                async () => {
                                  const grupo = await registrarRecaudo({
                                    empresa_emisora_id: cuenta.empresa_emisora_id,
                                    cliente_id: null,
                                    fecha: m.fecha,
                                    monto: m.valor,
                                    metodo: "Transferencia",
                                    referencia: m.descripcion,
                                    notas: null,
                                  });
                                  await conciliar({ movimiento_id: m.id, pago_grupo: grupo });
                                },
                                { onSuccess: () => toast.success("Queda por identificar en Saldos a favor") }
                              );
                            }}
                          >
                            Por identificar
                          </Button>
                        )}
                        {!exp ? (
                          <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => setExplicando({ id: m.id, clase: "traslado", notas: "" })}>
                            Explicar a mano
                          </Button>
                        ) : (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <select aria-label="Qué es" value={exp.clase} onChange={(e) => setExplicando({ ...exp, clase: e.target.value as ClaseMovimiento })} className="h-7 rounded-md border border-input bg-background px-1.5 text-[12px]">
                              {EXPLICAR.map((k) => (
                                <option key={k} value={k}>{CLASE_LABEL[k]}</option>
                              ))}
                            </select>
                            <Input aria-label="Nota" className="h-7 w-56 text-[12px]" placeholder={exp.clase === "otro" ? "Qué es (obligatorio)" : "Nota (opcional)"} value={exp.notas} onChange={(e) => setExplicando({ ...exp, notas: e.target.value })} />
                            <Button size="sm" className="h-7 text-[12px]" disabled={accion.isPending || (exp.clase === "otro" && !exp.notas.trim())} onClick={() => accion.mutate(() => conciliar({ movimiento_id: m.id, clase: exp.clase, notas: exp.notas }))}>
                              Guardar
                            </Button>
                            <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => setExplicando(null)}>Cancelar</Button>
                          </span>
                        )}
                        {cands.length === 0 && !exp && <span className="text-[12px] text-muted-foreground">Sin coincidencias en la app.</span>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">En la app y no en el banco</h2>
            <p className="text-[12px] text-muted-foreground">
              Pagos de clientes (no en efectivo), liquidaciones pagadas y cuentas por pagar pagadas por transferencia, en estas fechas, que ningún movimiento explica.
              Puede ser que no hayan llegado al banco, que estén en otra cuenta o que se registraron con otra fecha o valor.
            </p>
            {(faltan.data ?? []).length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Nada pendiente.</p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border text-sm">
                {(faltan.data ?? []).map((x) => (
                  <li key={x.tipo + x.ids.join()} className="flex flex-wrap items-baseline gap-3 px-3 py-2">
                    <span className="w-20 text-[13px] tabular-nums text-muted-foreground">{formatFecha(x.fecha)}</span>
                    <span className="min-w-0 flex-1">
                      {TIPO_SIN_BANCO[x.tipo]} · {x.etiqueta}
                    </span>
                    <span className="tabular-nums">{formatCOP(x.tipo === "pago" ? x.valor : -x.valor)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <PagoVariasFacturasDialog
        abierto={Boolean(pagoVarias)}
        facturas={facturas.data ?? []}
        prellenar={pagoVarias ? { fecha: pagoVarias.fecha, recibido: pagoVarias.valor, referencia: pagoVarias.descripcion } : undefined}
        onClose={() => setPagoVarias(null)}
        onRegistrado={(grupo) => {
          const mov = pagoVarias!;
          setPagoVarias(null);
          accion.mutate(() => conciliar({ movimiento_id: mov.id, pago_grupo: grupo }), {
            onSuccess: () => toast.success("Pago registrado en varias facturas y conciliado"),
          });
        }}
      />

      <AbonoDialog
        factura={registrando?.factura ?? null}
        prellenar={registrando ? { fecha: registrando.mov.fecha, recibido: registrando.mov.valor, referencia: registrando.mov.descripcion } : undefined}
        onClose={() => setRegistrando(null)}
        onRegistrado={(grupo) => {
          const mov = registrando!.mov;
          setRegistrando(null);
          accion.mutate(() => conciliar({ movimiento_id: mov.id, pago_grupo: grupo }), {
            onSuccess: () => toast.success("Pago registrado y conciliado"),
          });
        }}
      />
    </div>
  );
}
