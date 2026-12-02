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
  /** Roles que tienen acceso. Si se omite, todos los autenticados. */
  roles?: UserRole[];
};

export const navSections: NavSection[] = [
  {
    label: "Operación",
    items: [
      { title: "Panorama", url: "/panorama", icon: LayoutDashboard, match: /^\/panorama/ },
      { title: "Eventos", url: "/eventos", icon: Calendar, match: /^\/eventos/ },
      { title: "Embudo comercial", url: "/pipeline", icon: TrendingUp, match: /^\/pipeline/, roles: ACCESO.pipeline },
      { title: "Cotizaciones", url: "/cotizaciones", icon: FileText, match: /^\/cotizaciones|^\/cotizador/, roles: ACCESO.cotizacionesVer },
    ],
  },
  {
    label: "Recursos",
    items: [
      { title: "Personal", url: "/personal", icon: Users, match: /^\/personal(?!\/asignacion|\/liquidacion)/, roles: ACCESO.personal },
      { title: "Asignación de turnos", url: "/personal/asignacion", icon: UserCheck, match: /^\/personal\/asignacion/, roles: ACCESO.asignacion },
      { title: "Liquidación quincenal", url: "/personal/liquidacion", icon: Wallet, match: /^\/personal\/liquidacion/, roles: ACCESO.personal },
      { title: "Clientes", url: "/clientes", icon: UserCircle, match: /^\/clientes/, roles: ACCESO.clientes },
      { title: "Transporte", url: "/transporte", icon: Truck, match: /^\/transporte/, roles: ACCESO.transporte },
      { title: "Logística de la semana", url: "/logistica", icon: CalendarRange, match: /^\/logistica/, roles: ACCESO.logistica },
      { title: "Mi ruta del día", url: "/mi-ruta", icon: Navigation, match: /^\/mi-ruta/, roles: ACCESO.miRuta },
    ],
  },
  {
    label: "Finanzas",
    items: [
      { title: "Cartera", url: "/cartera", icon: Wallet, match: /^\/cartera/, roles: ACCESO.cartera },
      { title: "Cuentas por pagar", url: "/cuentas-por-pagar", icon: Receipt, match: /^\/cuentas-por-pagar/, roles: ACCESO.cuentasPorPagar },
      { title: "Tablero de gerencia", url: "/gerencia", icon: Gauge, match: /^\/gerencia/, roles: ACCESO.gerenciaFinanciera },
      { title: "Flujo de caja", url: "/flujo-caja", icon: Landmark, match: /^\/flujo-caja/, roles: ACCESO.gerenciaFinanciera },
      { title: "Estado de resultados", url: "/resultados", icon: LineChart, match: /^\/resultados/, roles: ACCESO.gerenciaFinanciera },
    ],
  },
  {
    label: "Cocina y bodega",
    items: [
      { title: "Producción", url: "/cocina", icon: ChefHat, match: /^\/cocina/, roles: ACCESO.produccion },
      { title: "Recetario", url: "/recetario", icon: CookingPot, match: /^\/recetario/, roles: ACCESO.recetario },
      { title: "Insumos", url: "/inventario", icon: Warehouse, match: /^\/inventario/, roles: ACCESO.inventario },
      { title: "Compras", url: "/compras", icon: ShoppingCart, match: /^\/compras/, roles: ACCESO.compras },
      { title: "Proveedores", url: "/proveedores", icon: Store, match: /^\/proveedores/, roles: ACCESO.proveedores },
      { title: "Bodega", url: "/bodega", icon: Boxes, match: /^\/bodega/, roles: ACCESO.bodega },
      { title: "Mis eventos de hoy", url: "/hoy", icon: CalendarCheck, match: /^\/hoy/ },
    ],
  },
  {
    label: "Ajustes",
    items: [
      { title: "Aprobaciones", url: "/aprobaciones", icon: Stamp, match: /^\/aprobaciones/ },
      { title: "Listas de precios", url: "/listas-precio", icon: Tags, match: /^\/listas-precio/, roles: ACCESO.listasPrecio },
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

export function filterNavSectionsByRoles(roles: UserRole[]): NavSection[] {
  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => !item.roles || hasAnyRole(roles, item.roles)),
    }))
    .filter((section) => section.items.length > 0);
}
