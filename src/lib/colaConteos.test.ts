import { describe, expect, it, vi } from "vitest";
import { crearCola, perdidos, rutaFoto, type Almacen, type ConteoPendiente } from "./colaConteos";

function memoria(): Almacen {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const base = (id: string, foto = false): ConteoPendiente => ({
  client_id: id,
  remision_id: "rem-1",
  numero: "REM-0001",
  nombre_evento: "Boda",
  contado_nombre: "Carlos",
  cliente_nombre: "Laura",
  firma_cliente: null,
  cliente_acepta: true,
  observaciones: "",
  contado_at: "2026-11-30T20:00:00Z",
  items: [{ menaje_id: "copa", nombre: "Copa", despachado: 100, buenos: 92, rotos: 5, ...(foto ? { foto: "data:image/jpeg;base64,AAA" } : {}) }],
  intentos: 0,
});

describe("cola local de conteos (F1.3.7)", () => {
  it("calcula perdidos y la ruta de la foto", () => {
    expect(perdidos({ despachado: 100, buenos: 92, rotos: 5 })).toBe(3);
    expect(perdidos({ despachado: 10, buenos: 12, rotos: 0 })).toBe(0);
    expect(rutaFoto(base("c1"), "copa")).toBe("conteos/rem-1/c1/copa.jpg");
  });

  it("sin red: el conteo queda en el teléfono y se envía después", async () => {
    const cola = crearCola(memoria());
    cola.encolar(base("c1", true));
    const sinRed = { subirFoto: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")), registrar: vi.fn() };
    expect(await cola.enviarPendientes(sinRed)).toEqual({ enviados: 0, pendientes: 1 });
    expect(cola.listar()[0].intentos).toBe(1);
    expect(cola.listar()[0].rechazo).toBeUndefined();

    const conRed = { subirFoto: vi.fn().mockResolvedValue(undefined), registrar: vi.fn().mockResolvedValue(undefined) };
    expect(await cola.enviarPendientes(conRed)).toEqual({ enviados: 1, pendientes: 0 });
    expect(conRed.registrar).toHaveBeenCalledWith(expect.objectContaining({ client_id: "c1" }), { copa: "conteos/rem-1/c1/copa.jpg" });
    expect(cola.listar()).toEqual([]);
  });

  it("una foto que ya había subido en un intento anterior no frena el envío", async () => {
    const cola = crearCola(memoria());
    cola.encolar(base("c1", true));
    const env = { subirFoto: vi.fn().mockRejectedValue({ message: "The resource already exists" }), registrar: vi.fn().mockResolvedValue(undefined) };
    expect((await cola.enviarPendientes(env)).enviados).toBe(1);
  });

  it("un rechazo de la base se marca y no se reintenta solo", async () => {
    const cola = crearCola(memoria());
    cola.encolar(base("c1"));
    const env = { subirFoto: vi.fn(), registrar: vi.fn().mockRejectedValue({ code: "22023", message: "Esta remisión ya tiene conteo en sitio." }) };
    expect(await cola.enviarPendientes(env)).toEqual({ enviados: 0, pendientes: 0 });
    expect(cola.listar()[0].rechazo).toMatch(/ya tiene conteo/);
    await cola.enviarPendientes(env);
    expect(env.registrar).toHaveBeenCalledTimes(1);
  });

  it("no envía dos veces en paralelo", async () => {
    const cola = crearCola(memoria());
    cola.encolar(base("c1"));
    let soltar!: () => void;
    const env = { subirFoto: vi.fn(), registrar: vi.fn(() => new Promise<void>((r) => (soltar = r))) };
    const a = cola.enviarPendientes(env);
    const b = cola.enviarPendientes(env);
    await Promise.resolve();
    soltar();
    await Promise.all([a, b]);
    expect(env.registrar).toHaveBeenCalledTimes(1);
  });
});
