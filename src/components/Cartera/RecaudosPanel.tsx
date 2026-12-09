import { useMemo, useState } from "react";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  actualizarRecaudo,
  aplicarRecaudo,
  listFacturas,
  listRecaudos,
  registrarRecaudo,
  type Recaudo,
} from "@/integrations/supabase/apiCartera";
import { listClientes } from "@/integrations/supabase/apiClientes";
import type { EmpresaEmisora } from "@/types/cartera";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { fechaCorta, hoyISO, money } from "./formato";

const METODOS = ["Transferencia", "Consignación", "Efectivo", "Cheque", "Otro"];
const num = (s: string) => Number(String(s).replace(/[^\d.]/g, "")) || 0;
const SELECT = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

const ESTADO: Record<Recaudo["estado"], string> = {
  pendiente: "Saldo a favor",
  devolver: "Por devolver",
  devuelto: "Devuelto",
};

/**
 * Saldos a favor y recaudos por identificar (B1). Plata que ya llegó y no está aplicada a una factura:
 * se identifica el cliente, se aplica a sus facturas o se marca para devolver. Solo admin y finanzas.
 */
export default function RecaudosPanel({ emisoras }: { emisoras: EmpresaEmisora[] }) {
  const qc = useQueryClient();
  const [todos, setTodos] = useState(false);
  const [nuevo, setNuevo] = useState<null | { emisora: string; cliente: string; fecha: string; monto: string; metodo: string; referencia: string; notas: string }>(null);
  const [aplicando, setAplicando] = useState<null | { id: string; factura: string; monto: string }>(null);
  const [identificando, setIdentificando] = useState<null | { id: string; cliente: string }>(null);

  const { data: recaudos = [], isLoading } = useQuery({ queryKey: ["recaudos"], queryFn: listRecaudos });
  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes-lista"],
    queryFn: listClientes,
    enabled: Boolean(nuevo) || Boolean(identificando),
  });
  const activo = recaudos.find((r) => r.id === aplicando?.id);
  const { data: facturas = [] } = useQuery({
    queryKey: ["cartera-facturas", activo?.empresa_emisora_id],
    queryFn: () => listFacturas(activo!.empresa_emisora_id),
    enabled: Boolean(activo),
  });
  const abiertas = useMemo(
    () =>
      facturas
        .filter((f) => !f.anulada && f.saldo > 0.5 && (!activo?.cliente_id || f.cliente_id === activo.cliente_id))
        .sort((a, b) => a.fecha_emision.localeCompare(b.fecha_emision)),
    [facturas, activo]
  );

  const visibles = todos ? recaudos : recaudos.filter((r) => r.estado !== "devuelto" && r.disponible > 0.5);
  const totales = useMemo(() => {
    const vivos = recaudos.filter((r) => r.estado !== "devuelto" && r.disponible > 0.5);
    return {
      favor: vivos.filter((r) => r.cliente_id && r.estado === "pendiente").reduce((a, r) => a + r.disponible, 0),
      identificar: vivos.filter((r) => !r.cliente_id).reduce((a, r) => a + r.disponible, 0),
      devolver: vivos.filter((r) => r.estado === "devolver").reduce((a, r) => a + r.disponible, 0),
    };
  }, [recaudos]);

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["recaudos"] });
    qc.invalidateQueries({ queryKey: ["cartera-facturas"] });
    qc.invalidateQueries({ queryKey: ["cartera-resumen"] });
  };
  const accion = useMutation({
    mutationFn: (f: () => Promise<unknown>) => f(),
    onSuccess: () => refrescar(),
    onError: (e) => toast.error("No se pudo", { description: mensajeError(e) }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1">
          <p className="text-sm text-muted-foreground">
            Plata que ya llegó al banco y todavía no está en una factura: pagos de más, anticipos sin evento y consignaciones que no sabemos de quién son.
          </p>
          <p className="text-sm tabular-nums">
            Saldo a favor <strong>{money(totales.favor)}</strong> · Por identificar <strong>{money(totales.identificar)}</strong> · Por devolver{" "}
            <strong>{money(totales.devolver)}</strong>
          </p>
        </div>
        <Button
          size="sm"
          onClick={() =>
            setNuevo({ emisora: emisoras[0]?.id ?? "", cliente: "", fecha: hoyISO(), monto: "", metodo: METODOS[0], referencia: "", notas: "" })
          }
        >
          <Plus className="mr-1.5 h-4 w-4" /> Registrar recaudo
        </Button>
      </div>

      {nuevo && (
        <div className="space-y-3 rounded-md border border-border p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="rec-emisora" className="text-xs text-muted-foreground">Llegó a la cuenta de</Label>
              <select id="rec-emisora" className={SELECT} value={nuevo.emisora} onChange={(e) => setNuevo({ ...nuevo, emisora: e.target.value })}>
                {emisoras.map((e) => (
                  <option key={e.id} value={e.id}>{e.nombre}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="rec-fecha" className="text-xs text-muted-foreground">Fecha</Label>
              <CampoFecha id="rec-fecha" value={nuevo.fecha} onChange={(v) => setNuevo({ ...nuevo, fecha: v })} />
            </div>
            <div>
              <Label htmlFor="rec-monto" className="text-xs text-muted-foreground">Valor</Label>
              <Input id="rec-monto" inputMode="numeric" value={nuevo.monto} onChange={(e) => setNuevo({ ...nuevo, monto: e.target.value })} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="rec-cliente" className="text-xs text-muted-foreground">Cliente</Label>
              <select id="rec-cliente" className={SELECT} value={nuevo.cliente} onChange={(e) => setNuevo({ ...nuevo, cliente: e.target.value })}>
                <option value="">No sé todavía (por identificar)</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>{c.nombre}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="rec-metodo" className="text-xs text-muted-foreground">Método</Label>
              <select id="rec-metodo" className={SELECT} value={nuevo.metodo} onChange={(e) => setNuevo({ ...nuevo, metodo: e.target.value })}>
                {METODOS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="rec-ref" className="text-xs text-muted-foreground">Referencia</Label>
              <Input id="rec-ref" value={nuevo.referencia} onChange={(e) => setNuevo({ ...nuevo, referencia: e.target.value })} />
            </div>
          </div>
          <div>
            <Label htmlFor="rec-notas" className="text-xs text-muted-foreground">Nota</Label>
            <Input id="rec-notas" value={nuevo.notas} onChange={(e) => setNuevo({ ...nuevo, notas: e.target.value })} placeholder="Anticipo de la boda de junio, consignación sin nombre…" />
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setNuevo(null)}>Cancelar</Button>
            <Button
              size="sm"
              disabled={!nuevo.emisora || num(nuevo.monto) <= 0 || accion.isPending}
              onClick={() =>
                accion.mutate(
                  () =>
                    registrarRecaudo({
                      empresa_emisora_id: nuevo.emisora,
                      cliente_id: nuevo.cliente || null,
                      fecha: nuevo.fecha,
                      monto: num(nuevo.monto),
                      metodo: nuevo.metodo,
                      referencia: nuevo.referencia.trim() || null,
                      notas: nuevo.notas.trim() || null,
                    }),
                  { onSuccess: () => setNuevo(null) }
                )
              }
            >
              Registrar
            </Button>
          </div>
        </div>
      )}

      <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Switch checked={todos} onCheckedChange={setTodos} aria-label="Ver también los aplicados y devueltos" />
        Ver también los ya aplicados y devueltos
      </label>

      <div className="rounded-md border border-border">
        {isLoading ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">Cargando…</p>
        ) : visibles.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">No hay saldos a favor ni recaudos por aplicar.</p>
        ) : (
          <ul className="divide-y divide-border">
            {visibles.map((r) => (
              <li key={r.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="w-20 text-[13px] tabular-nums text-muted-foreground">{fechaCorta(r.fecha)}</span>
                  <span className="min-w-0 flex-1 text-sm">
                    <strong className="font-medium">{r.cliente_nombre ?? "Por identificar"}</strong>
                    <span className="text-muted-foreground"> · {r.emisora} · {r.metodo}{r.referencia ? ` · ${r.referencia}` : ""}</span>
                    {r.notas && <span className="block text-[12px] text-muted-foreground">{r.notas}</span>}
                  </span>
                  <span className="text-[12px] text-muted-foreground">{r.cliente_id ? ESTADO[r.estado] : "Por identificar"}</span>
                  <span className="text-sm tabular-nums">
                    <strong>{money(r.disponible)}</strong>
                    {r.aplicado > 0 && <span className="text-muted-foreground"> de {money(r.monto)}</span>}
                  </span>
                </div>

                {r.estado !== "devuelto" && r.disponible > 0.5 && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-[92px]">
                    {aplicando?.id === r.id ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label="Factura"
                          className="h-8 max-w-xs rounded-md border border-input bg-background px-1.5 text-[12px]"
                          value={aplicando.factura}
                          onChange={(e) => {
                            const f = abiertas.find((x) => x.id === e.target.value);
                            setAplicando({ ...aplicando, factura: e.target.value, monto: f ? String(Math.round(Math.min(f.saldo, r.disponible))) : aplicando.monto });
                          }}
                        >
                          <option value="">Elige la factura…</option>
                          {abiertas.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.numero}{r.cliente_id ? "" : ` · ${f.cliente_nombre}`} · saldo {money(f.saldo)}
                            </option>
                          ))}
                        </select>
                        <Input
                          aria-label="Valor a aplicar"
                          className="h-8 w-32 text-right text-[12px]"
                          inputMode="numeric"
                          value={aplicando.monto}
                          onChange={(e) => setAplicando({ ...aplicando, monto: e.target.value })}
                        />
                        <Button
                          size="sm"
                          className="h-8 text-[12px]"
                          disabled={!aplicando.factura || num(aplicando.monto) <= 0 || accion.isPending}
                          onClick={() =>
                            accion.mutate(() => aplicarRecaudo(r.id, aplicando.factura, num(aplicando.monto)), {
                              onSuccess: () => {
                                setAplicando(null);
                                toast.success("Aplicado a la factura");
                              },
                            })
                          }
                        >
                          Aplicar
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => setAplicando(null)}>Cancelar</Button>
                      </span>
                    ) : identificando?.id === r.id ? (
                      <span className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label="Cliente"
                          className="h-8 max-w-xs rounded-md border border-input bg-background px-1.5 text-[12px]"
                          value={identificando.cliente}
                          onChange={(e) => setIdentificando({ ...identificando, cliente: e.target.value })}
                        >
                          <option value="">Elige el cliente…</option>
                          {clientes.map((c) => (
                            <option key={c.id} value={c.id}>{c.nombre}</option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          className="h-8 text-[12px]"
                          disabled={!identificando.cliente || accion.isPending}
                          onClick={() =>
                            accion.mutate(() => actualizarRecaudo(r.id, identificando.cliente, null), { onSuccess: () => setIdentificando(null) })
                          }
                        >
                          Guardar
                        </Button>
                        <Button size="sm" variant="ghost" className="h-8 text-[12px]" onClick={() => setIdentificando(null)}>Cancelar</Button>
                      </span>
                    ) : (
                      <>
                        <Button size="sm" variant="outline" className="h-7 text-[12px]" onClick={() => setAplicando({ id: r.id, factura: "", monto: "" })}>
                          Aplicar a una factura
                        </Button>
                        {!r.cliente_id && (
                          <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => setIdentificando({ id: r.id, cliente: "" })}>
                            Identificar cliente
                          </Button>
                        )}
                        {r.estado === "pendiente" ? (
                          <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => accion.mutate(() => actualizarRecaudo(r.id, null, "devolver"))}>
                            Hay que devolverlo
                          </Button>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-[12px]"
                              onClick={async () => {
                                const ok = await confirmar({
                                  title: `¿Marcar como devueltos ${money(r.disponible)} a ${r.cliente_nombre ?? "este cliente"}?`,
                                  description: "Sale del flujo de caja como pago pendiente.",
                                  confirmText: "Marcar devuelto",
                                });
                                if (ok) accion.mutate(() => actualizarRecaudo(r.id, null, "devuelto"));
                              }}
                            >
                              Marcar devuelto
                            </Button>
                            <Button size="sm" variant="ghost" className="h-7 text-[12px]" onClick={() => accion.mutate(() => actualizarRecaudo(r.id, null, "pendiente"))}>
                              Dejar como saldo a favor
                            </Button>
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
