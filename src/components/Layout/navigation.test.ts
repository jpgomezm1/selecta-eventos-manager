import { describe, expect, it } from "vitest";
import { filterNavSectionsByRoles } from "./navigation";
import type { UserRole } from "@/types/roles";

const menu = (roles: UserRole[], aprobadora = false) =>
  filterNavSectionsByRoles(roles, aprobadora).flatMap((s) => s.items.map((i) => i.title)).sort();

// El menú que aprobó el dueño el 2026-12-03: cada rol ve solo su trabajo.
describe("menú por rol", () => {
  it("comercial", () => {
    expect(menu(["comercial"])).toEqual(
      ["Cartera", "Clientes", "Cotizaciones", "Embudo comercial", "Eventos", "Listas de precios"].sort()
    );
  });
  it("finanzas", () => {
    expect(menu(["finanzas"])).toEqual(
      ["Cartera", "Clientes", "Compras", "Conciliación bancaria", "Cuentas por pagar", "Estado de resultados", "Eventos", "Flujo de caja",
        "Gerencia", "Liquidación quincenal", "Parámetros", "Proveedores"].sort()
    );
  });
  it("gerencia: ve lo relevante, sin la operación", () => {
    expect(menu(["gerencia"])).toEqual(
      ["Cartera", "Clientes", "Compras", "Cuentas por pagar", "Estado de resultados", "Eventos", "Flujo de caja", "Gerencia",
        "Insumos", "Recetario"].sort()
    );
  });
  it("producción", () => {
    expect(menu(["produccion"])).toEqual(["Compras", "Eventos", "Insumos", "Mis eventos de hoy", "Producción", "Recetario"].sort());
  });
  it("compras", () => {
    expect(menu(["compras"])).toEqual(["Compras", "Cuentas por pagar", "Eventos", "Insumos", "Proveedores", "Recetario"].sort());
  });
  it("bodega", () => {
    expect(menu(["bodega"])).toEqual(["Bodega", "Eventos", "Logística de la semana", "Mis eventos de hoy"].sort());
  });
  it("bodega de alimentos: recibe compras, ve insumos y lo que sale de producción", () => {
    expect(menu(["bodega_alimentos"])).toEqual(["Insumos", "Producción", "Recibir compras"].sort());
  });
  it("logística", () => {
    expect(menu(["logistica"])).toEqual(["Eventos", "Logística de la semana", "Mi ruta del día", "Transporte"].sort());
  });
  it("personal", () => {
    expect(menu(["personal"])).toEqual(["Asignación de turnos", "Eventos", "Liquidación quincenal", "Mis eventos de hoy", "Personal"].sort());
  });
  it("conductor", () => {
    expect(menu(["conductor"])).toEqual(["Mi ruta del día"]);
  });
  it("administración ve todo, incluido Panorama", () => {
    expect(menu(["admin"])).toContain("Panorama");
    expect(menu(["admin"]).length).toBe(filterNavSectionsByRoles(["admin"]).flatMap((s) => s.items).length);
    expect(menu(["comercial"])).not.toContain("Panorama");
  });
  it("una aprobadora ve Aprobaciones y Listas de precios aunque su rol no las tenga", () => {
    expect(menu(["bodega"], true)).toEqual(expect.arrayContaining(["Aprobaciones", "Listas de precios"]));
  });
  it("los roles heredados suman lo de sus roles", () => {
    expect(menu(["cocina"])).toEqual(expect.arrayContaining(["Producción", "Proveedores"]));
  });
});
