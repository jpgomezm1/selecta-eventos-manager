import { useAuth } from "@/hooks/useAuth";
import { ImpactoCambio, type Impacto as ImpactoTipo } from "@/components/Eventos/ImpactoCambio";
import { Fragment, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { PageHeader } from "@/components/Layout/PageHeader";
import { EstadoError } from "@/components/EstadoError";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  listAprobaciones,
  resolverAprobacion,
  soyAprobador,
  TIPO_APROBACION_LABEL,
  type Aprobacion,
} from "@/integrations/supabase/apiAprobaciones";
import { listPerfiles } from "@/integrations/supabase/apiUsuarios";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { confirmar } from "@/lib/confirmar";
import { Link } from "react-router-dom";

const ESTADO: Record<Aprobacion["estado"], { label: string; tono: TonoEstado }> = {
  pendiente: { label: "Pendiente", tono: "warning" },
  aprobada: { label: "Aprobada", tono: "primary" },
  rechazada: { label: "Rechazada", tono: "destructive" },
  vencida: { label: "Vencida", tono: "muted" },
};

/** Muestra el impacto de forma legible: los montos como pesos. */
function Impacto({ a }: { a: Aprobacion }) {
  const filas = Object.entries({ ...a.payload, ...a.impacto }).filter(([k]) => !k.endsWith("_id") && k !== "nueva_fecha"); // la fecha ya va legible en el impacto
  if (filas.length === 0) return null;
  const ROTULOS: Record<string, string> = {
    total_override: "Total propuesto",
    total_actual: "Total actual",
    diferencia: "Diferencia",
    item: "Artículo",
    valor: "Valor que no se cobraría",
    fecha_actual: "Fecha actual",
    fecha_nueva: "Fecha nueva",
    menaje: "Menaje",
    personal_asignado: "Personal asignado",
    con_otro_evento_ese_dia: "Con otro evento ese día",
    rutas_aprobadas_que_cambian: "Rutas ya aprobadas que cambian",
    traslados_directos_que_se_quitan: "Traslados directos que se quitan",
    recargo_de_ley: "Recargo de ley del personal",
  };
  const DINERO = new Set(["total_override", "total_actual", "diferencia", "valor", "delta_precio", "delta_costo"]);
  const etiqueta = (k: string) => ROTULOS[k] ?? k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " ");
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {filas.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{etiqueta(k)}</dt>
          <dd className="tabular-nums">{typeof v === "number" && DINERO.has(k) ? formatCOP(v) : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Bandeja de aprobaciones (F0.4.5). Las aprobadoras resuelven; el resto ve el
 * estado de lo que pidió. La primera respuesta gana (lo garantiza la base).
 */
export default function AprobacionesPage() {
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch } = useQuery({ queryKey: ["aprobaciones"], queryFn: listAprobaciones });
  const { data: aprobador = false } = useQuery({ queryKey: ["soy-aprobador"], queryFn: soyAprobador });
  const { data: perfiles = [] } = useQuery({ queryKey: ["perfiles"], queryFn: listPerfiles });
  const [comentarios, setComentarios] = useState<Record<string, string>>({});
  const { user } = useAuth();
  const nombre = (id: string | null) => perfiles.find((p) => p.user_id === id)?.nombre ?? "Alguien del equipo";

  const resolver = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "aprobada" | "rechazada" }) =>
      resolverAprobacion(id, decision, comentarios[id]),
    onSuccess: (_, { decision }) => {
      qc.invalidateQueries({ queryKey: ["aprobaciones"] });
      qc.invalidateQueries({ queryKey: ["aprobaciones-pendientes"] });
      toast.success(decision === "aprobada" ? "Solicitud aprobada" : "Solicitud rechazada");
    },
    onError: (e) => {
      qc.invalidateQueries({ queryKey: ["aprobaciones"] });
      toast.error("No se pudo resolver", { description: mensajeError(e) });
    },
  });

  if (error) return <EstadoError error={error} onRetry={() => refetch()} />;

  const pendientes = data.filter((a) => a.estado === "pendiente");
  const resueltas = data.filter((a) => a.estado !== "pendiente");

  // Se llama como función (no como <Tarjeta/>): un componente definido aquí adentro se volvía a montar
  // en cada tecla y el comentario perdía el foco después de la primera letra.
  const tarjeta = (a: Aprobacion) => (
    <article className="space-y-3 border-b border-border px-1 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-foreground">{TIPO_APROBACION_LABEL[a.tipo] ?? a.tipo}</p>
          {a.contexto?.titulo && (
            <p className="text-[13px] text-foreground">
              {a.contexto.enlace ? (
                <Link to={a.contexto.enlace} className="underline-offset-2 hover:underline">{a.contexto.titulo}</Link>
              ) : (
                a.contexto.titulo
              )}
              <span className="text-muted-foreground">
                {a.contexto.cliente && ` · ${a.contexto.cliente}`}
                {a.contexto.opcion && ` · ${a.contexto.opcion}`}
                {a.contexto.fecha && ` · ${formatFecha(a.contexto.fecha)}`}
              </span>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {nombre(a.solicitado_por)} · hace {formatDistanceToNow(new Date(a.solicitado_at), { locale: es })}
          </p>
        </div>
        <EstadoPunto tono={ESTADO[a.estado].tono}>{ESTADO[a.estado].label}</EstadoPunto>
      </div>
      <p className="text-sm text-foreground">{a.motivo}</p>
      {a.tipo === "cambio_tardio" ? (
        <ImpactoCambio impacto={a.impacto as unknown as ImpactoTipo} />
      ) : (
        <Impacto a={a} />
      )}
      {a.estado !== "pendiente" && (
        <p className="text-xs text-muted-foreground">
          {ESTADO[a.estado].label} por {nombre(a.resuelto_por)}
          {a.comentario ? ` · "${a.comentario}"` : ""}
        </p>
      )}
      {/* QA 21-dic (hallazgo 18): nadie resuelve lo que pidió; la base también lo impide. */}
      {a.estado === "pendiente" && aprobador && a.solicitado_por === user?.id && (
        <p className="text-[12.5px] text-muted-foreground">La pediste tú: la resuelve otra aprobadora.</p>
      )}
      {a.estado === "pendiente" && aprobador && a.solicitado_por !== user?.id && (
        <div className="space-y-2">
          <Textarea
            aria-label="Comentario"
            placeholder="Comentario (opcional)"
            rows={2}
            value={comentarios[a.id] ?? ""}
            onChange={(e) => setComentarios((c) => ({ ...c, [a.id]: e.target.value }))}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={resolver.isPending}
              onClick={async () => {
                // Recorrido #90 · aprobar confirma y nombra el evento y la plata
                const delta = Number((a.impacto as { delta_precio?: number })?.delta_precio ?? 0);
                const ok = await confirmar({
                  title: `¿Aprobar ${(TIPO_APROBACION_LABEL[a.tipo] ?? "la solicitud").toLowerCase()}${a.contexto?.titulo ? ` · ${a.contexto.titulo}` : ""}${a.contexto?.cliente ? ` (${a.contexto.cliente})` : ""}?`,
                  description: delta ? `El evento ${delta > 0 ? "sube" : "baja"} ${formatCOP(Math.abs(delta))} antes de IVA. Se aplica en el acto.` : "Se aplica en el acto.",
                  confirmText: "Aprobar",
                });
                if (ok) resolver.mutate({ id: a.id, decision: "aprobada" });
              }}
            >
              Aprobar
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={resolver.isPending}
              onClick={async () => {
                // QA2 #21 · rechazar también confirma y nombra la solicitud.
                const ok = await confirmar({
                  title: `¿Rechazar ${(TIPO_APROBACION_LABEL[a.tipo] ?? "la solicitud").toLowerCase()}${a.contexto?.titulo ? ` · ${a.contexto.titulo}` : ""}?`,
                  description: "Quien la pidió recibe el aviso. Si cambia algo, la puede volver a pedir.",
                  confirmText: "Rechazar",
                  destructive: true,
                });
                if (ok) resolver.mutate({ id: a.id, decision: "rechazada" });
              }}
            >
              Rechazar
            </Button>
          </div>
        </div>
      )}
    </article>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Aprobaciones"
        description={
          aprobador
            ? "Excepciones que esperan tu decisión. La primera respuesta es la que vale."
            : "El estado de lo que has pedido."
        }
      />
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <>
          <section className="max-w-3xl">
            <h2 className="border-b border-border pb-2 text-[13px] font-medium text-foreground">
              Pendientes <span className="font-normal tabular-nums text-muted-foreground">{pendientes.length}</span>
            </h2>
            {pendientes.length === 0 ? (
              <p className="border-b border-border px-1 py-4 text-sm text-muted-foreground">No hay solicitudes pendientes.</p>
            ) : (
              pendientes.map((a) => <Fragment key={a.id}>{tarjeta(a)}</Fragment>)
            )}
          </section>
          {resueltas.length > 0 && (
            <section className="max-w-3xl">
              <h2 className="border-b border-border pb-2 text-[13px] font-medium text-foreground">
                Resueltas <span className="font-normal tabular-nums text-muted-foreground">{resueltas.length}</span>
              </h2>
              {resueltas.map((a) => <Fragment key={a.id}>{tarjeta(a)}</Fragment>)}
            </section>
          )}
        </>
      )}
    </div>
  );
}
