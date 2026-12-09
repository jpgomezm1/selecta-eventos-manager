/**
 * Plantilla Cóctel: visual y compacta, de noche. Pasabocas en cuadrícula, la
 * barra destacada sobre foto y el resto en listas cortas a dos columnas.
 */
import { formatCOP, formatPrecioLinea } from "@/lib/formato";
import { precioItem, precioSeccion } from "@/lib/propuestaSecciones";
import { fotoElegida, fuentesImagen, IMAGENES_PROPUESTA } from "@/lib/propuestaImagenes";
import { nombreLegible, type SeccionPropuesta } from "@/lib/propuestaSecciones";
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
import { BandaPatron, Ilustracion, ILUSTRACION_SECCION } from "./marca";
import type { ClaveSeccion } from "@/lib/propuestaSecciones";
import { FUENTES, LOGO_CLARO_URL, type VistaPropuesta } from "./tipos";

const F = FUENTES.coctel;

function Encabezado({ titulo, precio, clave }: { titulo: string; precio: string; clave: ClaveSeccion }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3 border-b border-sidebar-border pb-2">
      <h2 className="flex items-center gap-3 text-2xl font-bold uppercase tracking-tight text-sidebar-primary sm:text-3xl" style={{ fontFamily: F.titulo }}>
        <Ilustracion nombre={ILUSTRACION_SECCION[clave]} className="h-9 w-9 text-selecta-petalo" />
        {titulo}
      </h2>
      <span className="pb-1 text-sm tabular-nums text-sidebar-foreground">{precio}</span>
    </div>
  );
}

function Cuadricula({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <section className="py-8">
      <Encabezado titulo={seccion.titulo} precio={precioSeccion(seccion)} clave={seccion.clave} />
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
        {seccion.items.map((it) => (
          <li key={it.clave} className="flex flex-col justify-between rounded-lg bg-sidebar-accent p-3 sm:p-4">
            <p className="text-base font-semibold leading-snug text-sidebar-primary" style={{ fontFamily: F.titulo }}>
              {nombreLegible(it.nombre)}
            </p>
            <div className="mt-3">
              <p className="text-xs tabular-nums text-sidebar-foreground">
                {it.cantidad > 1 ? `${it.cantidad} u · ` : ""}
                {precioItem(it)}
              </p>
              <BotonPedirCambio tono="oscuro" compacto item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Barra({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <section className="my-8 overflow-hidden rounded-xl">
      <FotoPropuesta
        fuentes={fuentesImagen("coctel", "seccion", fotoElegida(vista.cotizacion, "seccion"))}
        alt={IMAGENES_PROPUESTA.coctel.seccion.alt}
        degradado="bg-gradient-to-br from-sidebar-accent via-primary to-sidebar"
      >
        <div className="absolute inset-0 bg-sidebar/80" aria-hidden />
        <div className="relative p-5 sm:p-8">
          <Encabezado titulo={seccion.titulo} precio={precioSeccion(seccion)} clave={seccion.clave} />
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {seccion.items.map((it) => (
              <li key={it.clave} className="border-b border-sidebar-border/70 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xl font-semibold text-sidebar-primary sm:text-2xl" style={{ fontFamily: F.titulo }}>
                    {nombreLegible(it.nombre)}
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-sidebar-foreground">{precioItem(it)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3">
                  {it.cantidad > 1 && <span className="text-xs tabular-nums text-sidebar-foreground">× {it.cantidad}</span>}
                  <BotonPedirCambio tono="oscuro" item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </FotoPropuesta>
    </section>
  );
}

function Lista({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <section className="py-6">
      <Encabezado titulo={seccion.titulo} precio={precioSeccion(seccion)} clave={seccion.clave} />
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {seccion.items.map((it) => (
          <li key={it.clave} className="border-b border-sidebar-border/60 py-2.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 text-sidebar-primary">
                {nombreLegible(it.nombre)}
                {it.cantidad > 1 && <span className="ml-1.5 text-xs tabular-nums text-sidebar-foreground">× {it.cantidad}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-sidebar-foreground">{precioItem(it)}</span>
            </div>
            <BotonPedirCambio tono="oscuro" item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PlantillaCoctel({ vista }: { vista: VistaPropuesta }) {
  const { cotizacion } = vista;
  const datos = [
    vista.fechaLarga && { k: "Fecha", v: vista.fechaLarga },
    vista.horario && { k: "Hora", v: vista.horario },
    { k: "Invitados", v: String(cotizacion.numero_invitados) },
    vista.lugarTexto && { k: "Lugar", v: vista.lugarTexto },
  ].filter(Boolean) as Array<{ k: string; v: string }>;

  return (
    <div className="min-h-screen bg-sidebar text-sidebar-foreground" style={{ fontFamily: F.texto }}>
      {/* ── Portada ── */}
      <header ref={vista.refs.portada}>
        <FotoPropuesta
          fuentes={fuentesImagen("coctel", "portada", fotoElegida(vista.cotizacion, "portada"))}
          alt={IMAGENES_PROPUESTA.coctel.portada.alt}
          prioridad
          className="min-h-[64svh]"
          degradado="bg-gradient-to-br from-primary via-sidebar-accent to-sidebar"
        >
          <div className="absolute inset-0 bg-gradient-to-t from-sidebar via-sidebar/50 to-sidebar/10" aria-hidden />
          <div className="relative mx-auto flex min-h-[64svh] max-w-5xl flex-col justify-between px-4 py-6 sm:px-8">
            <img src={LOGO_CLARO_URL} alt="Selecta" className="h-9 self-start" />
            <div className="animate-rise pb-2">
              <p className="kicker !text-sidebar-foreground">
                {vista.clienteNombre ? `Para ${vista.clienteNombre}` : "Cóctel Selecta"}
              </p>
              <h1
                className="mt-2 text-[clamp(2.4rem,10vw,5.5rem)] font-extrabold uppercase leading-[0.9] tracking-tight text-sidebar-primary"
                style={{ fontFamily: F.titulo }}
              >
                {cotizacion.nombre_cotizacion}
              </h1>
            </div>
          </div>
        </FotoPropuesta>
      </header>

      <div className="mx-auto max-w-5xl px-4 sm:px-8">
        {/* ── Datos en una franja ── */}
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-sidebar-border sm:grid-cols-4">
          {datos.map((d) => (
            <div key={d.k} className="bg-sidebar-accent px-3 py-3">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground">{d.k}</dt>
              <dd className="mt-0.5 text-sm font-medium text-sidebar-primary first-letter:uppercase">{d.v}</dd>
            </div>
          ))}
        </dl>

        <BandaPatron patron="frutas-magenta" className="mt-6 h-24 rounded-lg sm:h-32" />

        {vista.versiones.length > 1 && (
          <SelectorOpciones
            vista={vista}
            className="mt-6 flex flex-wrap gap-2"
            claseBoton={(activo) =>
              cn(
                "min-h-[44px] rounded-full border px-5 text-sm font-semibold uppercase tracking-wide transition-colors",
                activo
                  ? "border-sidebar-primary bg-sidebar-primary text-sidebar-primary-foreground"
                  : "border-sidebar-border text-sidebar-foreground hover:text-sidebar-primary"
              )
            }
          />
        )}

        <div className="transition-opacity duration-200" style={{ opacity: vista.transicion ? 0 : 1 }}>
          {vista.secciones.map((s) =>
            s.clave === "pasabocas" ? (
              <Cuadricula key={s.clave} vista={vista} seccion={s} />
            ) : s.clave === "bebidas" ? (
              <Barra key={s.clave} vista={vista} seccion={s} />
            ) : (
              <Lista key={s.clave} vista={vista} seccion={s} />
            )
          )}

          <div className="py-4">
            <BotonAgregarAlgo vista={vista} tono="oscuro" />
          </div>

          {/* ── Total ── */}
          <BandaPatron patron="rayas-magenta-petalo" className="mt-10 h-8 rounded-t-xl sm:h-10" />
          <section
            ref={vista.refs.total}
            className="mb-10 rounded-b-xl bg-sidebar-primary p-6 text-sidebar-primary-foreground sm:p-10"
          >
            <p className="text-xs font-semibold uppercase tracking-wider">Total del cóctel</p>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
              <p className="text-[clamp(2.6rem,12vw,5.5rem)] font-extrabold leading-none tabular-nums" style={{ fontFamily: F.titulo }}>
                {formatCOP(vista.totalMostrado)}
              </p>
              {vista.totales.porInvitado > 0 && (
                <p className="pb-2 text-sm">
                  <span className="font-semibold tabular-nums">{formatCOP(vista.totales.porInvitado)}</span> por invitado
                </p>
              )}
            </div>
            <LineaIva vista={vista} className="mt-2 text-sm" />
            <div className="mt-6">
              <Aceptacion vista={vista} />
            </div>
            <Validez vista={vista} className="mt-6 text-sm" />
          </section>

          <div className="space-y-10 pb-16">
            <MisPedidos vista={vista} tono="oscuro" />
            <Condiciones vista={vista} className="text-sidebar-foreground [&_.kicker]:!text-sidebar-foreground" />
          </div>
        </div>
      </div>
    </div>
  );
}
