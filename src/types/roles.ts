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
  | "logistica"
  | "personal"
  | "conductor"
  | "operaciones"
  | "cocina";

/** Los que se asignan hoy. Los heredados ya no se ofrecen. */
export const ROLES_ASIGNABLES: UserRole[] = [
  "admin",
  "comercial",
  "finanzas",
  "compras",
  "produccion",
  "bodega",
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
  bodega: "Bodega",
  logistica: "Logística",
  personal: "Personal",
  conductor: "Conductor",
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

/** Quién entra a cada área de la app. Una sola fuente para rutas, menú y botones. */
export const ACCESO = {
  cotizacionesVer: ["admin", "comercial", "finanzas", "bodega", "logistica", "personal", "produccion", "compras"],
  cotizacionesEditar: ["admin", "comercial"],
  pipeline: ["admin", "comercial"],
  clientes: ["admin", "comercial", "finanzas"],
  cartera: ["admin", "comercial", "finanzas"],
  personal: ["admin", "personal", "finanzas"],
  asignacion: ["admin", "personal"],
  personalGestionar: ["admin", "personal"],
  transporte: ["admin", "logistica", "bodega", "conductor"],
  /** F3.1.3 · tablero semanal de logística. */
  logistica: ["admin", "logistica", "bodega"],
  /** F3.2 · hoja de ruta del conductor. */
  miRuta: ["admin", "logistica", "conductor"],
  bodega: ["admin", "bodega", "logistica"],
  menajeCatalogo: ["admin", "bodega"],
  /** Gestiona movimientos de insumos (ajustes, ingresos sueltos). */
  inventario: ["admin", "compras", "produccion"],
  /** Ve el inventario de insumos; bodega lo consulta al recibir (2026-12-05). */
  inventarioVer: ["admin", "compras", "produccion", "bodega"],
  /** Recibe los pedidos de compra con la factura (2026-12-05: bodega valida cantidades y precios). */
  recepcionCompras: ["admin", "compras", "bodega"],
  proveedores: ["admin", "compras", "produccion", "finanzas"],
  compras: ["admin", "compras", "produccion", "finanzas"],
  cuentasPorPagar: ["admin", "finanzas", "compras"],
  /** F3.3.3 / F3.3.4 · flujo de caja y estado de resultados. */
  gerenciaFinanciera: ["admin", "finanzas"],
  recetario: ["admin", "produccion", "compras"],
  recetarioCrearPlato: ["admin", "produccion"],
  produccion: ["admin", "produccion", "compras"],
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
  ["comercial", "/pipeline"],
  ["finanzas", "/cartera"],
  ["compras", "/compras"],
  ["produccion", "/cocina"],
  ["bodega", "/bodega"],
  ["logistica", "/transporte"],
  ["personal", "/personal"],
  ["conductor", "/mi-ruta"],
];

export function inicioDeRoles(roles: UserRole[]): string {
  const efectivos = rolesEfectivos(roles);
  return INICIO_POR_ROL.find(([r]) => efectivos.includes(r))?.[1] ?? "/panorama";
}
