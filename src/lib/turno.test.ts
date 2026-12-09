import { describe, expect, it } from "vitest";
import { direccionLimpia, enlaceWhatsApp, mensajeTurno, telefonoWhatsApp, textoDistancia } from "./turno";

describe("telefonoWhatsApp", () => {
  it("agrega el 57 a un celular colombiano", () => {
    expect(telefonoWhatsApp("300 123 4567")).toBe("573001234567");
    expect(telefonoWhatsApp("+57 300-123-4567")).toBe("573001234567");
  });
  it("rechaza fijos cortos o vacíos", () => {
    expect(telefonoWhatsApp("4441234")).toBeNull();
    expect(telefonoWhatsApp(null)).toBeNull();
  });
});

describe("enlaceWhatsApp", () => {
  it("sin número deja elegir el contacto", () => {
    expect(enlaceWhatsApp(null, "hola")).toBe("https://wa.me/?text=hola");
  });
  it("codifica el texto", () => {
    expect(enlaceWhatsApp("3001234567", "a b")).toBe("https://wa.me/573001234567?text=a%20b");
  });
});

describe("mensajeTurno", () => {
  it("usa el primer nombre, el día y la franja", () => {
    const m = mensajeTurno({
      nombre: "Laura Gómez Ruiz",
      evento: "Boda Valentina",
      fecha: "2026-12-05",
      horaInicio: "18:00:00",
      horaFin: "23:00:00",
      cargo: "Mesero",
      url: "https://x/turno/abc",
    });
    expect(m).toContain("Hola Laura,");
    expect(m).toContain("sábado 5 de diciembre de 18:00 a 23:00 · Mesero");
    expect(m).toContain("https://x/turno/abc");
  });
});

describe("textoDistancia", () => {
  it("metros y kilómetros con coma", () => {
    expect(textoDistancia(16.4)).toBe("16 m");
    expect(textoDistancia(1112)).toBe("1,1 km");
    expect(textoDistancia(null)).toBe("distancia desconocida");
  });
});

describe("hora del turno en el link", () => {
  it("muestra la hora como la lee la gente: 4:00 p. m.", async () => {
    const { horaTurno } = await import("./turno");
    expect(horaTurno("16:00:00")?.replace(/\s/g, " ")).toMatch(/^4:00 p\. ?m\.$/);
    expect(horaTurno("08:30")?.replace(/\s/g, " ")).toMatch(/^8:30 a\. ?m\.$/);
    expect(horaTurno(null)).toBeNull();
  });
});

describe("direccionLimpia (recorrido #62)", () => {
  it("no repite partes ni muestra Colombia", () => {
    expect(direccionLimpia("Aranjuez, Medellín, Aranjuez, Medellín, Antioquia, Colombia", "Medellín")).toBe("Aranjuez, Medellín, Antioquia");
    expect(direccionLimpia("Cra 43A # 1-50", "Medellin")).toBe("Cra 43A # 1-50, Medellin");
    expect(direccionLimpia(null, null)).toBe("");
  });
});
