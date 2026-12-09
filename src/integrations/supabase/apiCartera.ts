import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/integrations/supabase/rpc";
import type {
  Abono,
  EmpresaEmisora,
  FacturaCartera,
  FilaImportacion,
  ResumenCartera,
} from "@/types/cartera";

/**
 * Cartera.
 *
 * El saldo NO se guarda: sale de `valor_total - suma(abonos)` en la vista
 * `v_cartera_facturas`. Guardarlo garantiza que se desincronice el día que
 * alguien corrija un abono, y la cartera es justamente el sitio donde un número
 * viejo hace más daño.
 *
 * El resumen (totales, composición y matriz por cliente) lo arma
 * `fn_cartera_resumen` en una sola pasada de SQL en vez de tres queries: son
 * las tres vistas del mismo corte y tienen que cuadrar entre sí.
 */

/** `numeric` de Postgres llega como string por JSON. */
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function listEmpresasEmisoras(): Promise<EmpresaEmisora[]> {
  const { data, error } = await supabase
    .from("empresas_emisoras")
    .select("id, nombre, nit, activo")
    .eq("activo", true)
    .order("nombre");
  if (error) throw error;
  return (data ?? []) as EmpresaEmisora[];
}

export async function getResumenCartera(
  fechaCorte?: string,
  empresaId?: string | null
): Promise<ResumenCartera> {
  const { data, error } = await supabase.rpc("fn_cartera_resumen", {
    p_fecha_corte: fechaCorte ?? new Date().toISOString().slice(0, 10),
    p_empresa_id: empresaId ?? null,
  });
  if (error) throw error;

  const raw = (data ?? {}) as Record<string, unknown>;
  const t = (raw.totales ?? {}) as Record<string, unknown>;
  return {
    fecha_corte: String(raw.fecha_corte ?? ""),
    totales: {
      cartera_total: num(t.cartera_total),
      corriente: num(t.corriente),
      vencida: num(t.vencida),
      critica: num(t.critica),
      facturas: num(t.facturas),
      clientes: num(t.clientes),
      clientes_criticos: num(t.clientes_criticos),
      pct_corriente: num(t.pct_corriente),
      pct_vencida: num(t.pct_vencida),
      pct_critica: num(t.pct_critica),
    },
    composicion: ((raw.composicion ?? []) as Record<string, unknown>[]).map((c) => ({
      tramo: c.tramo as ResumenCartera["composicion"][number]["tramo"],
      valor: num(c.valor),
    })),
    por_cliente: ((raw.por_cliente ?? []) as Record<string, unknown>[]).map((c) => ({
      cliente_id: String(c.cliente_id),
      nombre: String(c.nombre),
      documento: (c.documento as string) ?? null,
      emisora: String(c.emisora ?? ""),
      total: num(c.total),
      corriente: num(c.corriente),
      t31_60: num(c.t31_60),
      t61_90: num(c.t61_90),
      t_mas_90: num(c.t_mas_90),
      vencido: num(c.vencido),
      critico: num(c.critico),
      pct_vencido: num(c.pct_vencido),
      estado_riesgo: c.estado_riesgo as ResumenCartera["por_cliente"][number]["estado_riesgo"],
    })),
  };
}

export async function listFacturas(empresaId?: string | null): Promise<FacturaCartera[]> {
  let q = supabase
    .from("v_cartera_facturas")
    .select("*")
    .order("fecha_emision", { ascending: false });
  if (empresaId) q = q.eq("empresa_emisora_id", empresaId);

  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    ...(f as unknown as FacturaCartera),
    valor_total: num(f.valor_total),
    abonado: num(f.abonado),
    saldo: num(f.saldo),
    edad_dias: num(f.edad_dias),
    dias_mora: num(f.dias_mora),
    dias_credito: num(f.dias_credito),
    retenido: num(f.retenido),
  }));
}

export interface FacturaInput {
  empresa_emisora_id: string;
  cliente_id: string;
  numero: string;
  fecha_emision: string;
  dias_credito: number;
  valor_total: number;
  evento_id?: string | null;
  notas?: string | null;
}

export interface EventoFacturable {
  id: string;
  nombre_evento: string;
  fecha_evento: string;
}

/** Eventos de un cliente (vía la cotización aprobada), para ligar la factura. */
/** Recorrido #107 · para registrar la factura desde el evento: su cliente y la empresa que factura. */
export async function datosFacturaEvento(eventoId: string): Promise<{ cliente_id: string | null; empresa_emisora_id: string | null }> {
  const { data, error } = await supabase
    .from("eventos")
    .select("empresa_emisora_id, cotizacion_versiones(cotizaciones!cotizacion_versiones_cotizacion_id_fkey(cliente_id))")
    .eq("id", eventoId)
    .single();
  if (error) throw error;
  const cv = data?.cotizacion_versiones as unknown as { cotizaciones: { cliente_id: string | null } | null } | null;
  return { cliente_id: cv?.cotizaciones?.cliente_id ?? null, empresa_emisora_id: (data?.empresa_emisora_id as string | null) ?? null };
}

export async function listEventosDeCliente(clienteId: string): Promise<EventoFacturable[]> {
  const { data, error } = await supabase
    .from("eventos")
    .select("id, nombre_evento, fecha_evento, cotizacion_versiones!inner(cotizaciones!cotizacion_versiones_cotizacion_id_fkey!inner(cliente_id))")
    .eq("cotizacion_versiones.cotizaciones.cliente_id", clienteId)
    .order("fecha_evento", { ascending: false })
    .limit(30);
  if (error) throw error;
  return (data ?? []).map((e) => ({
    id: e.id as string,
    nombre_evento: e.nombre_evento as string,
    fecha_evento: e.fecha_evento as string,
  }));
}

export async function crearFactura(input: FacturaInput): Promise<string> {
  const { data, error } = await supabase
    .from("facturas_venta")
    .insert(input)
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

export async function actualizarFactura(
  id: string,
  patch: Partial<FacturaInput> & { anulada?: boolean }
): Promise<void> {
  const { error } = await supabase
    .from("facturas_venta")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

export async function listAbonos(facturaId: string): Promise<Abono[]> {
  const { data, error } = await supabase
    .from("factura_abonos")
    .select("*")
    .eq("factura_id", facturaId)
    .order("fecha", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((a) => ({
    ...(a as unknown as Abono),
    monto: num(a.monto),
  }));
}

export interface AbonoInput {
  factura_id: string;
  fecha: string;
  monto: number;
  metodo?: string | null;
  referencia?: string | null;
  notas?: string | null;
  tipo?: import("@/types/cartera").TipoAbono;
  certificado_path?: string | null;
}

/** F1.5.5 · certificado de retención (bucket soportes-pago). */
export async function subirCertificadoRetencion(facturaId: string, archivo: File): Promise<string> {
  const ext = (archivo.name.split(".").pop() || "pdf").toLowerCase();
  const ruta = `retenciones/${facturaId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("soportes-pago").upload(ruta, archivo, { contentType: archivo.type || undefined });
  if (error) throw error;
  return ruta;
}

export async function urlCertificado(ruta: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("soportes-pago").createSignedUrl(ruta, 600);
  return error ? null : data.signedUrl;
}

export async function registrarAbono(input: AbonoInput): Promise<void> {
  const { error } = await supabase.from("factura_abonos").insert(input);
  if (error) throw error;
}

export async function borrarAbono(id: string): Promise<void> {
  const { error } = await supabase.from("factura_abonos").delete().eq("id", id);
  if (error) throw error;
}

/**
 * Carga inicial desde el Excel del cliente. Idempotente por (emisora, número):
 * volver a subir el mismo archivo no duplica, cuenta cuántas ya estaban.
 *
 * Ojo con el `saldo`: la planilla trae el SALDO PENDIENTE, no el valor original
 * de la factura. Entra como `valor_total` y por eso las importadas arrancan sin
 * abonos — los abonos viejos ya están descontados en ese número.
 */
export async function importarCartera(
  emisora: string,
  filas: Array<Pick<FilaImportacion, "cliente" | "documento" | "numero" | "fecha" | "saldo">>
): Promise<{ clientes_creados: number; facturas_creadas: number; facturas_repetidas: number }> {
  const { data, error } = await supabase.rpc("fn_cartera_importar", {
    p_payload: { emisora, filas } as unknown as never,
  });
  if (error) throw error;
  const r = (data ?? {}) as Record<string, unknown>;
  return {
    clientes_creados: num(r.clientes_creados),
    facturas_creadas: num(r.facturas_creadas),
    facturas_repetidas: num(r.facturas_repetidas),
  };
}

/* ── Facturación del evento (la define Finanzas, 2026-12-03) ─────────────── */

export interface FacturacionEvento {
  empresa_emisora_id: string | null;
  facturacion_definida_en: string | null;
}

export async function getFacturacionEvento(eventoId: string): Promise<FacturacionEvento> {
  // Columnas nuevas sin tipar (convención de types.ts).
  const sinTipar = supabase as unknown as {
    from: (t: string) => {
      select: (c: string) => {
        eq: (k: string, v: string) => { single: () => PromiseLike<{ data: FacturacionEvento | null; error: { message: string } | null }> };
      };
    };
  };
  const { data, error } = await sinTipar
    .from("eventos")
    .select("empresa_emisora_id, facturacion_definida_en")
    .eq("id", eventoId)
    .single();
  if (error) throw error;
  return data ?? { empresa_emisora_id: null, facturacion_definida_en: null };
}

export async function definirFacturacion(eventoId: string, emisoraId: string): Promise<void> {
  await rpc("fn_definir_facturacion", { p_evento_id: eventoId, p_emisora_id: emisoraId });
}

/* ── Retenciones de clientes (2026-12-06) ──────────────────────────────── */

export type TipoRetencion = "retefuente" | "reteica" | "reteiva";

export interface PagoClienteInput {
  factura_id: string;
  fecha: string;
  /** Lo que llegó al banco. */
  recibido: number;
  metodo: string;
  referencia: string | null;
  retefuente: number;
  reteica: number;
  reteiva: number;
  certificado_path: string | null;
  /** Si el pago pasa el saldo: el sobrante queda como saldo a favor o por devolver (B1). */
  exceso?: "saldo_favor" | "devolver";
  /** A qué cuenta del banco entró (recorrido #22). */
  cuenta_bancaria_id?: string | null;
}

/** Un pago de una vez: lo recibido y lo que retuvo el cliente (mismo pago_grupo). */
export const registrarPagoCliente = (p: PagoClienteInput) => rpc<string>("fn_registrar_pago_cliente", { p });

/**
 * Recaudos (B1): plata que llegó y todavía no se aplica a una factura o cuota. Sin cliente = por
 * identificar; con cliente = saldo a favor (o por devolver). Al aplicarlo se crea un abono que no
 * vuelve a conciliar con el banco. Tabla nueva: se lee sin tipar.
 */
export interface Recaudo {
  id: string;
  empresa_emisora_id: string;
  emisora: string;
  cliente_id: string | null;
  cliente_nombre: string | null;
  fecha: string;
  monto: number;
  metodo: string;
  referencia: string | null;
  notas: string | null;
  pago_grupo: string;
  estado: "pendiente" | "devolver" | "devuelto";
  aplicado: number;
  disponible: number;
}

const recaudosSinTipar = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => {
      order: (k: string, o: { ascending: boolean }) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
    };
  };
};

export async function listRecaudos(): Promise<Recaudo[]> {
  const { data, error } = await recaudosSinTipar.from("v_recaudos").select("*").order("fecha", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as Recaudo[]).map((r) => ({
    ...r,
    monto: Number(r.monto),
    aplicado: Number(r.aplicado),
    disponible: Number(r.disponible),
  }));
}

/** Devuelve el pago_grupo del recaudo (la conciliación lo amarra al movimiento con él). */
export const registrarRecaudo = (p: {
  empresa_emisora_id: string;
  cliente_id: string | null;
  fecha: string;
  monto: number;
  metodo: string;
  referencia: string | null;
  notas: string | null;
}) => rpc<string>("fn_registrar_recaudo", { p });

export const actualizarRecaudo = (id: string, clienteId: string | null, estado: Recaudo["estado"] | null) =>
  rpc<null>("fn_actualizar_recaudo", { p_recaudo: id, p_cliente: clienteId, p_estado: estado });

export const aplicarRecaudo = (id: string, facturaId: string, monto: number) =>
  rpc<null>("fn_aplicar_recaudo", { p_recaudo: id, p_factura: facturaId, p_cuota: null, p_monto: monto });

/**
 * Anular una factura (B1). Con `reemplazo`, sus pagos y retenciones pasan a esa factura (mismo cliente
 * y empresa); sin reemplazo, los pagos que vinieron de cuotas vuelven a su cuota. Solo admin y finanzas.
 */
export const anularFacturaVenta = (facturaId: string, motivo: string, reemplazoId: string | null) =>
  rpc<null>("fn_anular_factura_venta", { p_factura: facturaId, p_motivo: motivo, p_reemplazo: reemplazoId });

/**
 * Un pago que cubre varias facturas del mismo cliente (B1): un solo pago_grupo, que la conciliación
 * suma contra el movimiento del banco. Solo lo que llegó; las retenciones van factura por factura.
 */
export const registrarPagoVarias = (p: {
  fecha: string;
  metodo: string;
  referencia: string;
  lineas: { factura_id: string; recibido: number }[];
}) => rpc<string>("fn_registrar_pago_varias", { p });

/**
 * Nota crédito de venta (B1): baja el saldo de la factura como un abono de tipo `nota_credito`,
 * pero no es plata que entró (no concilia, no paga comisión) ni retención. Solo admin y finanzas.
 */
export const registrarNotaCreditoVenta = (p: { factura_id: string; numero: string; fecha: string; valor: number; motivo: string }) =>
  rpc<string>("fn_registrar_nota_credito_venta", { p });

/** Tarifas (%) que el cliente retuvo la última vez; vacío si nunca ha retenido. */
export const tarifasRetencionCliente = (clienteId: string) =>
  rpc<Partial<Record<TipoRetencion, number>>>("fn_tarifas_retencion_cliente", { p_cliente: clienteId }).then((d) => {
    const out: Partial<Record<TipoRetencion, number>> = {};
    for (const [k, v] of Object.entries(d ?? {})) out[k as TipoRetencion] = Number(v);
    return out;
  });

/** Columnas nuevas de facturas_venta (subtotal, iva): sin tipar, convención de types.ts. */
const facturasSinTipar = supabase as unknown as {
  from: (t: string) => {
    select: (c: string) => {
      eq: (k: string, v: string) => { single: () => PromiseLike<{ data: { subtotal: number | null; iva: number | null } | null; error: { message: string } | null }> };
    };
    update: (v: Record<string, unknown>) => { eq: (k: string, v: string) => PromiseLike<{ error: { message: string } | null }> };
  };
};

/** Subtotal e IVA de la factura: las bases de las retenciones. */
export async function baseFactura(id: string): Promise<{ subtotal: number | null; iva: number | null }> {
  const { data, error } = await facturasSinTipar.from("facturas_venta").select("subtotal, iva").eq("id", id).single();
  if (error) throw error;
  return { subtotal: data?.subtotal == null ? null : Number(data.subtotal), iva: data?.iva == null ? null : Number(data.iva) };
}

export async function guardarBaseFactura(id: string, subtotal: number, iva: number): Promise<void> {
  const { error } = await facturasSinTipar.from("facturas_venta").update({ subtotal, iva }).eq("id", id);
  if (error) throw error;
}

export interface RetencionCliente {
  id: string;
  fecha: string;
  tipo: TipoRetencion;
  monto: number;
  base: number | null;
  tarifa: number | null;
  certificado_path: string | null;
  factura_id: string;
  factura: string;
  cliente_id: string;
  cliente: string;
  cliente_documento: string | null;
  emisora: string;
}

export const retencionesPeriodo = (desde: string, hasta: string, empresaId: string | null) =>
  rpc<RetencionCliente[]>("fn_retenciones_periodo", { p_desde: desde, p_hasta: hasta, p_empresa: empresaId }).then((d) =>
    (d ?? []).map((r) => ({
      ...r,
      monto: Number(r.monto),
      base: r.base == null ? null : Number(r.base),
      tarifa: r.tarifa == null ? null : Number(r.tarifa),
    }))
  );

export async function adjuntarCertificado(ids: string[], archivo: File, clienteId: string): Promise<number> {
  const ruta = await subirCertificadoRetencion(`cliente-${clienteId}`, archivo);
  return rpc<number>("fn_adjuntar_certificado", { p_abonos: ids, p_path: ruta });
}
