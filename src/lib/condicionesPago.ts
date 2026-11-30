/** Condiciones de pago del cliente (F0.5.3): tipos y conversión formulario ↔ columnas. */
export type ModalidadPago = "credito" | "anticipo" | "prepago" | "sin_pago_sin_evento";
export type ControlDespacho = "ninguno" | "alerta" | "bloqueo";

export type CondicionesPago = {
  modalidad_pago: ModalidadPago;
  pct_anticipo: string;
  dias_limite_anticipo: string;
  dias_limite_saldo: string;
  plazo_credito: string;
  cupo_credito: string;
  control_despacho: ControlDespacho;
  /** IVA por defecto en las cotizaciones de este cliente; vacío = "solo indicado" */
  modo_iva: string;
  /** Lista de precios del cliente (F1.1.5); vacío = portafolio */
  lista_precio_id: string;
};

export const CONDICIONES_VACIAS: CondicionesPago = {
  modalidad_pago: "anticipo",
  pct_anticipo: "",
  dias_limite_anticipo: "",
  dias_limite_saldo: "",
  plazo_credito: "",
  cupo_credito: "",
  control_despacho: "alerta",
  modo_iva: "",
  lista_precio_id: "",
};

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/[^\d.]/g, "")));

/** Convierte el formulario en columnas: vacío = usar el parámetro general. */
export function condicionesAPayload(c: CondicionesPago) {
  return {
    modalidad_pago: c.modalidad_pago,
    pct_anticipo: num(c.pct_anticipo),
    dias_limite_anticipo: num(c.dias_limite_anticipo),
    dias_limite_saldo: num(c.dias_limite_saldo),
    plazo_credito: num(c.plazo_credito),
    cupo_credito: num(c.cupo_credito),
    control_despacho: c.control_despacho,
    modo_iva: c.modo_iva || null,
    lista_precio_id: c.lista_precio_id || null,
  };
}

export function condicionesDesdeCliente(c: Partial<Record<keyof CondicionesPago, unknown>>): CondicionesPago {
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    modalidad_pago: (c.modalidad_pago as ModalidadPago) ?? "anticipo",
    pct_anticipo: s(c.pct_anticipo),
    dias_limite_anticipo: s(c.dias_limite_anticipo),
    dias_limite_saldo: s(c.dias_limite_saldo),
    plazo_credito: s(c.plazo_credito),
    cupo_credito: s(c.cupo_credito),
    control_despacho: (c.control_despacho as ControlDespacho) ?? "alerta",
    modo_iva: s(c.modo_iva),
    lista_precio_id: s(c.lista_precio_id),
  };
}
