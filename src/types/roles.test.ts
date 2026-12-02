import { describe, expect, it } from "vitest";
import { ACCESO, hasAnyRole, inicioDeRoles, rolesEfectivos } from "./roles";

describe("roles por área (F0.3)", () => {
  it("los roles heredados se expanden", () => {
    expect(rolesEfectivos(["operaciones"]).sort()).toEqual(["bodega", "logistica", "operaciones", "personal"]);
    expect(rolesEfectivos(["cocina"]).sort()).toEqual(["cocina", "compras", "produccion"]);
  });
  it("cada área deja entrar a quien corresponde", () => {
    expect(hasAnyRole(["bodega"], ACCESO.bodega)).toBe(true);
    expect(hasAnyRole(["bodega"], ACCESO.cartera)).toBe(false);
    expect(hasAnyRole(["finanzas"], ACCESO.cartera)).toBe(true);
    expect(hasAnyRole(["operaciones"], ACCESO.transporte)).toBe(true); // heredado
    expect(hasAnyRole(["cocina"], ACCESO.inventario)).toBe(true); // heredado
    expect(hasAnyRole(["produccion"], ACCESO.recetarioCrearPlato)).toBe(true);
    expect(hasAnyRole(["compras"], ACCESO.recetarioCrearPlato)).toBe(false);
  });
  it("chequeos viejos con 'operaciones' siguen valiendo para los roles nuevos", () => {
    expect(hasAnyRole(["logistica"], ["admin", "operaciones"])).toBe(true);
    expect(hasAnyRole(["comercial"], ["admin", "operaciones"])).toBe(false);
  });
  it("inicio por rol", () => {
    expect(inicioDeRoles(["admin", "comercial"])).toBe("/panorama");
    expect(inicioDeRoles(["comercial"])).toBe("/pipeline");
    expect(inicioDeRoles(["finanzas"])).toBe("/cartera");
    expect(inicioDeRoles(["cocina"])).toBe("/compras"); // cocina incluye compras (F2.2.4)
    expect(inicioDeRoles(["conductor"])).toBe("/mi-ruta"); // F3.2 · el conductor entra a su hoja de ruta
  });
});
