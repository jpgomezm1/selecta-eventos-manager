/**
 * Piezas funcionales comunes a las cuatro plantillas de la propuesta:
 * foto con respaldo, botón "Pedir un cambio", pedidos enviados, línea de IVA,
 * aceptación, condiciones, barra de "Conversar" y pie.
 */
import { useContext, useState, type ReactNode } from "react";
import { CheckCircle2, Clock, MessageSquarePlus, PencilLine, Plus, XCircle } from "lucide-react";
import { AceptarPropuesta } from "@/components/Cotizador/AceptarPropuesta";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCOP, formatFecha } from "@/lib/formato";
import { admitePedidos, ESTADO_PEDIDO_LABEL, TIPO_PEDIDO_CORTO, type ItemTipoPedido, type PedidoCliente } from "@/lib/pedidosCliente";
import { nombreLegible } from "@/lib/propuestaSecciones";
import { AVISO_PREVIA, LOGO_CLARO_URL, PreviaPropuesta, type VistaPropuesta } from "./tipos";

export type Tono = "claro" | "oscuro";

/* ── Foto con respaldo ──────────────────────────────────────────────────── */

/**
 * Prueba las fuentes en orden (la propia y el respaldo). Si ninguna carga, queda
 * el degradado del contenedor: la diagramación no depende de que exista la foto.
 */
export function FotoPropuesta({
  fuentes,
  alt,
  className,
  degradado = "bg-gradient-to-br from-primary via-primary/85 to-accent-foreground",
  prioridad = false,
  children,
}: {
  fuentes: string[];
  alt: string;
  className?: string;
  degradado?: string;
  prioridad?: boolean;
  children?: ReactNode;
}) {
  const [indice, setIndice] = useState(0);
  const src = fuentes[indice];
  return (
    <div className={cn("relative overflow-hidden", degradado, className)}>
      {src && (
        <img
          key={src}
          src={src}
          alt={alt}
          loading={prioridad ? "eager" : "lazy"}
          decoding="async"
          onError={() => setIndice((n) => n + 1)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {children}
    </div>
  );
}

/* ── Pedir un cambio ────────────────────────────────────────────────────── */

export function BotonPedirCambio({
  item,
  onClick,
  pedidos,
  tono = "claro",
  className,
  compacto = false,
}: {
  /** El ítem: en servicio y logística no se muestra (ver admitePedidos). */
  item: { tipo: ItemTipoPedido };
  onClick: () => void;
  pedidos: PedidoCliente[];
  tono?: Tono;
  className?: string;
  /** Solo el ícono en pantallas pequeñas. */
  compacto?: boolean;
}) {
  const previa = useContext(PreviaPropuesta);
  if (!admitePedidos(item.tipo)) return null;
  const pendientes = pedidos.filter((p) => p.estado === "pendiente").length;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-2", className)}>
      <button
        type="button"
        onClick={onClick}
        disabled={previa}
        title={previa ? AVISO_PREVIA : undefined}
        className={cn(
          "inline-flex min-h-[32px] items-center gap-1 rounded-sm text-xs underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50",
          tono === "claro"
            ? "text-muted-foreground hover:text-foreground focus-visible:ring-ring"
            : "text-sidebar-foreground hover:text-sidebar-primary focus-visible:ring-sidebar-ring"
        )}
      >
        <PencilLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className={cn(compacto && "sr-only sm:not-sr-only")}>Pedir un cambio</span>
      </button>
      {pendientes > 0 && (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
            tono === "claro" ? "bg-accent text-accent-foreground" : "bg-sidebar-accent text-sidebar-primary"
          )}
        >
          <Clock className="h-3 w-3" aria-hidden />
          {pendientes === 1 ? "Pedido enviado" : `${pendientes} pedidos enviados`}
        </span>
      )}
    </span>
  );
}

export function BotonAgregarAlgo({ vista, tono = "claro", className }: { vista: VistaPropuesta; tono?: Tono; className?: string }) {
  const previa = useContext(PreviaPropuesta);
  return (
    <button
      type="button"
      onClick={() => vista.pedirCambio(null)}
      disabled={previa}
      title={previa ? AVISO_PREVIA : undefined}
      className={cn(
        "inline-flex min-h-[44px] items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50",
        tono === "claro"
          ? "border-border bg-card text-foreground hover:bg-accent focus-visible:ring-ring"
          : "border-sidebar-border bg-sidebar-accent text-sidebar-primary hover:bg-sidebar-border focus-visible:ring-sidebar-ring",
        className
      )}
    >
      <Plus className="h-4 w-4" aria-hidden />
      ¿Quieres agregar algo?
    </button>
  );
}

/* ── Pedidos enviados ───────────────────────────────────────────────────── */

const ICONO_ESTADO = { pendiente: Clock, aplicado: CheckCircle2, descartado: XCircle } as const;

export function MisPedidos({ vista, tono = "claro", className }: { vista: VistaPropuesta; tono?: Tono; className?: string }) {
  if (vista.pedidos.length === 0) return null;
  const opcion = (id: string | null) => vista.versiones.find((v) => v.id === id)?.nombre_opcion;
  return (
    <section aria-labelledby="mis-pedidos" className={className}>
      <h2
        id="mis-pedidos"
        className={cn("mb-3 flex items-center gap-2 text-sm font-semibold", tono === "claro" ? "text-foreground" : "text-sidebar-primary")}
      >
        <MessageSquarePlus className="h-4 w-4" aria-hidden /> Tus pedidos de cambio
      </h2>
      <ul className="space-y-2">
        {vista.pedidos.map((p) => {
          const Icono = ICONO_ESTADO[p.estado];
          return (
            <li
              key={p.id}
              className={cn(
                "rounded-md border px-3 py-2 text-sm",
                tono === "claro" ? "border-border bg-card" : "border-sidebar-border bg-sidebar-accent"
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className={tono === "claro" ? "font-medium text-foreground" : "font-medium text-sidebar-primary"}>
                  {TIPO_PEDIDO_CORTO[p.tipo]}
                  {p.item_nombre ? ` · ${nombreLegible(p.item_nombre)}` : ""}
                  {p.tipo === "cantidad" && p.cantidad != null ? ` → ${p.cantidad}` : ""}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 text-xs",
                    p.estado === "descartado"
                      ? tono === "claro" ? "text-muted-foreground" : "text-sidebar-foreground"
                      : tono === "claro" ? "text-primary" : "text-sidebar-primary"
                  )}
                >
                  <Icono className="h-3.5 w-3.5" aria-hidden />
                  {ESTADO_PEDIDO_LABEL[p.estado]}
                </span>
              </div>
              {p.nota && (
                <p className={cn("mt-1 whitespace-pre-line text-xs", tono === "claro" ? "text-muted-foreground" : "text-sidebar-foreground")}>
                  {p.nota}
                </p>
              )}
              <p className={cn("mt-1 text-[11px]", tono === "claro" ? "text-muted-foreground" : "text-sidebar-foreground")}>
                {formatFecha(p.created_at)}
                {opcion(p.version_id) ? ` · ${opcion(p.version_id)}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ── Total: IVA, aceptación, validez ────────────────────────────────────── */

export function LineaIva({ vista, className }: { vista: VistaPropuesta; className?: string }) {
  // QA2 #11 · con precio especial, el cliente ve de dónde sale el total (los renglones suman más)
  const descuento = vista.totales.calculado - vista.totales.total;
  const especial =
    descuento > 0.5 ? (
      <p className={cn("tabular-nums", className)}>
        Suma de los servicios {formatCOP(vista.totales.calculado)} · Precio especial −{formatCOP(descuento)}
      </p>
    ) : null;
  if (vista.iva.mostrarMonto) {
    return (
      <>
        {especial}
        <p className={cn("tabular-nums", className)}>
          Subtotal {formatCOP(vista.iva.base)} · IVA ({vista.ivaPct}%) {formatCOP(vista.iva.iva)}
        </p>
      </>
    );
  }
  return (
    <>
      {especial}
      {vista.iva.nota ? <p className={cn("font-medium", className)}>{vista.iva.nota}</p> : null}
    </>
  );
}

export function Aceptacion({ vista }: { vista: VistaPropuesta }) {
  const previa = useContext(PreviaPropuesta);
  if (!vista.actual) return null;
  if (previa) {
    return (
      <span className="inline-flex flex-col items-center gap-1">
        <Button size="lg" disabled title={AVISO_PREVIA}>
          Acepto esta propuesta
        </Button>
        <span className="text-xs opacity-80">{AVISO_PREVIA}</span>
      </span>
    );
  }
  return (
    <AceptarPropuesta
      token={vista.token}
      versionId={vista.actual.id}
      nombreOpcion={vista.actual.nombre_opcion}
      aceptadaAt={vista.cotizacion.aceptada_at}
    />
  );
}

export function Validez({ vista, className }: { vista: VistaPropuesta; className?: string }) {
  return (
    <div className={className}>
      {vista.validez && <p>Propuesta válida hasta el {vista.validez}.</p>}
      <p className="mt-1 text-xs opacity-90">
        Esta cotización es una estimación y puede ajustarse según los requerimientos finales del evento.
      </p>
    </div>
  );
}

export function Condiciones({ vista, className, titulo = "Condiciones" }: { vista: VistaPropuesta; className?: string; titulo?: string }) {
  if (vista.condiciones.length === 0) return null;
  return (
    <section className={className} aria-label={titulo}>
      <h2 className="kicker mb-3">{titulo}</h2>
      <ul className="space-y-2 text-sm leading-relaxed">
        {vista.condiciones.map((c) => (
          <li key={c} className="flex gap-2">
            <span aria-hidden>·</span>
            <span>{c}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ── Selector de opciones A/B/… ─────────────────────────────────────────── */

export function SelectorOpciones({
  vista,
  className,
  claseBoton,
}: {
  vista: VistaPropuesta;
  className?: string;
  /** Clases del botón según si está activo. */
  claseBoton: (activo: boolean) => string;
}) {
  if (vista.versiones.length < 2) return null;
  return (
    <div role="tablist" aria-label="Opciones de la propuesta" className={className}>
      {vista.versiones.map((v, idx) => {
        const activo = idx === vista.indiceActual;
        return (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={activo}
            onClick={() => vista.cambiarOpcion(idx)}
            className={claseBoton(activo)}
          >
            {v.nombre_opcion}
          </button>
        );
      })}
    </div>
  );
}

/* ── Barra de "Conversar" y WhatsApp ────────────────────────────────────── */

export function BarraConversar({ vista, visible, tono = "claro" }: { vista: VistaPropuesta; visible: boolean; tono?: Tono }) {
  const whatsapp = vista.contacto.tipo === "whatsapp" ? vista.contacto.url : null;
  return (
    <>
      <div
        className="fixed bottom-0 left-0 right-0 z-40 transition-all duration-300"
        style={{ transform: visible ? "translateY(0)" : "translateY(100%)", opacity: visible ? 1 : 0 }}
        aria-hidden={!visible}
      >
        <div
          className={cn(
            "border-t pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-elegant)]",
            tono === "claro" ? "border-border bg-card" : "border-sidebar-border bg-sidebar"
          )}
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-10">
            <div className="min-w-0 flex-1">
              <div className={cn("kicker truncate", tono === "oscuro" && "!text-sidebar-foreground")}>
                {vista.actual?.nombre_opcion ?? "Propuesta"}
                {vista.totales.porInvitado > 0 && (
                  <span className="ml-2 font-mono text-[10px] normal-case tracking-normal">
                    · {formatCOP(vista.totales.porInvitado)}/invitado
                  </span>
                )}
              </div>
              <div className={cn("text-lg font-semibold tabular-nums leading-tight sm:text-xl", tono === "claro" ? "text-primary" : "text-sidebar-primary")}>
                {formatCOP(vista.totalMostrado)}
                {!vista.iva.mostrarMonto && vista.iva.nota && (
                  <span className={cn("ml-2 text-xs font-normal", tono === "claro" ? "text-muted-foreground" : "text-sidebar-foreground")}>
                    {vista.iva.nota}
                  </span>
                )}
              </div>
            </div>
            <a
              href={vista.contacto.url}
              target="_blank"
              rel="noopener noreferrer"
              tabIndex={visible ? 0 : -1}
              className={cn(
                "inline-flex min-h-[44px] shrink-0 items-center gap-2 px-4 py-2 text-sm font-medium transition-colors",
                tono === "claro"
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90"
              )}
            >
              Conversar <span aria-hidden>→</span>
            </a>
          </div>
        </div>
      </div>

      {whatsapp && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Contactar por WhatsApp"
          className="fixed right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-primary shadow-[var(--shadow-elegant)] transition-transform hover:scale-105 active:scale-95 sm:right-7"
          style={{ bottom: visible ? "96px" : "28px", transition: "bottom 0.3s ease, transform 0.15s ease" }}
        >
          <svg viewBox="0 0 24 24" className="h-6 w-6 fill-primary-foreground" aria-hidden>
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
          </svg>
        </a>
      )}
    </>
  );
}

/* ── Pie ────────────────────────────────────────────────────────────────── */

export function PiePropuesta({ vista, tono = "claro", fuenteTitulo }: { vista: VistaPropuesta; tono?: Tono; fuenteTitulo?: string }) {
  const previa = useContext(PreviaPropuesta);
  const oscuro = tono === "oscuro";
  return (
    <footer
      ref={vista.refs.pie}
      className={oscuro ? "border-t border-sidebar-border bg-sidebar text-sidebar-foreground" : "bg-primary text-primary-foreground"}
    >
      <div className="mx-auto max-w-5xl px-4 py-16 text-center sm:px-10 sm:py-20">
        <img src={LOGO_CLARO_URL} alt="Selecta" className="mx-auto mb-6 h-12 sm:h-14" />
        <p className="mx-auto max-w-xl text-xl italic leading-relaxed sm:text-2xl" style={{ fontFamily: fuenteTitulo }}>
          «&nbsp;Todo en buenas manos&nbsp;»
        </p>
        <div className={cn("mx-auto mt-10 h-px w-16", oscuro ? "bg-sidebar-border" : "bg-primary-foreground/30")} />
        <div className="mt-8 space-y-1">
          <span className={cn("kicker block", oscuro ? "!text-sidebar-foreground" : "!text-primary-foreground/80")}>Contacto</span>
          {previa ? (
            <span className="font-mono text-sm">{vista.contacto.etiqueta}</span>
          ) : (
            <a href={vista.contacto.url} target="_blank" rel="noopener noreferrer" className="font-mono text-sm underline-offset-4 hover:underline">
              {vista.contacto.etiqueta}
            </a>
          )}
        </div>
        <div className="mt-12 flex items-center justify-center gap-3 font-mono text-[10px] uppercase tracking-[0.2em] opacity-80">
          <span>Selecta Eventos</span>
          <span className="h-1 w-1 rounded-full bg-current" />
          <span>{new Date().getFullYear()}</span>
          <span className="h-1 w-1 rounded-full bg-current" />
          <span>By Irrelevant</span>
        </div>
      </div>
    </footer>
  );
}
