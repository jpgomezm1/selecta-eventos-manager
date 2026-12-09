/**
 * Plantilla Boda: romántica y editorial. Portada a pantalla completa, mucho
 * aire, el menú como la carta de un restaurante (centrada, por tiempos).
 */
import { ChevronDown } from "lucide-react";
import { precioItem, precioSeccion } from "@/lib/propuestaSecciones";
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

const F = FUENTES.boda;

function Ornamento({ texto }: { texto: string }) {
  return (
    <div className="flex items-center justify-center gap-4">
      <span className="h-px w-10 bg-primary/40 sm:w-16" aria-hidden />
      <span className="kicker !text-primary">{texto}</span>
      <span className="h-px w-10 bg-primary/40 sm:w-16" aria-hidden />
    </div>
  );
}

function PlatoCarta({ vista, item }: { vista: VistaPropuesta; item: ItemPropuesta }) {
  return (
    <li className="py-4">
      <p className="text-2xl leading-snug text-foreground sm:text-[1.7rem]" style={{ fontFamily: F.titulo }}>
        {nombreLegible(item.nombre)}
      </p>
      <p className="mt-1 text-sm tabular-nums text-muted-foreground">
        {item.cantidad > 1 && <>{item.cantidad} porciones · </>}
        {precioItem(item)}
      </p>
      <BotonPedirCambio className="mt-1 justify-center" item={item} onClick={() => vista.pedirCambio(item)} pedidos={vista.pedidosDe(item)} />
    </li>
  );
}

function Carta({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <MarcoPatron patron="platos-magenta" className="sm:py-24">
      <section className="mx-auto max-w-xl rounded-[2rem] bg-card px-5 py-12 text-center shadow-[var(--shadow-soft)] sm:px-12 sm:py-16">
        <Ilustracion nombre="olivo" className="mb-3 h-12 w-12 text-primary" />
        <p className="kicker mb-3">Menú</p>
        <h2 className="text-4xl italic text-foreground sm:text-5xl" style={{ fontFamily: F.titulo }}>
          {seccion.titulo}
        </h2>
        <div className="mt-12 space-y-12">
          {(seccion.grupos ?? []).map((g) => (
            <div key={g.categoria}>
              <Ornamento texto={g.titulo} />
              <ul className="mt-4 divide-y divide-border/60">
                {g.items.map((it) => (
                  <PlatoCarta key={it.clave} vista={vista} item={it} />
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-12 border-t border-border pt-6">
          <span className="kicker">Subtotal de la carta</span>
          <p className="mt-1 text-2xl italic tabular-nums text-primary" style={{ fontFamily: F.titulo }}>
            {precioSeccion(seccion)}
          </p>
        </div>
      </section>
    </MarcoPatron>
  );
}

function SeccionServicio({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <section className="mx-auto max-w-3xl px-4 py-14 sm:px-10 sm:py-20">
      <div className="mb-8 flex flex-col items-center gap-3">
        <Ilustracion nombre={ILUSTRACION_SECCION[seccion.clave]} className="h-12 w-12 text-selecta-magenta" />
        <h2 className="text-center text-3xl italic text-foreground sm:text-4xl" style={{ fontFamily: F.titulo }}>
          {seccion.titulo}
        </h2>
      </div>
      <ul className="divide-y divide-border/70 border-y border-border/70">
        {seccion.items.map((it) => (
          <li key={it.clave} className="py-4">
            <div className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1 text-xl leading-snug text-foreground" style={{ fontFamily: F.titulo }}>
                {nombreLegible(it.nombre)}
                {it.cantidad > 1 && <span className="ml-2 text-sm italic text-muted-foreground">× {it.cantidad}</span>}
              </span>
              <span className="shrink-0 text-sm tabular-nums text-foreground">{precioItem(it)}</span>
            </div>
            <BotonPedirCambio item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-right text-sm text-muted-foreground">
        Subtotal <span className="ml-2 tabular-nums text-foreground">{precioSeccion(seccion)}</span>
      </p>
    </section>
  );
}

export function PlantillaBoda({ vista }: { vista: VistaPropuesta }) {
  const { cotizacion } = vista;
  const carta = vista.secciones.find((s) => s.grupos);
  const otras = vista.secciones.filter((s) => s !== carta);
  const detalles = [
    vista.fechaLarga && { k: "Fecha", v: vista.fechaLarga },
    vista.horario && { k: "Horario", v: vista.horario },
    { k: "Invitados", v: `${cotizacion.numero_invitados} personas` },
    vista.lugarTexto && { k: "Lugar", v: vista.lugarTexto },
  ].filter(Boolean) as Array<{ k: string; v: string }>;

  return (
    <div className="bg-paper text-foreground" style={{ fontFamily: F.texto }}>
      {/* ── Portada a pantalla completa ── */}
      <header ref={vista.refs.portada}>
        <FotoPropuesta
          fuentes={fuentesImagen("boda", "portada", fotoElegida(vista.cotizacion, "portada"))}
          alt={IMAGENES_PROPUESTA.boda.portada.alt}
          prioridad
          className="min-h-[100svh]"
        >
          <div className="absolute inset-0 bg-gradient-to-t from-foreground/85 via-foreground/35 to-foreground/20" aria-hidden />
          <div className="relative flex min-h-[100svh] flex-col items-center justify-between px-6 py-8 text-center text-primary-foreground">
            <img src={LOGO_CLARO_URL} alt="Selecta" className="h-10 sm:h-12" />
            <div className="max-w-3xl animate-rise">
              <p className="kicker !text-primary-foreground/85">
                Para {vista.clienteNombre ?? "ustedes"}
              </p>
              <h1
                className="mt-5 text-[clamp(2.6rem,9vw,6rem)] font-medium italic leading-[0.95] tracking-tight"
                style={{ fontFamily: F.titulo }}
              >
                {cotizacion.nombre_cotizacion}
              </h1>
              {vista.fechaLarga && (
                <p className="mt-6 text-lg italic text-primary-foreground/90 sm:text-xl" style={{ fontFamily: F.titulo }}>
                  {vista.fechaLarga}
                </p>
              )}
            </div>
            <a href="#boda-detalles" className="flex flex-col items-center gap-1 text-xs uppercase tracking-[0.2em] text-primary-foreground/85">
              Ver propuesta
              <ChevronDown className="h-4 w-4 animate-bounce" aria-hidden />
            </a>
          </div>
        </FotoPropuesta>
      </header>

      {/* ── Detalles, centrados ── */}
      <section id="boda-detalles" className="mx-auto max-w-3xl px-6 py-20 text-center sm:py-28">
        <p className="text-2xl italic leading-relaxed text-foreground sm:text-3xl" style={{ fontFamily: F.titulo }}>
          Una celebración pensada con calma, plato a plato, para que ustedes solo se ocupen de disfrutarla.
        </p>
        <dl className="mx-auto mt-14 grid max-w-2xl grid-cols-1 gap-8 sm:grid-cols-2">
          {detalles.map((d) => (
            <div key={d.k}>
              <dt className="kicker">{d.k}</dt>
              <dd className="mt-2 text-lg first-letter:uppercase text-foreground" style={{ fontFamily: F.titulo }}>
                {d.v}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <BandaPatron patron="rayas-magenta-beige" className="h-6 sm:h-8" />

      {/* ── Opciones ── */}
      {vista.versiones.length > 1 && (
        <div className="px-4 pb-4 text-center">
          <p className="kicker mb-4">Elijan una opción</p>
          <SelectorOpciones
            vista={vista}
            className="flex flex-wrap justify-center gap-x-8 gap-y-2"
            claseBoton={(activo) =>
              cn(
                "min-h-[44px] border-b-2 pb-1 text-2xl italic transition-colors sm:text-3xl",
                activo ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              )
            }
          />
        </div>
      )}

      <div className="transition-opacity duration-200" style={{ opacity: vista.transicion ? 0 : 1, fontFamily: F.texto }}>
        {carta && <Carta vista={vista} seccion={carta} />}

        <FotoPropuesta
          fuentes={fuentesImagen("boda", "seccion", fotoElegida(vista.cotizacion, "seccion"))}
          alt={IMAGENES_PROPUESTA.boda.seccion.alt}
          className="h-[46svh] min-h-[260px]"
        />

        {otras.map((s) => (
          <SeccionServicio key={s.clave} vista={vista} seccion={s} />
        ))}

        <div className="mx-auto flex max-w-3xl justify-center px-4 pb-6">
          <BotonAgregarAlgo vista={vista} />
        </div>

        {/* ── Total ── */}
        <BandaPatron patron="bandas-petalo" />
        <section ref={vista.refs.total} className="mx-auto max-w-3xl px-6 py-20 text-center sm:py-28">
          <Ornamento texto="La propuesta" />
          <div className="sello mx-auto mt-8 max-w-xl bg-selecta-magenta">
            <div className="px-6 py-10 text-selecta-beige sm:px-10 sm:py-12">
              <Ilustracion nombre="copas-champana" className="mb-4 h-12 w-12 text-selecta-petalo" />
              <p
                className="whitespace-nowrap text-[clamp(2.1rem,9vw,4.75rem)] font-medium leading-none tabular-nums"
                style={{ fontFamily: F.titulo }}
              >
                {formatCOP(vista.totalMostrado)}
              </p>
              <LineaIva vista={vista} className="mt-4 text-sm text-selecta-beige/85" />
              {vista.totales.porInvitado > 0 && (
                <p className="mt-2 text-sm text-selecta-beige/85">
                  {formatCOP(vista.totales.porInvitado)} por invitado · {cotizacion.numero_invitados} personas
                </p>
              )}
            </div>
          </div>
          <div className="mt-10 flex justify-center">
            <Aceptacion vista={vista} />
          </div>

          <dl className="mx-auto mt-14 max-w-md text-left">
            {vista.secciones.map((s) => (
              <div key={s.clave} className="flex items-baseline justify-between gap-4 border-b border-border/60 py-3">
                <dt className="text-sm text-muted-foreground">{s.titulo}</dt>
                <dd className="text-sm tabular-nums text-foreground">{precioSeccion(s)}</dd>
              </div>
            ))}
          </dl>

          <Validez vista={vista} className="mt-12 text-base italic text-muted-foreground" />
        </section>
      </div>

      <div className="mx-auto max-w-3xl space-y-12 px-6 pb-20">
        <MisPedidos vista={vista} />
        <Condiciones vista={vista} className="text-foreground/85" />
      </div>
    </div>
  );
}
