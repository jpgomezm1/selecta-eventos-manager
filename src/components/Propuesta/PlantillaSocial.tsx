/**
 * Plantilla Social (cumpleaños, grados, aniversarios): cálida, tarjetas
 * redondeadas, secciones cortas (se despliegan si son largas) y fotos de ambiente.
 */
import { useState } from "react";
import { precioItem, precioSeccion } from "@/lib/propuestaSecciones";
import { CalendarDays, MapPin, PartyPopper, Users } from "lucide-react";
import { formatCOP, formatPrecioLinea } from "@/lib/formato";
import { fotoElegida, fuentesImagen, IMAGENES_PROPUESTA } from "@/lib/propuestaImagenes";
import { nombreLegible, type ItemPropuesta, type SeccionPropuesta } from "@/lib/propuestaSecciones";
import { cn } from "@/lib/utils";
import {
  Aceptacion,
  BotonAgregarAlgo,
  BotonPedirCambio,
  Condiciones,
  FotoPropuesta,
  LineaIva,
  MisPedidos,
  SelectorOpciones,
  Validez,
} from "./compartido";
import { BandaPatron, Ilustracion, ILUSTRACION_SECCION, MarcoPatron } from "./marca";
import { FUENTES, LOGO_CLARO_URL, type VistaPropuesta } from "./tipos";

const F = FUENTES.social;
const VISIBLES = 5;
const estiloTitulo = { fontFamily: F.titulo, fontVariationSettings: '"SOFT" 100, "opsz" 72' } as const;

function FilaItem({ vista, item }: { vista: VistaPropuesta; item: ItemPropuesta }) {
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-base text-foreground">
          {nombreLegible(item.nombre)}
          {item.cantidad > 1 && (
            <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-xs tabular-nums text-accent-foreground">× {item.cantidad}</span>
          )}
        </span>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{precioItem(item)}</span>
      </div>
      <BotonPedirCambio item={item} onClick={() => vista.pedirCambio(item)} pedidos={vista.pedidosDe(item)} />
    </li>
  );
}

function TarjetaSeccion({ vista, seccion, ancha }: { vista: VistaPropuesta; seccion: SeccionPropuesta; ancha?: boolean }) {
  const [abierta, setAbierta] = useState(false);
  const total = seccion.items.length;
  const grupos = seccion.grupos ?? [{ categoria: "otro" as const, titulo: "", items: seccion.items }];

  // Corta la lista a VISIBLES ítems en total (sumando grupos) mientras no se despliegue.
  let restantes = abierta ? Infinity : VISIBLES;
  const recortados = grupos
    .map((g) => {
      const items = g.items.slice(0, Math.max(0, restantes));
      restantes -= items.length;
      return { ...g, items };
    })
    .filter((g) => g.items.length > 0);

  return (
    <section className={cn("rounded-3xl bg-card p-5 shadow-[var(--shadow-soft)] sm:p-7", ancha && "md:col-span-2")}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="flex items-center gap-3 text-2xl text-foreground" style={estiloTitulo}>
          <Ilustracion nombre={ILUSTRACION_SECCION[seccion.clave]} className="h-9 w-9 text-selecta-petalo-oscuro" />
          {seccion.titulo}
        </h2>
        <span className="text-sm tabular-nums text-primary">{precioSeccion(seccion)}</span>
      </div>
      <div className={cn("mt-3", ancha && "md:columns-2 md:gap-10")}>
        {recortados.map((g) => (
          <div key={g.categoria} className="break-inside-avoid">
            {g.titulo && seccion.grupos && seccion.grupos.length > 1 && (
              <p className="kicker mt-3 !text-primary">{g.titulo}</p>
            )}
            <ul className="divide-y divide-border/70">
              {g.items.map((it) => (
                <FilaItem key={it.clave} vista={vista} item={it} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      {total > VISIBLES && (
        <button
          type="button"
          onClick={() => setAbierta((v) => !v)}
          aria-expanded={abierta}
          className="mt-2 min-h-[44px] text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {abierta ? "Ver menos" : `Ver todo (${total})`}
        </button>
      )}
    </section>
  );
}

export function PlantillaSocial({ vista }: { vista: VistaPropuesta }) {
  const { cotizacion } = vista;
  const chips = [
    vista.fechaLarga && { icono: CalendarDays, v: vista.fechaLarga + (vista.horario ? ` · ${vista.horario}` : "") },
    { icono: Users, v: `${cotizacion.numero_invitados} invitados` },
    vista.lugarTexto && { icono: MapPin, v: vista.lugarTexto },
  ].filter(Boolean) as Array<{ icono: typeof Users; v: string }>;

  return (
    <div className="bg-paper text-foreground" style={{ fontFamily: F.texto }}>
      <div className="mx-auto max-w-5xl px-3 pt-3 sm:px-6 sm:pt-6">
        {/* ── Portada en tarjeta ── */}
        <header ref={vista.refs.portada}>
          <FotoPropuesta
            fuentes={fuentesImagen("social", "portada", fotoElegida(vista.cotizacion, "portada"))}
            alt={IMAGENES_PROPUESTA.social.portada.alt}
            prioridad
            className="min-h-[72svh] rounded-3xl sm:min-h-[560px]"
            degradado="bg-gradient-to-br from-selecta-brown via-primary to-primary"
          >
            <div className="absolute inset-0 bg-gradient-to-t from-foreground/80 via-foreground/25 to-transparent" aria-hidden />
            <div className="relative flex min-h-[72svh] flex-col justify-between p-5 text-primary-foreground sm:min-h-[560px] sm:p-10">
              <img src={LOGO_CLARO_URL} alt="Selecta" className="h-9 self-start" />
              <div className="animate-rise">
                <p className="flex items-center gap-2 text-sm font-medium text-primary-foreground/90">
                  <PartyPopper className="h-4 w-4" aria-hidden />
                  {vista.clienteNombre ? `Para ${vista.clienteNombre}` : "Para tu celebración"}
                </p>
                <h1 className="mt-3 text-[clamp(2.2rem,7.5vw,4.5rem)] font-semibold leading-[1] tracking-tight" style={estiloTitulo}>
                  {cotizacion.nombre_cotizacion}
                </h1>
                <ul className="mt-5 flex flex-wrap gap-2">
                  {chips.map((c) => (
                    <li key={c.v} className="inline-flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1.5 text-xs font-medium text-foreground first-letter:uppercase">
                      <c.icono className="h-3.5 w-3.5 text-primary" aria-hidden />
                      <span className="first-letter:uppercase">{c.v}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </FotoPropuesta>
        </header>

        <p className="mx-auto max-w-2xl px-3 py-12 text-center text-2xl leading-snug text-foreground sm:text-3xl" style={estiloTitulo}>
          ¡Qué alegría celebrar contigo! Esto es lo que preparamos.
        </p>

        {vista.versiones.length > 1 && (
          <div className="mb-6 flex flex-col items-center gap-3">
            <p className="kicker">Elige tu opción</p>
            <SelectorOpciones
              vista={vista}
              className="flex flex-wrap justify-center gap-2"
              claseBoton={(activo) =>
                cn(
                  "min-h-[44px] rounded-full px-5 text-sm font-semibold transition-colors",
                  activo ? "bg-primary text-primary-foreground" : "bg-card text-foreground shadow-[var(--shadow-soft)] hover:bg-accent"
                )
              }
            />
          </div>
        )}

        <div className="transition-opacity duration-200" style={{ opacity: vista.transicion ? 0 : 1 }}>
          <MarcoPatron patron="estrellas-beige" className="-mx-3 rounded-none px-3 py-8 sm:mx-0 sm:rounded-[2rem] sm:px-6 sm:py-10">
            <div className="grid gap-4 md:grid-cols-2">
              {vista.secciones.map((s) => (
                <TarjetaSeccion key={s.clave} vista={vista} seccion={s} ancha={!!s.grupos} />
              ))}
            </div>
          </MarcoPatron>

          <div className="mt-6 flex justify-center">
            <BotonAgregarAlgo vista={vista} className="rounded-full" />
          </div>

          {/* ── Foto de ambiente ── */}
          <figure className="mt-12">
            <FotoPropuesta
              fuentes={fuentesImagen("social", "seccion", fotoElegida(vista.cotizacion, "seccion"))}
              alt={IMAGENES_PROPUESTA.social.seccion.alt}
              className="h-64 rounded-3xl sm:h-96"
              degradado="bg-gradient-to-tr from-primary via-selecta-green-secondary to-selecta-brown"
            />
            <figcaption className="mt-3 text-center text-sm italic text-muted-foreground" style={{ fontFamily: F.titulo }}>
              Nosotros cocinamos y servimos; tú disfrutas con los tuyos.
            </figcaption>
          </figure>

          {/* ── Total ── */}
          <section ref={vista.refs.total} className="sello my-12 bg-accent text-center">
            <div className="p-6 sm:p-10">
            <Ilustracion nombre="torta" className="mb-2 h-12 w-12 text-selecta-magenta" />
            <p className="kicker !text-accent-foreground">Total de tu celebración</p>
            <p className="mt-3 text-[clamp(2.6rem,11vw,5rem)] font-semibold leading-none tabular-nums text-accent-foreground" style={estiloTitulo}>
              {formatCOP(vista.totalMostrado)}
            </p>
            <LineaIva vista={vista} className="mt-3 text-sm text-accent-foreground" />
            {vista.totales.porInvitado > 0 && (
              <p className="mt-1 text-sm text-accent-foreground">{formatCOP(vista.totales.porInvitado)} por invitado</p>
            )}
            <div className="mt-8 flex justify-center">
              <Aceptacion vista={vista} />
            </div>
            <Validez vista={vista} className="mt-8 text-sm text-accent-foreground" />
            </div>
          </section>

          <div className="mx-auto max-w-3xl space-y-10 px-2 pb-16">
            <MisPedidos vista={vista} />
            <Condiciones vista={vista} className="text-foreground/85" titulo="Lo que debes saber" />
          </div>
        </div>
      </div>
    </div>
  );
}
