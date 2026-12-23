import { useMemo, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ExternalLink, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EstadoError } from "@/components/EstadoError";
import { Bloque, Tile } from "@/components/Gerencia/piezas";
import { GRIS, PALETA } from "@/components/Gerencia/escala";
import { fichaEventoGerencia, type FichaEventoGerencia } from "@/integrations/supabase/apiGerenciaFinanciera";
import { ESTADO_EVENTO_LABEL, ESTADO_EVENTO_TONO } from "@/lib/estadosEvento";
import { DESVIO_ALIMENTOS, MARGEN_BAJO, leerSenales, partesCosto, pctTexto, type Senal } from "@/lib/senalesEvento";
import { formatCOP, formatFecha, formatFechaLarga, formatNumero } from "@/lib/formato";

/** Recorrido #112 · gramos y mililitros sin decimales; kilos y litros con uno. */
const cantidadInsumo = (n: number, unidad: string | null | undefined) =>
  formatNumero(/^(gr?|g|ml|und|unidad)$/i.test(unidad ?? "") ? Math.round(Number(n) || 0) : Math.round((Number(n) || 0) * 10) / 10);
import { cn } from "@/lib/utils";

/**
 * Gerencia · ficha de un evento (`/gerencia/eventos/:id`), solo lectura: de dónde sale el margen,
 * qué salió bien y qué salió mal, el menú con su costo, alimentos real vs. receta, compras y gastos
 * cargados al evento, personal, logística, menaje, cambios y cobro. Datos de `fn_ficha_evento_gerencia`.
 */
export default function FichaEventoGerenciaPage() {
  const { id = "" } = useParams();
  const { search } = useLocation();
  const q = useQuery({ queryKey: ["ficha-evento-gerencia", id], queryFn: () => fichaEventoGerencia(id), enabled: !!id });
  const volver = useMemo(() => {
    const p = new URLSearchParams(search);
    p.set("tab", "eventos");
    return `/gerencia?${p.toString()}`;
  }, [search]);

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2 h-8 text-[12.5px] text-muted-foreground">
        <Link to={volver}><ArrowLeft className="mr-1 h-4 w-4" /> Eventos</Link>
      </Button>
      {q.error ? (
        <EstadoError titulo="No se pudo cargar el evento" error={q.error} onRetry={() => q.refetch()} />
      ) : q.isLoading || !q.data ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : (
        <Ficha f={q.data} />
      )}
    </div>
  );
}

function Ficha({ f }: { f: FichaEventoGerencia }) {
  const { evento: e, rentabilidad: r, senales: s } = f;
  const lectura = useMemo(() => leerSenales(r, s), [r, s]);
  const pct = r.margen_pct;

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[12px] uppercase tracking-wide text-muted-foreground">{e.tipo ?? "Evento"} · {formatFechaLarga(e.fecha)}</p>
          <h1 className="mt-1 font-serif text-[28px] leading-tight">{e.nombre}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[e.cliente, e.invitados ? `${e.invitados} invitados` : null, e.ubicacion, e.comercial ? `Comercial: ${e.comercial}` : null, e.empresa].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("rounded-full border px-2.5 py-0.5 text-[12px]", ESTADO_EVENTO_TONO[e.estado])}>{ESTADO_EVENTO_LABEL[e.estado]}</span>
          <Button asChild size="sm" variant="outline" className="h-8 text-[12.5px]">
            <Link to={`/eventos/${e.id}`}>Abrir el evento <ExternalLink className="ml-1 h-3.5 w-3.5" /></Link>
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile titulo="Ventas" valor={formatCOP(r.ventas)} detalle={e.invitados ? `${formatCOP(r.ventas / e.invitados)} por invitado` : undefined} />
        <Tile titulo="Costo" valor={formatCOP(r.costo)} detalle={e.invitados ? `${formatCOP(r.costo / e.invitados)} por invitado` : undefined} />
        <Tile
          titulo="Margen"
          valor={pctTexto(pct)}
          detalle={[formatCOP(r.margen), r.personal_estimado && "personal estimado", r.costos_faltantes > 0 && "faltan costos"].filter(Boolean).join(" · ")}
          alerta={(pct != null && pct < MARGEN_BAJO) || r.costos_faltantes > 0}
        />
        <Tile
          titulo="Cobro"
          valor={s.facturado > 0 ? (s.saldo > 0.5 ? `Debe ${formatCOP(s.saldo)}` : "Pagado") : "Sin facturar"}
          detalle={s.facturado > 0 ? `Facturado ${formatCOP(s.facturado)} · recibido ${formatCOP(s.cobrado)}` : undefined}
          alerta={s.mora_max > 0}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <DeLaVentaAlMargen f={f} />
        </div>
        <div className="xl:col-span-2">
          <ComoSalio lectura={lectura} />
        </div>
      </div>

      <Menu f={f} />
      <Alimentos f={f} />

      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <Compras f={f} />
        <Gastos f={f} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <Personal f={f} />
        <Operacion f={f} />
      </div>
      <Cobro f={f} />
    </>
  );
}

function DeLaVentaAlMargen({ f }: { f: FichaEventoGerencia }) {
  const r = f.rentabilidad;
  const partes = partesCosto(r);
  const base = Math.max(Number(r.ventas), partes.reduce((a, p) => a + p.monto, 0), 1);
  const margen = Math.max(0, Number(r.margen));
  const pctDe = (v: number) => (r.ventas > 0 ? pctTexto(Math.round((v / r.ventas) * 1000) / 10) : "—");
  const ventas: [string, number][] = [
    ["Cotizado", r.cotizado],
    ...(r.no_despachado ? ([["Menaje que no salió", -r.no_despachado]] as [string, number][]) : []),
    ...(r.consumos ? ([["Consumos adicionales", r.consumos]] as [string, number][]) : []),
    ...(r.menaje_cobrado ? ([["Menaje cobrado (roto o perdido)", r.menaje_cobrado]] as [string, number][]) : []),
  ];
  return (
    <Bloque titulo="De la venta al margen" detalle="El mismo cálculo del panel de rentabilidad del evento.">
      <div className="flex h-7 w-full overflow-hidden rounded-md" role="img" aria-label="Composición de la venta: costos y margen">
        {partes.map((p, i) =>
          p.monto > 0 ? (
            <div key={p.clave} title={`${p.label}: ${formatCOP(p.monto)}`} style={{ width: `${(p.monto / base) * 100}%`, background: PALETA[i] }} className="border-r-2 border-card" />
          ) : null
        )}
        {margen > 0 && <div title={`Margen: ${formatCOP(margen)}`} style={{ width: `${(margen / base) * 100}%`, background: GRIS }} />}
      </div>
      <div className="grid gap-x-8 gap-y-1 text-[13px] sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-[11.5px] uppercase tracking-wide text-muted-foreground">Ventas</p>
          {ventas.map(([k, v]) => (
            <Fila key={k} k={k} v={formatCOP(v)} />
          ))}
          <Fila k="Total ventas" v={formatCOP(r.ventas)} fuerte />
        </div>
        <div className="space-y-1">
          <p className="text-[11.5px] uppercase tracking-wide text-muted-foreground">Costos</p>
          {partes.map((p, i) => (
            <div key={p.clave} className="space-y-0.5">
              <Fila k={p.label} v={formatCOP(p.monto)} nota={pctDe(p.monto)} color={PALETA[i]} />
              {p.sub.map((x) => (
                <div key={x.label} className="flex items-baseline gap-2 pl-[18px] text-[12px] text-muted-foreground">
                  <span className="flex-1">{x.label}</span>
                  <span className="w-32 text-right tabular-nums">{formatCOP(x.monto)}</span>
                </div>
              ))}
            </div>
          ))}
          <Fila k="Margen" v={formatCOP(r.margen)} nota={pctDe(r.margen)} color={GRIS} fuerte alerta={r.margen_pct != null && r.margen_pct < MARGEN_BAJO} />
        </div>
      </div>
      <ul className="space-y-0.5 text-[12px] text-muted-foreground">
        {r.ajuste_compras !== 0 && <li>Alimentos: receta {formatCOP(r.alimentos_teorico)} {r.ajuste_compras > 0 ? "+" : "−"} {formatCOP(Math.abs(r.ajuste_compras))} por lo que costaron las compras.</li>}
        {r.imprevisto > 0 && <li>Incluye {r.imprevisto_pct} % de imprevisto ({formatCOP(r.imprevisto)}).</li>}
        {Number(r.cif) > 0 && <li>Indirectos de cocina: {r.cif_pct} % sobre alimentos y mano de obra de cocina, como en la ficha de cada plato.</li>}
        {!Number(r.mano_obra_cocina) && <li>Mano de obra de cocina: sale solo de las tandas con cronómetro; este evento no tiene tandas medidas.</li>}
        {r.personal_sin_liquidar > 0 && <li className="text-warning">{r.personal_sin_liquidar} {r.personal_sin_liquidar === 1 ? "turno" : "turnos"} de personal sin liquidar todavía.</li>}
        {r.costos_faltantes > 0 && <li className="text-warning">{r.costos_faltantes === 1 ? "Falta 1 costo" : `Faltan ${r.costos_faltantes} costos`} por registrar (por ejemplo, el alquiler de menaje o el personal sin liquidar): el margen real es menor.</li>}
      </ul>
    </Bloque>
  );
}

function Fila({ k, v, nota, color, fuerte, alerta }: { k: string; v: string; nota?: string; color?: string; fuerte?: boolean; alerta?: boolean }) {
  return (
    <div className={cn("flex items-baseline gap-2", fuerte && "border-t border-border pt-1 font-medium")}>
      {color && <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />}
      <span className="flex-1">{k}</span>
      {nota && <span className="text-[12px] tabular-nums text-muted-foreground">{nota}</span>}
      <span className={cn("w-32 text-right tabular-nums", alerta && "text-destructive")}>{v}</span>
    </div>
  );
}

function ComoSalio({ lectura }: { lectura: Senal[] }) {
  const grupos: { tono: Senal["tono"]; titulo: string; icono: ReactNode }[] = [
    { tono: "bien", titulo: "Salió bien", icono: <Check className="h-3.5 w-3.5 text-primary" /> },
    { tono: "mal", titulo: "Salió mal", icono: <X className="h-3.5 w-3.5 text-destructive" /> },
    { tono: "ojo", titulo: "Para tener en cuenta", icono: <TriangleAlert className="h-3.5 w-3.5 text-warning" /> },
  ];
  return (
    <Bloque titulo="Cómo salió" detalle="Lo que dicen los números y la operación del evento.">
      {lectura.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Todavía no hay datos de operación: aparecen cuando el evento se ejecuta, se cierra y se factura.</p>
      ) : (
        <div className="space-y-3">
          {grupos.map((g) => {
            const l = lectura.filter((x) => x.tono === g.tono);
            if (!l.length) return null;
            return (
              <div key={g.tono}>
                <p className="mb-1 text-[11.5px] uppercase tracking-wide text-muted-foreground">{g.titulo}</p>
                <ul className="space-y-1.5">
                  {l.map((x) => (
                    <li key={x.texto} className="flex gap-2 text-[13px]">
                      <span className="mt-0.5 shrink-0">{g.icono}</span>
                      <span>{x.texto}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </Bloque>
  );
}

function Tabla({ cols, filas, vacio }: { cols: { t: string; der?: boolean }[]; filas: ReactNode[][]; vacio: string }) {
  if (filas.length === 0) return <p className="text-[13px] text-muted-foreground">{vacio}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12.5px] tabular-nums">
        <thead className="text-[11.5px] text-muted-foreground">
          <tr className="border-b border-border">
            {cols.map((c) => (
              <th key={c.t} className={cn("py-1.5 pr-3 font-medium last:pr-0", c.der ? "text-right" : "text-left")}>{c.t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i} className="border-b border-border last:border-0">
              {f.map((v, j) => (
                <td key={j} className={cn("py-1.5 pr-3 last:pr-0", cols[j].der && "text-right")}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Menu({ f }: { f: FichaEventoGerencia }) {
  return (
    <Bloque titulo="Menú: precio contra costo" detalle="Costo por porción según la receta costeada hoy.">
      <Tabla
        vacio="El evento no tiene platos cargados."
        cols={[{ t: "Plato" }, { t: "Porciones", der: true }, { t: "Precio", der: true }, { t: "Costo porción", der: true }, { t: "Margen del plato", der: true }, { t: "Venta", der: true }]}
        filas={f.menu.map((m) => {
          const costo = Number(m.costo_porcion);
          const mp = m.precio > 0 && costo > 0 ? Math.round(((m.precio - costo) / m.precio) * 100) : null;
          return [
            m.nombre,
            formatNumero(m.cantidad),
            formatCOP(m.precio),
            costo > 0 ? formatCOP(costo) : <span className="text-warning">Sin costear</span>,
            mp == null ? "—" : <span className={cn(mp < MARGEN_BAJO && "text-destructive")}>{pctTexto(mp)}</span>,
            formatCOP(m.subtotal),
          ];
        })}
      />
    </Bloque>
  );
}

function Alimentos({ f }: { f: FichaEventoGerencia }) {
  const conCompra = f.alimentos.filter((a) => a.comprado > 0).length;
  const coc = f.cocina;
  const cocinaTxt = coc?.producciones
    ? ` Cocina registró ${coc.producciones} tandas (${formatCOP(coc.consumido)} en insumos, ${formatNumero(coc.minutos)} min de mano de obra).`
    : " Cocina no ha registrado tandas de este evento: lo consumido es teórico.";
  return (
    <Bloque
      titulo="Alimentos: receta, consumido y comprado"
      detalle={(conCompra ? `${conCompra} de ${f.alimentos.length} insumos con compras cargadas al evento; el resto va a costo de receta (teórico).` : "Aún no hay compras cargadas a este evento: todo va a costo de receta (teórico).") + cocinaTxt}
    >
      <Tabla
        vacio="El menú no tiene recetas con insumos."
        cols={[{ t: "Insumo" }, { t: "Receta pide", der: true }, { t: "Consumido", der: true }, { t: "Comprado", der: true }, { t: "Receta", der: true }, { t: "Real", der: true }, { t: "Diferencia", der: true }]}
        filas={f.alimentos.map((a) => {
          const dif = a.real - a.teorico;
          const malo = a.teorico > 0 && dif / a.teorico > DESVIO_ALIMENTOS;
          return [
            a.insumo,
            `${cantidadInsumo(a.necesario, a.unidad)} ${a.unidad}`,
            a.consumido ? `${cantidadInsumo(a.consumido, a.unidad)} ${a.unidad}` : "—",
            a.comprado > 0 ? `${cantidadInsumo(a.comprado, a.unidad)} ${a.unidad}` : "—",
            formatCOP(a.teorico),
            formatCOP(a.real),
            dif === 0 ? "—" : <span className={cn(malo ? "text-destructive" : dif < 0 && "text-primary")}>{dif > 0 ? "+" : "−"}{formatCOP(Math.abs(dif))}</span>,
          ];
        })}
      />
    </Bloque>
  );
}

function Compras({ f }: { f: FichaEventoGerencia }) {
  const total = f.compras.reduce((a, c) => a + Number(c.costo), 0);
  return (
    <Bloque titulo="Compras cargadas al evento" detalle={f.compras.length ? `${f.compras.length} líneas · ${formatCOP(total)}` : undefined}>
      <Tabla
        vacio="No hay compras recibidas cargadas a este evento."
        cols={[{ t: "Fecha" }, { t: "Insumo" }, { t: "Proveedor" }, { t: "Cantidad", der: true }, { t: "Costo", der: true }]}
        filas={f.compras.map((c) => [formatFecha(c.fecha), c.insumo ?? "—", c.proveedor ?? "—", `${cantidadInsumo(c.cantidad, c.unidad)} ${c.unidad ?? ""}`, formatCOP(c.costo)])}
      />
      {f.facturas_compra.length > 0 && (
        <p className="text-[12px] text-muted-foreground">
          Facturas de proveedor asociadas: {f.facturas_compra.map((x) => `${x.proveedor ?? "—"} ${x.numero} (${formatCOP(x.total)})`).join(" · ")}
        </p>
      )}
    </Bloque>
  );
}

function Gastos({ f }: { f: FichaEventoGerencia }) {
  const filas: ReactNode[][] = [
    ...f.costos_manuales.map((c) => [c.categoria, [c.descripcion, c.proveedor].filter(Boolean).join(" · ") || "—", formatCOP(c.monto)]),
    ...f.urgencias.map((u) => [<span className="text-destructive">Compra de urgencia</span>, [u.descripcion, u.proveedor, u.causa].filter(Boolean).join(" · "), formatCOP(u.monto)]),
    ...f.mermas.map((m) => [<span className="text-destructive">Merma</span>, [m.que, m.motivo].filter(Boolean).join(" · "), formatCOP(m.costo)]),
  ];
  return (
    <Bloque titulo="Otros gastos del evento" detalle="Costos registrados a mano, compras de urgencia y mermas.">
      <Tabla vacio="No hay otros gastos registrados." cols={[{ t: "Tipo" }, { t: "Detalle" }, { t: "Monto", der: true }]} filas={filas} />
    </Bloque>
  );
}

function Personal({ f }: { f: FichaEventoGerencia }) {
  const p = f.personal;
  const dif = p.pago - p.cotizado;
  return (
    <Bloque titulo="Personal">
      <div className="grid grid-cols-3 gap-3 text-[13px]">
        <Dato k="Personas" v={`${p.personas}${p.ausentes ? ` (${p.ausentes} ausentes)` : ""}`} alerta={p.ausentes > 0} />
        <Dato k="Horas" v={`${formatNumero(p.horas)}${p.horas_extra ? ` + ${formatNumero(p.horas_extra)} extra` : ""}`} />
        <Dato k="Pagado vs cotizado" v={`${formatCOP(p.pago)} / ${formatCOP(p.cotizado)}`} alerta={p.cotizado > 0 && dif > 0} />
      </div>
      <Tabla
        vacio="Aún no hay personal asignado."
        cols={[{ t: "Rol" }, { t: "Personas", der: true }, { t: "Horas", der: true }, { t: "Pago", der: true }]}
        filas={p.por_rol.map((x) => [x.rol, x.personas, formatNumero(x.horas), formatCOP(x.pago)])}
      />
    </Bloque>
  );
}

function Operacion({ f }: { f: FichaEventoGerencia }) {
  const s = f.senales;
  return (
    <Bloque titulo="Logística, menaje y cambios">
      <div className="grid grid-cols-3 gap-3 text-[13px]">
        <Dato k="Transporte" v={`${f.logistica.tramos} tramos · ${formatCOP(f.rentabilidad.transporte)}`} />
        <Dato k="Entregas a tiempo" v={s.entregas ? `${s.entregas - s.entregas_tarde} de ${s.entregas}` : "—"} alerta={s.entregas_tarde > 0} />
        <Dato k="Envíos urgentes" v={String(f.envios_urgentes.length)} alerta={f.envios_urgentes.length > 0} />
      </div>
      <Tabla
        vacio="Sin menaje roto ni perdido."
        cols={[{ t: "Menaje roto o perdido" }, { t: "Salió", der: true }, { t: "Rotos", der: true }, { t: "Perdidos", der: true }, { t: "Valor", der: true }]}
        filas={f.menaje.map((m) => [m.pieza, m.despachado, m.rotos, m.perdidos, formatCOP(m.valor)])}
      />
      {f.cambios.length > 0 && (
        <ul className="space-y-1 text-[12.5px]">
          {f.cambios.map((c, i) => (
            <li key={i} className="flex gap-2">
              <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{formatFecha(c.fecha)}</span>
              <span className="flex-1">{c.motivo ?? c.tipo.replace(/_/g, " ")}</span>
              <span className="text-muted-foreground">{c.estado}</span>
            </li>
          ))}
        </ul>
      )}
    </Bloque>
  );
}

function Cobro({ f }: { f: FichaEventoGerencia }) {
  return (
    <Bloque titulo="Facturación y cobro" to="/cartera">
      <Tabla
        vacio="El evento aún no tiene facturas."
        cols={[{ t: "Factura" }, { t: "Fecha" }, { t: "Vence" }, { t: "Valor", der: true }, { t: "Recibido", der: true }, { t: "Retenido", der: true }, { t: "Saldo", der: true }]}
        filas={f.facturas.map((x) => [
          x.numero,
          formatFecha(x.fecha),
          x.vence ? formatFecha(x.vence) : "—",
          formatCOP(x.valor),
          formatCOP(x.abonado),
          formatCOP(x.retenido),
          <span className={cn(x.saldo > 0.5 && x.dias_mora > 0 && "text-destructive")}>
            {x.saldo > 0.5 ? formatCOP(x.saldo) : "Pagada"}
            {x.saldo > 0.5 && x.dias_mora > 0 ? ` · ${x.dias_mora} d` : ""}
          </span>,
        ])}
      />
    </Bloque>
  );
}

function Dato({ k, v, alerta }: { k: string; v: string; alerta?: boolean }) {
  return (
    <div className="rounded-md bg-muted/50 px-3 py-2">
      <p className="text-[11.5px] text-muted-foreground">{k}</p>
      <p className={cn("tabular-nums", alerta && "text-destructive")}>{v}</p>
    </div>
  );
}
