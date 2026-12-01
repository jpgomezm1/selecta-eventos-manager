/** F2.4.1 · capacidad útil: lo que de verdad cabe (canastas y mobiliario no encajan perfecto). */
export const capacidadUtil = (v: { capacidad_m3: number; factor_llenado: number }) =>
  Math.round(v.capacidad_m3 * v.factor_llenado * 10) / 10;

/** Viajes que necesita un volumen en un vehículo: ⌈volumen ÷ capacidad útil⌉ (mínimo 1 si hay carga). */
export const viajesNecesarios = (volumenM3: number, v: { capacidad_m3: number; factor_llenado: number }) =>
  volumenM3 > 0 ? Math.ceil(volumenM3 / (v.capacidad_m3 * v.factor_llenado)) : 0;
