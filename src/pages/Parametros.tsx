import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/Layout/PageHeader";
import { EstadoError } from "@/components/EstadoError";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { actualizarParametro, listParametros, type Parametro } from "@/integrations/supabase/apiAprobaciones";
import { mensajeError } from "@/lib/errores";
import { formatFecha } from "@/lib/formato";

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
    mutationFn: ({ id, valor }: { id: string; valor: number }) => actualizarParametro(id, valor),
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
    for (const p of data.filter((x) => x.alcance === "global")) {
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
                const actual = String(p.valor);
                const valor = borrador[p.id] ?? actual;
                const n = Number(valor);
                const valido = valor.trim() !== "" && Number.isFinite(n) && n >= 0;
                const cambiado = valor !== actual;
                return (
                  <div key={p.id} className="flex flex-col gap-2 px-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <label htmlFor={`param-${p.id}`} className="text-[14px] font-medium text-foreground">
                        {p.descripcion}
                      </label>
                      <p className="text-[12px] text-muted-foreground">
                        Por defecto: {String(p.valor_por_defecto)} {p.unidad} · Último cambio: {formatFecha(p.updated_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        id={`param-${p.id}`}
                        inputMode="decimal"
                        className="h-9 w-24 text-right tabular-nums"
                        value={valor}
                        onChange={(e) => setBorrador((b) => ({ ...b, [p.id]: e.target.value }))}
                        aria-invalid={!valido}
                      />
                      <span className="w-12 text-[13px] text-muted-foreground">{p.unidad}</span>
                      {String(p.valor) !== String(p.valor_por_defecto) && !cambiado && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Volver al valor por defecto"
                          title="Volver al valor por defecto"
                          onClick={() => setBorrador((b) => ({ ...b, [p.id]: String(p.valor_por_defecto) }))}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={cambiado ? "default" : "ghost"}
                        disabled={!cambiado || !valido || guardar.isPending}
                        onClick={() => guardar.mutate({ id: p.id, valor: n })}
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
