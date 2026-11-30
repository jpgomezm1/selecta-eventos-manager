/**
 * Equivalencia entre el cargo cotizado (personal_costos_catalogo.rol, en
 * lenguaje comercial) y el rol del empleado (personal.rol). F0.2.19.
 *
 * El catálogo de empleados hoy solo tiene Mesero, Coordinador, Chef,
 * Decorador y Otro: barman y steward caen en "Otro" hasta que exista un rol
 * propio (ver F0.3 · roles).
 */
const REGLAS: Array<[RegExp, string]> = [
  [/COORDINADOR|CAPIT[AÁ]N|WEDDING/i, "Coordinador"],
  [/MESERO|SERVICIO DE ALIMENTOS/i, "Mesero"],
  [/PARRILLERO|CHEF|COCIN/i, "Chef"],
  [/MONTAJE|DECORACI/i, "Decorador"],
];

export function rolEmpleadoDeCargo(cargoCotizado: string | null | undefined): string {
  const c = cargoCotizado ?? "";
  for (const [re, rol] of REGLAS) if (re.test(c)) return rol;
  return "Otro";
}

export interface FaltantePorRol {
  rol: string;
  requerido: number;
  asignado: number;
}

/** Roles donde hay menos personas asignadas que las cotizadas. */
export function faltantesPorRol(
  requeridos: Array<{ rol: string | null; cantidad: number | null }>,
  asignados: Array<{ rol: string | null }>
): FaltantePorRol[] {
  const req = new Map<string, number>();
  for (const r of requeridos) {
    const rol = rolEmpleadoDeCargo(r.rol);
    req.set(rol, (req.get(rol) ?? 0) + (Number(r.cantidad) || 0));
  }
  const asig = new Map<string, number>();
  for (const a of asignados) {
    const rol = a.rol || "Otro";
    asig.set(rol, (asig.get(rol) ?? 0) + 1);
  }
  return [...req.entries()]
    .map(([rol, requerido]) => ({ rol, requerido, asignado: asig.get(rol) ?? 0 }))
    .filter((f) => f.asignado < f.requerido);
}
