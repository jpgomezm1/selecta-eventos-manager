/**
 * Carta visual de platos del cotizador: agrupa el portafolio en secciones con orden de menú (como una carta de
 * restaurante) a partir de la categoría del recetario. Las categorías que no estén en el mapa caen en
 * "Más del portafolio", ordenadas alfabéticamente.
 */
export interface SeccionCarta<T> {
  clave: string;
  titulo: string;
  platos: T[];
}

/** Sección de la carta para cada categoría del recetario (normalizada sin tildes y en minúscula). */
const SECCION_DE: Record<string, string> = {
  pasaboca: "Pasabocas",
  pasabocas: "Pasabocas",
  callejero: "Pasabocas",
  "para compartir": "Para compartir",
  entrada: "Entradas",
  entradas: "Entradas",
  ensaladas: "Entradas",
  "fusion colombia": "Cocina de autor",
  mediterraneo: "Cocina de autor",
  "oriental-nikkei": "Cocina de autor",
  "por el mundo": "Cocina de autor",
  "tradicion colombia": "Cocina de autor",
  premium: "Cocina de autor",
  fuerte: "Platos fuertes",
  proteinas: "Platos fuertes",
  parrilladas: "Platos fuertes",
  bowls: "Platos fuertes",
  hamburguesas: "Platos fuertes",
  cotidianos: "Platos fuertes",
  acompanamientos: "Acompañamientos",
  guarnicion: "Acompañamientos",
  salsas: "Acompañamientos",
  "menu vegano": "Vegano e infantil",
  "menu infantil": "Vegano e infantil",
  postres: "Postres",
  panaderia: "Panadería y desayunos",
  desayunos: "Panadería y desayunos",
  refrigerios: "Refrigerios",
  cocteles: "Barra y bebidas",
  "vinos y cervezas": "Barra y bebidas",
  "bebidas frias y calientes": "Barra y bebidas",
  bebida: "Barra y bebidas",
  "bebidas servicio": "Barra y bebidas",
};

const ORDEN = [
  "Pasabocas",
  "Para compartir",
  "Entradas",
  "Cocina de autor",
  "Platos fuertes",
  "Acompañamientos",
  "Vegano e infantil",
  "Postres",
  "Panadería y desayunos",
  "Refrigerios",
  "Barra y bebidas",
];
const OTROS = "Más del portafolio";

export const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

export function seccionDeCategoria(categoria: string | null | undefined): string {
  return categoria ? SECCION_DE[normalizar(categoria)] ?? OTROS : OTROS;
}

/** Agrupa y ordena; dentro de cada sección, por nombre. Las secciones vacías no salen. */
export function armarCarta<T extends { nombre: string; categoria: string | null }>(platos: T[]): SeccionCarta<T>[] {
  const grupos = new Map<string, T[]>();
  for (const p of platos) {
    const s = seccionDeCategoria(p.categoria);
    grupos.set(s, [...(grupos.get(s) ?? []), p]);
  }
  const titulos = [...grupos.keys()].sort((a, b) => {
    const ia = ORDEN.indexOf(a);
    const ib = ORDEN.indexOf(b);
    return (ia < 0 ? ORDEN.length : ia) - (ib < 0 ? ORDEN.length : ib) || a.localeCompare(b, "es");
  });
  return titulos.map((titulo) => ({
    clave: normalizar(titulo).replace(/[^a-z0-9]+/g, "-"),
    titulo,
    platos: [...grupos.get(titulo)!].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
  }));
}

/** Búsqueda sin tildes por nombre o categoría. */
export function filtrarCarta<T extends { nombre: string; categoria: string | null }>(platos: T[], q: string): T[] {
  const n = normalizar(q);
  if (!n) return platos;
  return platos.filter((p) => normalizar(p.nombre).includes(n) || normalizar(p.categoria ?? "").includes(n));
}
