import { describe, expect, it } from "vitest";
import { tabActiva, tabsParaRoles } from "./tabsMovil";

describe("barra de abajo en el celular", () => {
  it("cada rol de campo ve primero lo suyo", () => {
    expect(tabsParaRoles(["conductor"]).map((t) => t.titulo)).toEqual(["Mi ruta", "Hoy"]);
    expect(tabsParaRoles(["bodega"]).map((t) => t.titulo)).toEqual(["Bodega", "Hoy", "Semana"]);
    expect(tabsParaRoles(["personal"]).map((t) => t.titulo)).toEqual(["Hoy", "Turnos", "Personal"]);
    expect(tabsParaRoles(["logistica"]).map((t) => t.titulo)).toEqual(["Semana", "Mi ruta", "Bodega"]);
  });

  it("no muestra pestañas a las que el rol no tiene acceso", () => {
    // logística entra a Semana, Mi ruta y Bodega; ninguna pestaña debe salir de su acceso
    for (const t of tabsParaRoles(["finanzas"])) expect(t.item.roles?.includes("finanzas") ?? true).toBe(true);
    expect(tabsParaRoles([])).toEqual([]);
  });

  it("marca activa la pestaña aunque se esté en una pantalla hija", () => {
    const tabs = tabsParaRoles(["bodega"]);
    expect(tabActiva("/bodega/alistamiento/abc", tabs)).toBe("/bodega");
    expect(tabActiva("/hoy/personal/xyz", tabs)).toBe("/hoy");
    expect(tabActiva("/usuarios", tabs)).toBeNull();
  });
});
