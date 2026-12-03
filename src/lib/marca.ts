/**
 * Marca Selecta (manual 2026). Los archivos viven en /public/marca (servidos por Netlify).
 * Logo = trébol + "selecta"; símbolo = solo el trébol. Usar la versión clara sobre oliva/magenta
 * y la magenta u oliva sobre beige (manual, "Uso del logo sobre el color").
 */
export const LOGO = {
  magenta: "/marca/logo-magenta.svg",
  oliva: "/marca/logo-oliva.svg",
  beige: "/marca/logo-beige.svg",
} as const;

export const SIMBOLO = {
  magenta: "/marca/simbolo-magenta.svg",
  oliva: "/marca/simbolo-oliva.svg",
  beige: "/marca/simbolo-beige.svg",
} as const;

/** PNG para jsPDF (no dibuja SVG). Proporción 1200 × 256. */
export const LOGO_PNG = {
  magenta: "/marca/logo-magenta.png",
  oliva: "/marca/logo-oliva.png",
  beige: "/marca/logo-beige.png",
} as const;
export const LOGO_PNG_PROPORCION = 1200 / 256;

export const ESLOGAN = "Todo en buenas manos";

/** Colores RGB del manual para los PDF. */
export const RGB = {
  oliva: [94, 87, 21],
  beige: [252, 246, 230],
  cielo: [185, 213, 219],
  magenta: [61, 12, 40],
  petalo: [208, 153, 182],
  profundo: [31, 10, 19],
} as const satisfies Record<string, readonly [number, number, number]>;
