import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/Layout/PageHeader";
import { EstadoError } from "@/components/EstadoError";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmar } from "@/lib/confirmar";
import { Button } from "@/components/ui/button";
import { actualizarParametro, listParametros, type Parametro } from "@/integrations/supabase/apiAprobaciones";
import { mensajeError } from "@/lib/errores";
import { formatFecha } from "@/lib/formato";

/** Los que se editan en su propia pantalla (saldo en bancos: Flujo de caja; corte de compras: decisión fija). */
const OCULTOS = new Set(["caja_saldo_inicial", "caja_saldo_fecha", "compras_pagadas_hasta", "proveedor_fuentes_precio"]);

type Tipo = "numero" | "correos" | "hora" | "fecha" | "texto" | "telefono" | "opcion";

/** QA 21-dic (hallazgo 42): los parámetros de 1 o 0 se eligen con palabras. */
function opcionesDe(p: Parametro): { uno: string; cero: string } | null {
  const m = /^1 = (.+?) · 0 = (.+)$/.exec(p.unidad ?? "");
  if (m) return { uno: m[1].charAt(0).toUpperCase() + m[1].slice(1), cero: m[2].charAt(0).toUpperCase() + m[2].slice(1) };
  return p.unidad === "0/1" ? { uno: "Sí", cero: "No" } : null;
}

const tipoDe = (p: Parametro): Tipo =>
  opcionesDe(p) ? "opcion" : p.unidad === "correos" ? "correos" : p.unidad === "HH:MM" ? "hora" : p.unidad === "fecha" ? "fecha" : p.unidad === "texto" ? "texto" : p.unidad === "telefono" ? "telefono" : "numero";
const texto = (v: unknown) => (v == null ? "" : String(v));
const CORREO = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Valida lo escrito según el tipo y devuelve el valor a guardar (o null si no sirve). */
function aValor(tipo: Tipo, s: string): number | string | null {
  const t = s.trim();
  if (tipo === "opcion") return t === "1" ? 1 : t === "0" ? 0 : null;
  if (tipo === "numero") {
    const n = Number(t);
    return t !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (tipo === "correos") {
    const lista = t.split(/[,;\s]+/).filter(Boolean);
    return lista.every((c) => CORREO.test(c)) ? lista.join(", ") : null;
  }
  // Recorrido #62 · textos del enlace de turno y teléfono de contacto.
  if (tipo === "texto") return t.length > 0 ? t : null;
  if (tipo === "telefono") return t === "" || /^[+\d][\d\s-]{6,}$/.test(t) ? t : null;
  if (tipo === "hora") return /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : null;
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

/**
 * Parámetros del negocio (F0.4.2): plazos, porcentajes y márgenes que la app
 * usa por defecto. Solo administración y finanzas los editan. Cada cambio
 * queda en el historial.
 */
export default function ParametrosPage() {
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["parametros"], queryFn: listParametros });
  const [borrador, setBorrador] = useState<Record<string, string>>({});

  const guardar = useMutation({
    mutationFn: ({ id, valor }: { id: string; valor: number | string }) => actualizarParametro(id, valor),
    onSuccess: (_, { id }) => {
      qc.invalidateQueries({ queryKey: ["parametros"] });
      setBorrador((b) => {
        const { [id]: _quitado, ...resto } = b;
        return resto;
      });
      toast.success("Parámetro guardado");
    },
    onError: (e) => toast.error("No se pudo guardar", { description: mensajeError(e) }),
  });

  const porArea = useMemo(() => {
    const m = new Map<string, Parametro[]>();
    for (const p of data.filter((x) => x.alcance === "global" && !OCULTOS.has(x.clave))) {
      m.set(p.area, [...(m.get(p.area) ?? []), p]);
    }
    return [...m.entries()];
  }, [data]);

  if (error) return <EstadoError error={error} onRetry={() => refetch()} />;

  return (
    <div className="space-y-8">
      <PageHeader
        kicker="Ajustes"
        title="Parámetros"
        description="Los valores que la app usa por defecto. Las excepciones a cada caso se piden a Catalina o Sandra."
      />
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : (
        porArea.map(([area, params]) => (
          <section key={area}>
            <h2 className="text-[15px] font-semibold first-letter:uppercase">{area}</h2>
            <div className="mt-2 divide-y divide-border border-y border-border">
              {params.map((p) => {
                const tipo = tipoDe(p);
                const actual = texto(p.valor);
                const valor = borrador[p.id] ?? actual;
                const nuevo = aValor(tipo, valor);
                const valido = nuevo !== null;
                const cambiado = valor !== actual;
                return (
                  <div key={p.id} className="flex flex-col gap-2 px-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <label htmlFor={`param-${p.id}`} className="text-[14px] font-medium text-foreground">
                        {p.descripcion}
                      </label>
                      <p className="text-[12px] text-muted-foreground">
                        {tipo === "texto" || tipo === "telefono" || tipo === "opcion" ? "" : `Por defecto: ${String(p.valor_por_defecto)} ${p.unidad} · `}Último cambio: {formatFecha(p.updated_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {tipo === "opcion" ? (
                        <Select value={valor} onValueChange={(v) => setBorrador((b) => ({ ...b, [p.id]: v }))}>
                          <SelectTrigger id={`param-${p.id}`} className="h-9 w-56"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">{opcionesDe(p)!.uno}</SelectItem>
                            <SelectItem value="0">{opcionesDe(p)!.cero}</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : (
                      <Input
                        id={`param-${p.id}`}
                        type={tipo === "hora" ? "time" : tipo === "fecha" ? "date" : "text"}
                        inputMode={tipo === "numero" ? "decimal" : tipo === "correos" ? "email" : tipo === "telefono" ? "tel" : undefined}
                        placeholder={tipo === "correos" ? "gerencia@…, socio@…" : undefined}
                        className={tipo === "texto" ? "h-9 w-full sm:w-[28rem]" : tipo === "correos" ? "h-9 w-72" : tipo === "numero" ? "h-9 w-24 text-right tabular-nums" : "h-9 w-36"}
                        value={valor}
                        onChange={(e) => setBorrador((b) => ({ ...b, [p.id]: e.target.value }))}
                        aria-invalid={!valido}
                      />
                      )}
                      {tipo !== "texto" && tipo !== "telefono" && tipo !== "opcion" && <span className="w-12 text-[13px] text-muted-foreground">{p.unidad}</span>}
                      {texto(p.valor) !== texto(p.valor_por_defecto) && !cambiado && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Volver al valor por defecto"
                          title="Volver al valor por defecto"
                          onClick={() => setBorrador((b) => ({ ...b, [p.id]: texto(p.valor_por_defecto) }))}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={cambiado ? "default" : "ghost"}
                        disabled={!cambiado || !valido || guardar.isPending}
                        onClick={async () => {
                          if (nuevo === null) return;
                          if (
                            p.clave === "cobranza_automatica" &&
                            nuevo === 1 &&
                            !(await confirmar({
                              title: "¿Enviar los correos de cobro solos?",
                              description: "Desde ahora los recordatorios de pago salen a los clientes sin pasar por la bandeja de revisión.",
                              confirmText: "Sí, que salgan solos",
                              destructive: true,
                            }))
                          )
                            return;
                          guardar.mutate({ id: p.id, valor: nuevo });
                        }}
                      >
                        Guardar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
