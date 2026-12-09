/**
 * Plantilla Selecta To Go: el pedido para llevar (cajas, refrigerios, kits, Market).
 * Sigue la línea To Go del manual de marca 2026: fondo oliva, logo en cielo con la
 * etiqueta "TO GO" pegada a mano (inclinada 3,3°), todo en Elms Sans y el patrón de
 * frutas. No hay invitados ni montaje: se muestra la entrega y las unidades.
 */
import { formatCOP, formatPrecioLinea } from "@/lib/formato";
import { precioItem, precioSeccion } from "@/lib/propuestaSecciones";
import { fotoElegida, fuentesImagen, IMAGENES_PROPUESTA } from "@/lib/propuestaImagenes";
import { nombreLegible, type ClaveSeccion, type SeccionPropuesta } from "@/lib/propuestaSecciones";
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
import { BandaPatron, Ilustracion, type NombreIlustracion } from "./marca";
import { FUENTES, LOGO_TOGO_CIELO_URL, type VistaPropuesta } from "./tipos";

const F = FUENTES.togo;

const ILUSTRACION_TOGO: Record<ClaveSeccion, NombreIlustracion> = {
  menu: "limon",
  pasabocas: "olivo",
  bebidas: "champana",
  personal: "mesero",
  logistica: "carpa",
  menaje: "silla",
  lugar: "carpa",
};

/** La etiqueta "TO GO" del manual: cielo, pegada a mano. */
function EtiquetaToGo({ texto = "TO GO", className }: { texto?: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-block rounded-md bg-selecta-cielo px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-selecta-magenta shadow-sm",
        className
      )}
      style={{ transform: "rotate(-3.3deg)" }}
    >
      {texto}
    </span>
  );
}

function Encabezado({ seccion }: { seccion: SeccionPropuesta }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-3 border-b-2 border-selecta-magenta/15 pb-3">
      <h2 className="flex items-center gap-3 text-2xl font-extrabold tracking-tight text-selecta-magenta sm:text-3xl" style={{ fontFamily: F.titulo }}>
        <Ilustracion nombre={ILUSTRACION_TOGO[seccion.clave]} className="h-9 w-9 text-selecta-oliva" />
        {seccion.titulo}
      </h2>
      <span className="pb-1 text-sm tabular-nums text-selecta-magenta/70">{precioSeccion(seccion)}</span>
    </div>
  );
}

/** Los productos del pedido como cajas con su etiqueta. */
function Productos({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <section className="py-8">
      <Encabezado seccion={seccion} />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {seccion.items.map((it, i) => (
          <li
            key={it.clave}
            className="relative flex flex-col justify-between rounded-2xl border border-selecta-magenta/10 bg-white/70 p-5 pt-7 shadow-[0_1px_0_rgba(61,12,40,0.06)]"
          >
            <EtiquetaToGo
              texto={`× ${it.cantidad}`}
              className={cn("absolute -top-3", i % 2 === 0 ? "left-4" : "right-4")}
            />
            <p className="text-lg font-bold leading-snug text-selecta-magenta" style={{ fontFamily: F.titulo }}>
              {nombreLegible(it.nombre)}
            </p>
            <div className="mt-4 flex items-end justify-between gap-3">
              <p className="text-xs tabular-nums text-selecta-magenta/70">
                {it.cantidad > 1 ? `${(it.nota ?? formatPrecioLinea(it.unitario))} c/u` : "1 unidad"}
              </p>
              <p className="text-base font-bold tabular-nums text-selecta-magenta">{precioItem(it)}</p>
            </div>
            <BotonPedirCambio item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Lista({ vista, seccion }: { vista: VistaPropuesta; seccion: SeccionPropuesta }) {
  return (
    <section className="py-6">
      <Encabezado seccion={seccion} />
      <ul className="divide-y divide-selecta-magenta/10">
        {seccion.items.map((it) => (
          <li key={it.clave} className="py-3">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 font-medium text-selecta-magenta">
                {nombreLegible(it.nombre)}
                {it.cantidad > 1 && <span className="ml-1.5 text-xs tabular-nums text-selecta-magenta/60">× {it.cantidad}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-selecta-magenta/80">{precioItem(it)}</span>
            </div>
            <BotonPedirCambio item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PlantillaToGo({ vista }: { vista: VistaPropuesta }) {
  const { cotizacion } = vista;
  const productos = vista.secciones.find((s) => s.clave === "menu");
  const unidades = productos ? productos.items.reduce((a, it) => a + it.cantidad, 0) : 0;
  const datos = [
    vista.fechaLarga && { k: "Entrega", v: vista.fechaLarga },
    vista.horario && { k: "Hora", v: vista.horario },
    vista.lugarTexto && { k: "Dirección", v: vista.lugarTexto },
    unidades > 0 && { k: "Unidades", v: String(unidades) },
  ].filter(Boolean) as Array<{ k: string; v: string }>;

  return (
    <div className="min-h-screen bg-selecta-beige text-selecta-magenta" style={{ fontFamily: F.texto }}>
      {/* ── Portada en oliva ── */}
      <header ref={vista.refs.portada} className="bg-selecta-oliva text-selecta-beige">
        <div className="mx-auto grid max-w-5xl items-center gap-8 px-4 pb-10 pt-6 sm:px-8 md:grid-cols-[1.1fr_1fr] md:pb-14">
          <div className="animate-rise">
            <img src={LOGO_TOGO_CIELO_URL} alt="Selecta To Go" className="h-12 sm:h-14" />
            <p className="mt-10 text-xs font-semibold uppercase tracking-[0.2em] text-selecta-cielo">
              {vista.clienteNombre ? `Pedido para ${vista.clienteNombre}` : "Tu pedido"}
            </p>
            <h1
              className="mt-3 text-[clamp(2.2rem,8vw,4.25rem)] font-extrabold leading-[0.95] tracking-tight"
              style={{ fontFamily: F.titulo }}
            >
              {cotizacion.nombre_cotizacion}
            </h1>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-selecta-beige/85">
              Empacado, identificado y listo para disfrutar, con el mismo cuidado de un gran evento.
            </p>
          </div>
          <div className="relative">
            <FotoPropuesta
              fuentes={fuentesImagen("togo", "portada", fotoElegida(cotizacion, "portada"))}
              alt={IMAGENES_PROPUESTA.togo.portada.alt}
              prioridad
              className="aspect-[4/3] rounded-3xl"
              degradado="bg-gradient-to-br from-selecta-cielo via-selecta-beige to-selecta-petalo"
            />
            <EtiquetaToGo className="absolute -bottom-3 left-6 px-4 py-2 text-sm" />
          </div>
        </div>
        <BandaPatron patron="rayas-oliva-cielo" className="h-3 sm:h-4" />
      </header>

      <div className="mx-auto max-w-5xl px-4 sm:px-8">
        {/* ── La entrega ── */}
        {datos.length > 0 && (
          <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {datos.map((d) => (
              <div key={d.k} className="rounded-2xl bg-selecta-cielo/45 px-4 py-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-selecta-magenta/70">{d.k}</dt>
                <dd className="mt-0.5 text-sm font-semibold text-selecta-magenta first-letter:uppercase">{d.v}</dd>
              </div>
            ))}
          </dl>
        )}

        {vista.versiones.length > 1 && (
          <SelectorOpciones
            vista={vista}
            className="mt-8 flex flex-wrap gap-2"
            claseBoton={(activo) =>
              cn(
                "min-h-[44px] rounded-full border-2 px-5 text-sm font-bold transition-colors",
                activo
                  ? "border-selecta-oliva bg-selecta-oliva text-selecta-beige"
                  : "border-selecta-oliva/30 text-selecta-oliva hover:border-selecta-oliva"
              )
            }
          />
        )}

        <div className="transition-opacity duration-200" style={{ opacity: vista.transicion ? 0 : 1 }}>
          {vista.secciones.map((s, i) => (
            <div key={s.clave}>
              {s.clave === "menu" ? <Productos vista={vista} seccion={s} /> : <Lista vista={vista} seccion={s} />}
              {i === 0 && (
                <div className="my-6 grid overflow-hidden rounded-3xl bg-selecta-oliva text-selecta-beige md:grid-cols-2">
                  <FotoPropuesta
                    fuentes={fuentesImagen("togo", "seccion", fotoElegida(cotizacion, "seccion"))}
                    alt={IMAGENES_PROPUESTA.togo.seccion.alt}
                    className="aspect-[16/10] md:aspect-auto md:min-h-[260px]"
                    degradado="bg-gradient-to-br from-selecta-oliva to-selecta-magenta"
                  />
                  <div className="flex flex-col justify-center gap-4 p-6 sm:p-10">
                    <p className="text-2xl font-extrabold leading-tight sm:text-3xl" style={{ fontFamily: F.titulo }}>
                      Una caja se juzga igual que un gran evento: llega bien o no llega.
                    </p>
                    <p className="text-sm text-selecta-beige/80">Por eso cada pedido sale empacado, identificado y listo para servir.</p>
                  </div>
                </div>
              )}
            </div>
          ))}

          <div className="py-4">
            <BotonAgregarAlgo vista={vista} />
          </div>

          {/* ── Total ── */}
          <BandaPatron patron="frutas-oliva" className="mt-8 h-24 rounded-t-3xl sm:h-28" />
          <section ref={vista.refs.total} className="mb-12 rounded-b-3xl bg-selecta-cielo p-6 text-selecta-magenta sm:p-10">
            <p className="flex items-center gap-3 text-xs font-bold uppercase tracking-wider">
              Total del pedido <EtiquetaToGo className="bg-selecta-beige" />
            </p>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
              <p className="whitespace-nowrap text-[clamp(2.3rem,10vw,4.75rem)] font-extrabold leading-none tabular-nums" style={{ fontFamily: F.titulo }}>
                {formatCOP(vista.totalMostrado)}
              </p>
              {unidades > 0 && (
                <p className="pb-2 text-sm">
                  <span className="font-bold tabular-nums">{unidades}</span> {unidades === 1 ? "unidad" : "unidades"}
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
            <MisPedidos vista={vista} />
            <Condiciones vista={vista} className="text-selecta-magenta/85" />
          </div>
        </div>
      </div>
    </div>
  );
}
