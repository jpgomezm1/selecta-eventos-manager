import {
  Activity,
  CalendarRange,
  Gauge,
  Landmark,
  LineChart,
  Navigation,
  Users,
  Store,
  Receipt,
  ShoppingCart,
  PackageCheck,
  UserCheck,
  Calendar,
  FileText,
  Boxes,
  CalendarCheck,
  ChefHat,
  CookingPot,
  Warehouse,
  UserCircle,
  SlidersHorizontal,
  Wallet,
  TrendingUp,
  Truck,
  LayoutDashboard,
  ShieldCheck,
  Stamp,
  Tags,
  Settings2,
  Scale,
  type LucideIcon,
} from "lucide-react";
import { ACCESO, hasAnyRole, type UserRole } from "@/types/roles";

export type NavSection = {
  label: string;
  items: NavItem[];
};

export type NavItem = {
  title: string;
  url: string;
  icon: LucideIcon;
  /** Ruta "base" para marcar activo en rutas hijas (ej: /eventos/:id) */
  match?: RegExp;
  /** Roles que lo ven en el menú. Si se omite, todos los autenticados. */
  roles?: UserRole[];
  /** Lo ven también las aprobadoras, sea cual sea su rol. */
  aprobadoras?: boolean;
};

/**
 * Qué ve cada rol en el menú, cuando no coincide con quién puede entrar (ACCESO).
 * El menú muestra solo el trabajo del rol; las rutas siguen abiertas según ACCESO,
 * para que los enlaces dentro de un evento (ver la cotización, la bodega, etc.) funcionen.
 */
const MENU = {
  panorama: ["admin"],
  eventos: ["admin", "comercial", "finanzas", "produccion", "compras", "bodega", "logistica", "personal", "gerencia"],
  cotizaciones: ["admin", "comercial"],
  personal: ["admin", "personal"],
  transporte: ["admin", "logistica"],
  produccion: ["admin", "produccion", "bodega_alimentos"],
  // Finanzas revisa las facturas de compra y los proveedores (NIT) para causar (2026-12-06).
  compras: ["admin", "compras", "produccion", "finanzas", "gerencia"],
  proveedores: ["admin", "compras", "finanzas"],
  bodega: ["admin", "bodega"],
  recepcion: ["admin", "bodega_alimentos"],
  hoy: ["admin", "produccion", "bodega", "personal"],
  // Finanzas la ve solo si tiene el permiso de aprobadora (sin él la pantalla le sale vacía).
  aprobaciones: ["admin"],
  listasPrecio: ["admin", "comercial"],
} satisfies Record<string, UserRole[]>;

export const navSections: NavSection[] = [
  {
    label: "Operación",
    items: [
      { title: "Panorama", url: "/panorama", icon: LayoutDashboard, match: /^\/panorama/, roles: MENU.panorama },
      { title: "Eventos", url: "/eventos", icon: Calendar, match: /^\/eventos/, roles: MENU.eventos },
      { title: "Embudo comercial", url: "/pipeline", icon: TrendingUp, match: /^\/pipeline/, roles: ACCESO.pipeline },
      { title: "Cotizaciones", url: "/cotizaciones", icon: FileText, match: /^\/cotizaciones|^\/cotizador/, roles: MENU.cotizaciones },
    ],
  },
  {
    label: "Recursos",
    items: [
      { title: "Personal", url: "/personal", icon: Users, match: /^\/personal(?!\/asignacion|\/liquidacion)/, roles: MENU.personal },
      { title: "Asignación de turnos", url: "/personal/asignacion", icon: UserCheck, match: /^\/personal\/asignacion/, roles: ACCESO.asignacion },
      { title: "Liquidación quincenal", url: "/personal/liquidacion", icon: Wallet, match: /^\/personal\/liquidacion/, roles: ACCESO.personal },
      { title: "Clientes", url: "/clientes", icon: UserCircle, match: /^\/clientes/, roles: ACCESO.clientes },
      { title: "Transporte", url: "/transporte", icon: Truck, match: /^\/transporte/, roles: MENU.transporte },
      { title: "Logística de la semana", url: "/logistica", icon: CalendarRange, match: /^\/logistica/, roles: ACCESO.logistica },
      { title: "Mi ruta del día", url: "/mi-ruta", icon: Navigation, match: /^\/mi-ruta/, roles: ACCESO.miRuta },
    ],
  },
  {
    label: "Finanzas",
    items: [
      { title: "Cartera", url: "/cartera", icon: Wallet, match: /^\/cartera/, roles: ACCESO.cartera },
      { title: "Cuentas por pagar", url: "/cuentas-por-pagar", icon: Receipt, match: /^\/cuentas-por-pagar/, roles: ACCESO.cuentasPorPagar },
      { title: "Gerencia", url: "/gerencia", icon: Gauge, match: /^\/gerencia/, roles: ACCESO.gerenciaFinanciera },
      { title: "Conciliación bancaria", url: "/conciliacion", icon: Scale, match: /^\/conciliacion/, roles: ACCESO.conciliacion },
      { title: "Flujo de caja", url: "/flujo-caja", icon: Landmark, match: /^\/flujo-caja/, roles: ACCESO.gerenciaFinanciera },
      { title: "Estado de resultados", url: "/resultados", icon: LineChart, match: /^\/resultados/, roles: ACCESO.gerenciaFinanciera },
    ],
  },
  {
    label: "Cocina y bodega",
    items: [
      { title: "Producción", url: "/cocina", icon: ChefHat, match: /^\/cocina/, roles: MENU.produccion },
      { title: "Recetario", url: "/recetario", icon: CookingPot, match: /^\/recetario/, roles: ACCESO.recetario },
      { title: "Insumos", url: "/inventario", icon: Warehouse, match: /^\/inventario/, roles: ACCESO.inventarioVer },
      { title: "Compras", url: "/compras", icon: ShoppingCart, match: /^\/compras/, roles: MENU.compras },
      { title: "Proveedores", url: "/proveedores", icon: Store, match: /^\/proveedores/, roles: MENU.proveedores },
      { title: "Recibir compras", url: "/recepcion", icon: PackageCheck, match: /^\/recepcion/, roles: MENU.recepcion },
      { title: "Bodega", url: "/bodega", icon: Boxes, match: /^\/bodega/, roles: MENU.bodega },
      { title: "Mis eventos de hoy", url: "/hoy", icon: CalendarCheck, match: /^\/hoy/, roles: MENU.hoy },
    ],
  },
  {
    label: "Ajustes",
    items: [
      { title: "Aprobaciones", url: "/aprobaciones", icon: Stamp, match: /^\/aprobaciones/, roles: MENU.aprobaciones, aprobadoras: true },
      { title: "Listas de precios", url: "/listas-precio", icon: Tags, match: /^\/listas-precio/, roles: MENU.listasPrecio, aprobadoras: true },
      { title: "Parámetros", url: "/parametros", icon: Settings2, match: /^\/parametros/, roles: ACCESO.parametros },
      { title: "Catálogos", url: "/catalogos", icon: SlidersHorizontal, match: /^\/catalogos/, roles: ACCESO.catalogos },
      { title: "Usuarios", url: "/usuarios", icon: ShieldCheck, match: /^\/usuarios/, roles: ACCESO.usuarios },
      { title: "Salud del sistema", url: "/salud", icon: Activity, match: /^\/salud/, roles: ACCESO.salud },
    ],
  },
];

export const allNavItems: NavItem[] = navSections.flatMap((s) => s.items);

export function matchNavItem(pathname: string): NavItem | undefined {
  return allNavItems.find((item) => item.match?.test(pathname));
}

export function itemVisible(item: NavItem, roles: UserRole[], aprobadora = false): boolean {
  return !item.roles || hasAnyRole(roles, item.roles) || (aprobadora && !!item.aprobadoras);
}

export function filterNavSectionsByRoles(roles: UserRole[], aprobadora = false): NavSection[] {
  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => itemVisible(item, roles, aprobadora)),
    }))
    .filter((section) => section.items.length > 0);
}
