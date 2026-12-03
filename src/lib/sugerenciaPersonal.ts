/**
 * Personal sugerido para una cotización según los invitados y lo que lleva el menú
 * (reglas que aprobó el dueño el 2026-12-03). Las proporciones vienen de Parámetros;
 * los perfiles se reconocen por el nombre del cargo en el catálogo.
 */

export interface PlatoMenu {
  nombre: string;
  categoria?: string | null;
}

export interface MenajeMenu {
  categoria?: string | null;
}

export interface ContextoPersonal {
  invitados: number;
  platos: PlatoMenu[];
  menaje: MenajeMenu[];
}

export interface CargoCatalogo {
  id: string;
  rol: string;
}

/** Invitados por persona, para los perfiles que escalan con el evento. */
export interface ProporcionesPersonal {
  mesero: number;
  barman: number;
  parrillero: number;
  servicio_alimentos: number;
  steward: number;
}

export const PROPORCIONES_POR_DEFECTO: ProporcionesPersonal = {
  mesero: 10,
  barman: 50,
  parrillero: 80,
  servicio_alimentos: 50,
  steward: 50,
};

/** Clave de cada proporción en Parámetros. */
export const PARAMETRO_PROPORCION: Record<keyof ProporcionesPersonal, string> = {
  mesero: "personal_invitados_por_mesero",
  barman: "personal_invitados_por_barman",
  parrillero: "personal_invitados_por_parrillero",
  servicio_alimentos: "personal_invitados_por_servicio_alimentos",
  steward: "personal_invitados_por_steward",
};

export interface SugerenciaPersonal {
  costoId: string;
  rol: string;
  perfil: string;
  cantidad: number;
  motivo: string;
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const algunPlato = (ctx: ContextoPersonal, re: RegExp) =>
  ctx.platos.some((p) => re.test(sinTildes(`${p.categoria ?? ""} ${p.nombre}`)));

const BAR = /VINO|CERVEZ|COCTEL|LICOR|\bBAR\b/;
const PARRILLA = /PARRILL|ASADO|CHURRASC|BBQ|BARBACOA/;
/** Lo que no pide a nadie cocinando en el sitio: frío, horneado o bebida. */
const FRIO = /POSTRE|PANADER|BEBIDA|VINO|CERVEZ|COCTEL|REFRIGER|SALSA|ENSALAD|PASABOCA|SNACK/;
const MENAJE_LAVABLE = /VAJILLA|CRISTAL|CUBIER|PLATO|VASO|SERVICIO|COCCI/;
const MOBILIARIO = /MESA|SILLA|DECORA|CENTROS DE MESA|ILUMIN|ESTRUCTURA|LOUNGE|TEXTIL/;

interface Regla {
  perfil: string;
  cargo: RegExp;
  /** null = uno por evento. */
  proporcion: keyof ProporcionesPersonal | null;
  aplica: (ctx: ContextoPersonal) => boolean;
  porque: string;
}

const REGLAS: Regla[] = [
  { perfil: "Coordinador / capitán", cargo: /CAPITAN|COORDINADOR/, proporcion: null, aplica: () => true, porque: "uno por evento" },
  { perfil: "Mesero", cargo: /MESERO/, proporcion: "mesero", aplica: () => true, porque: "" },
  { perfil: "Barman", cargo: /BARMAN|BARTENDER/, proporcion: "barman", aplica: (c) => algunPlato(c, BAR), porque: "hay bar o cóctel" },
  { perfil: "Parrillero", cargo: /PARRILLER/, proporcion: "parrillero", aplica: (c) => algunPlato(c, PARRILLA), porque: "el menú tiene parrilla" },
  {
    perfil: "Servicio de alimentos",
    cargo: /SERVICIO DE ALIMENTOS|COCINER/,
    proporcion: "servicio_alimentos",
    // La parrilla la atiende el parrillero; el resto de lo caliente, servicio de alimentos.
    aplica: (c) =>
      c.platos.some((p) => {
        const t = sinTildes(`${p.categoria ?? ""} ${p.nombre}`);
        return !FRIO.test(t) && !PARRILLA.test(t);
      }),
    porque: "hay platos calientes servidos",
  },
  {
    perfil: "Steward",
    cargo: /STEWARD/,
    proporcion: "steward",
    aplica: (c) => c.menaje.some((m) => MENAJE_LAVABLE.test(sinTildes(m.categoria ?? ""))),
    porque: "Selecta lleva el menaje",
  },
  {
    perfil: "Montaje",
    cargo: /(^|[^S])MONTAJE/,
    proporcion: null,
    aplica: (c) => c.menaje.some((m) => MOBILIARIO.test(sinTildes(m.categoria ?? ""))),
    porque: "lleva mobiliario o decoración",
  },
  {
    perfil: "Desmontaje",
    cargo: /DESMONTAJE/,
    proporcion: null,
    aplica: (c) => c.menaje.some((m) => MOBILIARIO.test(sinTildes(m.categoria ?? ""))),
    porque: "lleva mobiliario o decoración",
  },
];

export function sugerirPersonal(
  catalogo: CargoCatalogo[],
  ctx: ContextoPersonal,
  proporciones: ProporcionesPersonal = PROPORCIONES_POR_DEFECTO
): SugerenciaPersonal[] {
  if (!(ctx.invitados > 0)) return [];
  const out: SugerenciaPersonal[] = [];
  for (const r of REGLAS) {
    if (!r.aplica(ctx)) continue;
    const cargo = catalogo.find((c) => r.cargo.test(sinTildes(c.rol)));
    if (!cargo) continue;
    let cantidad = 1;
    let motivo = r.porque;
    if (r.proporcion) {
      const cada = Math.max(1, Number(proporciones[r.proporcion]) || PROPORCIONES_POR_DEFECTO[r.proporcion]);
      cantidad = Math.max(1, Math.ceil(ctx.invitados / cada));
      motivo = [`1 por cada ${cada} invitados`, r.porque].filter(Boolean).join(" · ");
    }
    out.push({ costoId: cargo.id, rol: cargo.rol, perfil: r.perfil, cantidad, motivo });
  }
  return out;
}
