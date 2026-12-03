/** Colores de las rutas del plan, de la paleta de marca 2026 (el apoyo va en el color de advertencia). */
const TOKENS = ["--selecta-oliva", "--selecta-magenta", "--selecta-cielo-oscuro", "--selecta-petalo-oscuro"];

const token = (nombre: string, respaldo: string) => {
  if (typeof window === "undefined") return respaldo;
  const v = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  return v ? `hsl(${v})` : respaldo;
};

export const colorRuta = (i: number, apoyo = false) => token(apoyo ? "--warning" : TOKENS[i % TOKENS.length], "#555");
export const colorPeligro = () => token("--destructive", "#b33");
/** El lugar del evento en los mapas: oscuro, para que no se confunda con ningún camión. */
export const colorLugar = () => token("--foreground", "#222");
