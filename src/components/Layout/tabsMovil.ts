import { allNavItems, itemVisible, type NavItem } from "./navigation";
import { rolesEfectivos, type UserRole } from "@/types/roles";

/**
 * Barra de abajo en el celular: las 3 pantallas que más usa cada rol (+ "Menú" con todo lo demás).
 * El primer rol de la lista que la persona tenga decide (mismo orden que la pantalla de inicio).
 */
const TABS_POR_ROL: Array<[UserRole, string[]]> = [
  ["conductor", ["/mi-ruta"]],
  ["logistica", ["/logistica", "/mi-ruta", "/transporte"]],
  ["bodega", ["/bodega", "/hoy", "/logistica"]],
  ["bodega_alimentos", ["/recepcion", "/inventario", "/cocina"]],
  ["personal", ["/hoy", "/personal/asignacion", "/personal"]],
  ["produccion", ["/cocina", "/compras", "/inventario"]],
  ["compras", ["/compras", "/inventario", "/proveedores"]],
  ["comercial", ["/pipeline", "/cotizaciones", "/eventos"]],
  ["finanzas", ["/cartera", "/cuentas-por-pagar", "/flujo-caja"]],
  ["admin", ["/panorama", "/eventos", "/cotizaciones"]],
];

/** Nombres cortos para la barra (los del menú son largos para 4 pestañas). */
const CORTO: Record<string, string> = {
  "/mi-ruta": "Mi ruta",
  "/hoy": "Hoy",
  "/logistica": "Semana",
  "/bodega": "Bodega",
  "/personal/asignacion": "Turnos",
  "/personal": "Personal",
  "/cocina": "Producción",
  "/compras": "Compras",
  "/inventario": "Insumos",
  "/recepcion": "Recibir",
  "/proveedores": "Proveedores",
  "/transporte": "Transporte",
  "/pipeline": "Embudo",
  "/cotizaciones": "Cotizaciones",
  "/eventos": "Eventos",
  "/cartera": "Cartera",
  "/cuentas-por-pagar": "Pagos",
  "/flujo-caja": "Caja",
  "/panorama": "Inicio",
};

export interface TabMovil {
  url: string;
  titulo: string;
  item: NavItem;
}

export function tabsParaRoles(roles: UserRole[]): TabMovil[] {
  if (roles.length === 0) return [];
  const efectivos = rolesEfectivos(roles);
  // Prioridad: el rol de campo manda (un conductor que también es otra cosa ve su ruta primero).
  const urls = TABS_POR_ROL.find(([r]) => efectivos.includes(r))?.[1] ?? [];
  return urls
    .map((url) => allNavItems.find((i) => i.url === url))
    .filter((i): i is NavItem => !!i && itemVisible(i, roles))
    .map((item) => ({ url: item.url, titulo: CORTO[item.url] ?? item.title, item }));
}

export function tabActiva(pathname: string, tabs: TabMovil[]): string | null {
  return tabs.find((t) => (t.item.match ? t.item.match.test(pathname) : pathname === t.url))?.url ?? null;
}
