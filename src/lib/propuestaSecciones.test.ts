import { describe, expect, it } from "vitest";
import type { CotizacionItemsState } from "@/types/cotizador";
import { agruparMenu, armarSecciones, categoriaMenu, itemsDePropuesta, nombreLegible, precioItem, precioSeccion, totalesPropuesta } from "./propuestaSecciones";
import { clavePedido, pedidosPorItem, pedidoValido, tiposPedidoPara, type PedidoCliente } from "./pedidosCliente";

const items = {
  platos: [
    { plato_id: "p1", nombre: "Ceviche", categoria: "Entrada", precio_unitario: 20_000, cantidad: 100 },
    { plato_id: "p2", nombre: "LOMO AL VINO", categoria: "Fuerte", precio_unitario: 50_000, cantidad: 100 },
    { plato_id: "p3", nombre: "Mini arepas", categoria: "Pasaboca", precio_unitario: 3_000, cantidad: 300 },
    { plato_id: "p4", nombre: "Limonada de coco", categoria: "Bebida", precio_unitario: 6_000, cantidad: 150 },
    { plato_id: "p5", nombre: "Postre sorpresa", categoria: null, precio_unitario: 8_000, cantidad: 100 },
  ],
  personal: [
    { personal_costo_id: "r1", rol: "Mesero", modalidad_cobro: "por_hora", tarifa_estimada_por_persona: 15_000, cantidad: 8, horas: 6 },
  ],
  transportes: [
    { transporte_id: "calc:entrega", lugar: "Entrega y recogida", tarifa_unitaria: 400_000, cantidad: 1 },
  ],
  menaje: [{ menaje_id: "m1", nombre: "Copa de vino", precio_alquiler: 1_500, cantidad: 100 }],
} as unknown as CotizacionItemsState;

const lugar = { id: "l1", nombre: "Hacienda", ciudad: "Rionegro", precio_referencia: 5_000_000 };

// 2.000.000 + 5.000.000 + 900.000 + 900.000 + 800.000 + 720.000 + 400.000 + 150.000 + 5.000.000
const TOTAL = 15_870_000;

describe("categoría de la carta", () => {
  it("lee las categorías del recetario", () => {
    expect(categoriaMenu("Pasaboca")).toBe("pasaboca");
    expect(categoriaMenu("Guarnición")).toBe("guarnicion");
    expect(categoriaMenu("Bebida")).toBe("bebida");
    expect(categoriaMenu(null)).toBe("otro");
    expect(categoriaMenu("Postres")).toBe("otro");
  });
});

describe("ítems de la propuesta", () => {
  it("personal por hora: tarifa × horas × personas", () => {
    const per = itemsDePropuesta(items).find((i) => i.tipo === "personal")!;
    expect(per.unitario).toBe(90_000);
    expect(per.total).toBe(720_000);
    expect(per.nombre).toBe("Mesero · 6 h");
  });
  it("un transporte calculado no tiene id de catálogo", () => {
    const t = itemsDePropuesta(items).find((i) => i.tipo === "transporte")!;
    expect(t.ref).toBeNull();
  });
  it("el lugar entra solo si tiene precio", () => {
    expect(itemsDePropuesta(items, lugar).some((i) => i.tipo === "lugar")).toBe(true);
    expect(itemsDePropuesta(items, { ...lugar, precio_referencia: 0 }).some((i) => i.tipo === "lugar")).toBe(false);
  });
});

describe("armado de secciones por plantilla", () => {
  it("boda: la carta agrupada en orden de servicio", () => {
    const s = armarSecciones("boda", items, lugar);
    expect(s.map((x) => x.clave)).toEqual(["menu", "personal", "logistica", "menaje", "lugar"]);
    expect(s[0].titulo).toBe("La carta");
    expect(s[0].grupos!.map((g) => g.titulo)).toEqual(["Pasabocas", "Entradas", "Platos fuertes", "Otros", "Bebidas"]);
  });
  it("cóctel: pasabocas y barra en secciones propias", () => {
    const s = armarSecciones("coctel", items, lugar);
    expect(s.map((x) => x.clave)).toEqual(["pasabocas", "bebidas", "menu", "personal", "logistica", "menaje", "lugar"]);
    expect(s.find((x) => x.clave === "bebidas")!.titulo).toBe("La barra");
    expect(s.find((x) => x.clave === "menu")!.items.map((i) => i.ref)).toEqual(["p1", "p2", "p5"]);
  });
  it("corporativo: logística antes del equipo", () => {
    const s = armarSecciones("corporativo", items, lugar);
    expect(s.map((x) => x.clave)).toEqual(["menu", "logistica", "personal", "menaje", "lugar"]);
  });
  it("sin secciones vacías", () => {
    const solo = { platos: items.platos, personal: [], transportes: [], menaje: [] } as CotizacionItemsState;
    expect(armarSecciones("social", solo).map((x) => x.clave)).toEqual(["menu"]);
    expect(armarSecciones("coctel", { ...solo, platos: [items.platos[0]] }).map((x) => x.clave)).toEqual(["menu"]);
  });
  it("todas las plantillas suman lo mismo", () => {
    for (const p of ["boda", "corporativo", "social", "coctel"] as const) {
      expect(totalesPropuesta(armarSecciones(p, items, lugar), null, 100).total).toBe(TOTAL);
    }
  });
  it("el override del admin manda y el por invitado sale de él", () => {
    const t = totalesPropuesta(armarSecciones("boda", items, lugar), 12_000_000, 100);
    expect(t.calculado).toBe(TOTAL);
    expect(t.total).toBe(12_000_000);
    expect(t.porInvitado).toBe(120_000);
  });
  it("agruparMenu ignora grupos vacíos", () => {
    expect(agruparMenu([])).toEqual([]);
  });
});

describe("nombres legibles", () => {
  it("las mayúsculas pasan a tipo título; lo demás queda igual", () => {
    expect(nombreLegible("LOMO AL VINO")).toBe("Lomo Al Vino");
    expect(nombreLegible("Ceviche de corvina")).toBe("Ceviche de corvina");
  });
});

describe("pedidos del cliente", () => {
  it("sobre un ítem: cambiar, quitar o cantidad; en general: agregar", () => {
    expect(tiposPedidoPara("plato")).toEqual(["cambiar", "quitar", "cantidad"]);
    expect(tiposPedidoPara("lugar")).toEqual(["cambiar", "quitar"]);
    expect(tiposPedidoPara("general")).toEqual(["agregar"]);
  });
  it("mismas reglas que la base", () => {
    expect(pedidoValido("cambiar", "  ", null)).toBe(false);
    expect(pedidoValido("cambiar", "vegetariano", null)).toBe(true);
    expect(pedidoValido("quitar", "", null)).toBe(true);
    expect(pedidoValido("cantidad", "", 120)).toBe(true);
    expect(pedidoValido("cantidad", "", 0)).toBe(false);
    expect(pedidoValido("agregar", "x".repeat(1001), null)).toBe(false);
  });
  it("cruza cada pedido con su ítem y opción", () => {
    const base: Omit<PedidoCliente, "id" | "item_tipo" | "item_ref" | "item_nombre"> = {
      version_id: "v1", tipo: "cambiar", cantidad: null, nota: "x", estado: "pendiente", created_at: "2026-12-02T10:00:00Z",
    };
    const pedidos: PedidoCliente[] = [
      { ...base, id: "a", item_tipo: "plato", item_ref: "p1", item_nombre: "Ceviche" },
      { ...base, id: "b", item_tipo: "transporte", item_ref: null, item_nombre: "Entrega y recogida" },
      { ...base, id: "c", item_tipo: "general", item_ref: null, item_nombre: null, tipo: "agregar" },
    ];
    const m = pedidosPorItem(pedidos);
    const [ceviche, , , , , , transporte] = itemsDePropuesta(items);
    expect(m.get(clavePedido("v1", ceviche.tipo, ceviche.ref, ceviche.nombre))!.map((p) => p.id)).toEqual(["a"]);
    expect(m.get(clavePedido("v1", transporte.tipo, transporte.ref, transporte.nombre))!.map((p) => p.id)).toEqual(["b"]);
    expect(m.get(clavePedido("v2", ceviche.tipo, ceviche.ref, ceviche.nombre))).toBeUndefined();
    expect(m.size).toBe(2);
  });
});

describe("lugar que paga el cliente (recorrido #19)", () => {
  it("se muestra con la nota y no suma", () => {

    const its = itemsDePropuesta(items, { ...lugar, precio_referencia: 0, gestionaCliente: true });
    const l = its.find((i) => i.tipo === "lugar")!;
    expect(l.total).toBe(0);
    expect(precioItem(l)).toBe("Lo gestiona el cliente");
    expect(precioSeccion({ subtotal: 0, items: [l] })).toBe("Lo gestiona el cliente");
  });
});

describe("rol para el cliente (QA 21-dic)", () => {
  it("cambia los nombres internos del catálogo", async () => {
    const { rolParaCliente } = await import("./propuestaSecciones");
    expect(rolParaCliente("COORDINADOR A&B CAPITAN SERVICIO")).toBe("Capitán de servicio");
    expect(rolParaCliente("PERSONAL DE SERVICIO MESERO POR HORA")).toBe("Mesero");
    expect(rolParaCliente("SERVICIO DE DESMONTAJE MOBILIARIO Y DECORACIÓN")).toBe("Desmontaje de mobiliario y decoración");
    expect(rolParaCliente("ROL RARO POR HORA")).toBe("Rol raro");
  });
});

describe("menaje sin notas de bodega (QA 21-dic)", () => {
  it("quita la nota interna y deja las medidas", async () => {
    const { sinNotaInterna } = await import("./propuestaSecciones");
    expect(sinNotaInterna("Antorchas (no todas están buenas)")).toBe("Antorchas");
    expect(sinNotaInterna("Bowl vidrio (una llegó rota)")).toBe("Bowl vidrio");
    expect(sinNotaInterna("Mesa redonda (10 personas)")).toBe("Mesa redonda (10 personas)");
  });
});
