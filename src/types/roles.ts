/**
 * Roles por área (F0.3.1, 2b §19). Deben coincidir con el enum `user_role` y
 * con la matriz de permisos de `supabase/migrations/20261130000300_rls_por_area.sql`.
 *
 * `operaciones` y `cocina` son roles heredados: quien los tenga cuenta como
 * bodega + logística + personal, y producción + compras, respectivamente.
 */
export type UserRole =
  | "admin"
  | "comercial"
  | "finanzas"
  | "compras"
  | "produccion"
  | "bodega"
  | "bodega_alimentos"
  | "logistica"
  | "personal"
  | "conductor"
  | "gerencia"
  | "operaciones"
  | "cocina";

/** Los que se asignan hoy. Los heredados ya no se ofrecen. */
export const ROLES_ASIGNABLES: UserRole[] = [
  "admin",
  "gerencia",
  "comercial",
  "finanzas",
  "compras",
  "produccion",
  "bodega",
  "bodega_alimentos",
  "logistica",
  "personal",
  "conductor",
];

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Administración",
  comercial: "Comercial",
  finanzas: "Finanzas",
  compras: "Compras",
  produccion: "Producción",
  bodega: "Bodega de menaje",
  bodega_alimentos: "Bodega de alimentos",
  logistica: "Logística",
  personal: "Personal",
  conductor: "Conductor",
  gerencia: "Gerencia",
  operaciones: "Operaciones (heredado)",
  cocina: "Cocina (heredado)",
};

const HEREDADOS: Partial<Record<UserRole, UserRole[]>> = {
  operaciones: ["bodega", "logistica", "personal"],
  cocina: ["produccion", "compras"],
};

/** Roles efectivos: los propios más los que implica cada rol heredado. */
export function rolesEfectivos(roles: UserRole[]): UserRole[] {
  const out = new Set<UserRole>(roles);
  for (const r of roles) for (const d of HEREDADOS[r] ?? []) out.add(d);
  return [...out];
}

export function hasAnyRole(userRoles: UserRole[], allowed: UserRole[]): boolean {
  const permitidos = rolesEfectivos(allowed);
  return rolesEfectivos(userRoles).some((r) => permitidos.includes(r));
}

/**
 * Quién entra a cada área de la app. Una sola fuente para rutas, menú y botones.
 * `gerencia` (2026-12-06) ve todo lo relevante y no opera: va solo en las listas de VER; en la base
 * lee lo mismo que admin (`has_any_role_ver`, políticas `gerencia_lee`) y no escribe. Los botones de
 * acción usan listas explícitas sin gerencia.
 */
export const ACCESO = {
  /** QA 21-dic: las áreas operativas no ven precios de venta; trabajan desde la ficha del evento. */
  cotizacionesVer: ["admin", "comercial", "finanzas", "gerencia"],
  /** Ficha y listado de eventos. El conductor y la bodega de alimentos trabajan desde su ruta y la recepción. */
  eventos: ["admin", "comercial", "finanzas", "produccion", "compras", "bodega", "logistica", "personal", "gerencia"],
  /** Precios de venta y totales cotizados dentro de la ficha del evento. */
  preciosVenta: ["admin", "comercial", "finanzas", "gerencia"],
  /** Quién ve en la ficha a las personas asignadas (sin pago, salvo `personal`). */
  personalEventoVer: ["admin", "personal", "finanzas", "comercial", "logistica", "gerencia"],
  cotizacionesEditar: ["admin", "comercial"],
  pipeline: ["admin", "comercial"],
  clientes: ["admin", "comercial", "finanzas", "gerencia"],
  cartera: ["admin", "comercial", "finanzas", "gerencia"],
  personal: ["admin", "personal", "finanzas"],
  asignacion: ["admin", "personal"],
  personalGestionar: ["admin", "personal"],
  transporte: ["admin", "logistica", "bodega"],
  /** F3.1.3 · tablero semanal de logística. */
  logistica: ["admin", "logistica", "bodega"],
  /** F3.2 · hoja de ruta del conductor. */
  miRuta: ["admin", "logistica", "conductor"],
  bodega: ["admin", "bodega", "logistica"],
  menajeCatalogo: ["admin", "bodega"],
  /** Gestiona movimientos de insumos (ajustes, ingresos sueltos). */
  inventario: ["admin", "compras", "produccion"],
  /** Ve el inventario de insumos; bodega lo consulta al recibir (2026-12-05). */
  inventarioVer: ["admin", "compras", "produccion", "bodega_alimentos", "gerencia"],
  /**
   * Recibe los pedidos de compra con la factura (2026-12-05): la bodega de alimentos (10A)
   * valida cantidades y precios. No es la bodega de menaje (rol `bodega`, Rionegro).
   */
  recepcionCompras: ["admin", "compras", "bodega_alimentos"],
  proveedores: ["admin", "compras", "produccion", "finanzas", "gerencia"],
  compras: ["admin", "compras", "produccion", "finanzas", "gerencia"],
  cuentasPorPagar: ["admin", "finanzas", "compras", "gerencia"],
  /** F3.3.3 / F3.3.4 · flujo de caja y estado de resultados. */
  gerenciaFinanciera: ["admin", "finanzas", "gerencia"],
  /** Operación de finanzas (conciliación bancaria): gerencia no. */
  conciliacion: ["admin", "finanzas"],
  recetario: ["admin", "produccion", "compras", "gerencia"],
  recetarioCrearPlato: ["admin", "produccion"],
  /** La bodega de alimentos lo consulta para despachar a los eventos lo que sale de cocina. */
  /** Finanzas entra a Mermas y almuerzos para descontar de nómina. */
  produccion: ["admin", "produccion", "compras", "bodega_alimentos", "finanzas"],
  catalogos: ["admin"],
  parametros: ["admin", "finanzas"],
  listasPrecio: ["admin", "comercial", "finanzas"],
  usuarios: ["admin"],
  /** T.2 · salud del sistema. */
  salud: ["admin"],
} satisfies Record<string, UserRole[]>;

/** Pantalla de inicio de cada rol (F0.3.7); la primera que aplique gana. */
export const INICIO_POR_ROL: Array<[UserRole, string]> = [
  ["admin", "/panorama"],
  ["gerencia", "/gerencia"],
  ["comercial", "/pipeline"],
  ["finanzas", "/cartera"],
  ["compras", "/compras"],
  ["produccion", "/cocina"],
  ["bodega", "/bodega"],
  ["bodega_alimentos", "/recepcion"],
  ["logistica", "/logistica"],
  ["personal", "/personal"],
  ["conductor", "/mi-ruta"],
];

export function inicioDeRoles(roles: UserRole[]): string {
  const efectivos = rolesEfectivos(roles);
  return INICIO_POR_ROL.find(([r]) => efectivos.includes(r))?.[1] ?? "/panorama";
}
