/**
 * Plantilla Corporativo: sobria y directa. Resumen ejecutivo arriba, tablas
 * claras por sección y un bloque de logística y cumplimiento.
 */
import { CalendarDays, Clock, MapPin, Users } from "lucide-react";
import { precioItem, precioSeccion } from "@/lib/propuestaSecciones";
import { formatCOP, formatNumero, formatPrecioLinea } from "@/lib/formato";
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
import { BandaPatron, Ilustracion, ILUSTRACION_SECCION, } from "./marca";
import { FUENTES, LOGO_URL, type VistaPropuesta } from "./tipos";

const F = FUENTES.corporativo;

function TablaSeccion({ vista, seccion, numero }: { vista: VistaPropuesta; seccion: SeccionPropuesta; numero: number }) {
  return (
    <section className="py-8">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground" style={{ fontFamily: F.titulo }}>
          <Ilustracion nombre={ILUSTRACION_SECCION[seccion.clave]} className="h-7 w-7 text-primary" />
          <span className="font-mono text-sm text-muted-foreground">{String(numero).padStart(2, "0")}</span>
          {seccion.titulo}
        </h2>
        <span className="text-sm font-semibold tabular-nums text-foreground">{precioSeccion(seccion)}</span>
      </div>
      <div className="overflow-hidden rounded-md border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">Concepto</th>
              <th scope="col" className="hidden px-3 py-2 text-right font-semibold sm:table-cell">Cant.</th>
              <th scope="col" className="hidden px-3 py-2 text-right font-semibold md:table-cell">Valor unitario</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {seccion.items.map((it) => (
              <tr key={it.clave} className="align-top">
                <td className="px-3 py-2.5">
                  <span className="block text-foreground">{nombreLegible(it.nombre)}</span>
                  <span className="block text-xs tabular-nums text-muted-foreground sm:hidden">
                    {formatNumero(it.cantidad)} × {(it.nota ?? formatPrecioLinea(it.unitario))}
                  </span>
                  <BotonPedirCambio item={it} onClick={() => vista.pedirCambio(it)} pedidos={vista.pedidosDe(it)} />
                </td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums text-foreground sm:table-cell">{formatNumero(it.cantidad)}</td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums text-muted-foreground md:table-cell">{(it.nota ?? formatPrecioLinea(it.unitario))}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{precioItem(it)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PlantillaCorporativo({ vista }: { vista: VistaPropuesta }) {
  const { cotizacion } = vista;
  const calculado = vista.totales.calculado || 1;
  const personas = vista.secciones
    .find((s) => s.clave === "personal")
    // QA2 #23 · la línea del recargo de ley no es una persona.
    ?.items.filter((it) => it.clave !== "personal:recargo")
    .reduce((a, it) => a + it.cantidad, 0);

  const datos = [
    vista.fechaLarga && { icono: CalendarDays, k: "Fecha", v: vista.fechaLarga },
    vista.horario && { icono: Clock, k: "Horario", v: vista.horario },
    { icono: Users, k: "Asistentes", v: `${cotizacion.numero_invitados} personas` },
    vista.lugarTexto && { icono: MapPin, k: "Lugar", v: vista.lugarTexto },
  ].filter(Boolean) as Array<{ icono: typeof Clock; k: string; v: string }>;

  const cumplimiento = [
    vista.horarioMontaje && `Montaje: ${vista.horarioMontaje}.`,
    vista.horario && `Servicio: ${vista.horario}.`,
    vista.lugarTexto && `Lugar: ${vista.lugarTexto}.`,
    personas ? `Equipo en sitio: ${formatNumero(personas)} personas de servicio.` : null,
    vista.comercial && `Responsable comercial: ${vista.comercial}.`,
  ].filter(Boolean) as string[];

  return (
    <div className="bg-background text-foreground" style={{ fontFamily: F.texto }}>
      {/* ── Cabecera ── */}
      <div className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <img src={LOGO_URL} alt="Selecta" className="h-9" />
          <div className="text-right text-xs text-muted-foreground">
            <span className="block font-semibold uppercase tracking-wide">Propuesta comercial</span>
            <span className="font-mono">{vista.numero}</span>
          </div>
        </div>
      </div>

      <BandaPatron patron="rayas-oliva-cielo" className="h-3 sm:h-4" />

      {/* ── Portada compacta ── */}
      <header ref={vista.refs.portada} className="mx-auto grid max-w-5xl gap-6 px-4 py-10 sm:px-8 md:grid-cols-[1.4fr_1fr] md:items-center md:py-14">
        <div>
          <p className="text-sm font-medium text-muted-foreground">
            {vista.clienteNombre ? `Preparada para ${vista.clienteNombre}` : "Propuesta de servicio"}
          </p>
          <h1 className="mt-2 text-[clamp(1.75rem,4.5vw,2.75rem)] font-semibold leading-tight tracking-tight text-foreground" style={{ fontFamily: F.titulo }}>
            {cotizacion.nombre_cotizacion}
          </h1>
          <dl className="mt-6 grid gap-3 sm:grid-cols-2">
            {datos.map((d) => (
              <div key={d.k} className="flex items-start gap-2 text-sm">
                <d.icono className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                <div>
                  <dt className="text-xs text-muted-foreground">{d.k}</dt>
                  <dd className="first-letter:uppercase text-foreground">{d.v}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
        <FotoPropuesta
          fuentes={fuentesImagen("corporativo", "portada", fotoElegida(vista.cotizacion, "portada"))}
          alt={IMAGENES_PROPUESTA.corporativo.portada.alt}
          prioridad
          className="h-48 rounded-md sm:h-64"
        />
      </header>

      <div className="mx-auto max-w-5xl px-4 sm:px-8">
        {/* ── Opciones ── */}
        {vista.versiones.length > 1 && (
          <div className="mb-6">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Opciones</p>
            <SelectorOpciones
              vista={vista}
              className="inline-flex flex-wrap gap-1 rounded-md border border-border bg-muted p-1"
              claseBoton={(activo) =>
                cn(
                  "min-h-[40px] rounded px-4 text-sm font-medium transition-colors",
                  activo ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                )
              }
            />
          </div>
        )}

        <div className="transition-opacity duration-200" style={{ opacity: vista.transicion ? 0 : 1 }}>
          {/* ── Resumen ejecutivo ── */}
          <section aria-labelledby="resumen" className="rounded-md border border-border bg-card p-5 sm:p-6">
            <h2 id="resumen" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Resumen ejecutivo{vista.actual && vista.versiones.length > 1 ? ` · ${vista.actual.nombre_opcion}` : ""}
            </h2>
            <div className="mt-4 grid gap-6 md:grid-cols-[1fr_1.3fr]">
              <div>
                <p className="text-xs text-muted-foreground">Inversión total</p>
                <p className="text-[clamp(2rem,7vw,2.75rem)] font-semibold leading-tight tabular-nums text-foreground">
                  {formatCOP(vista.totalMostrado)}
                </p>
                <LineaIva vista={vista} className="text-sm text-muted-foreground" />
                {vista.totales.porInvitado > 0 && (
                  <p className="mt-3 text-sm text-foreground">
                    <span className="font-semibold tabular-nums">{formatCOP(vista.totales.porInvitado)}</span>{" "}
                    <span className="text-muted-foreground">por asistente</span>
                  </p>
                )}
                <a href="#aceptar" className="mt-4 inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
                  Ir a aceptar la propuesta →
                </a>
              </div>
              <ul className="space-y-2.5">
                {vista.secciones.map((s) => {
                  const pct = Math.round((s.subtotal / calculado) * 100);
                  return (
                    <li key={s.clave}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="text-foreground">{s.titulo}</span>
                        <span className="tabular-nums text-foreground">{precioSeccion(s)}</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          {/* ── Detalle ── */}
          <div className="mt-6 divide-y divide-border">
            {vista.secciones.map((s, i) => (
              <TablaSeccion key={s.clave} vista={vista} seccion={s} numero={i + 1} />
            ))}
          </div>

          <div className="pb-4 pt-2">
            <BotonAgregarAlgo vista={vista} />
          </div>

          {/* ── Logística y cumplimiento ── */}
          <section className="my-8 grid gap-6 rounded-md border border-border bg-card p-5 sm:p-6 md:grid-cols-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">Logística y cumplimiento</h2>
              <ul className="mt-3 space-y-2 text-sm text-foreground/90">
                {cumplimiento.map((c) => (
                  <li key={c} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Condiciones vista={vista} className="text-foreground/90" titulo="Condiciones comerciales" />
          </section>

          {/* ── Cierre ── */}
          <BandaPatron patron="rayas-oliva-cielo" className="h-3 rounded-t-md sm:h-4" />
          <section
            id="aceptar"
            ref={vista.refs.total}
            className="mb-12 grid gap-6 rounded-b-md border border-t-0 border-primary/30 bg-card p-5 sm:p-6 md:grid-cols-[1fr_auto] md:items-center"
          >
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Total de la propuesta</p>
              <p className="text-3xl font-semibold tabular-nums text-foreground">{formatCOP(vista.totalMostrado)}</p>
              <LineaIva vista={vista} className="text-sm text-muted-foreground" />
              <Validez vista={vista} className="mt-3 text-sm text-muted-foreground" />
            </div>
            <Aceptacion vista={vista} />
          </section>

          <MisPedidos vista={vista} className="mb-12" />

          <FotoPropuesta
            fuentes={fuentesImagen("corporativo", "seccion", fotoElegida(vista.cotizacion, "seccion"))}
            alt={IMAGENES_PROPUESTA.corporativo.seccion.alt}
            className="mb-12 h-40 rounded-md sm:h-56"
          />
        </div>
      </div>
    </div>
  );
}
