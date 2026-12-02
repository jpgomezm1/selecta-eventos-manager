import { supabase } from "./client";
import { rpc } from "./rpc";

/** T.2 · salud del sistema: procesos automáticos, funciones, uso de APIs y errores del navegador. */
export interface SaludSistema {
  procesos: {
    nombre: string;
    horario: string;
    activo: boolean;
    ultima: { estado: string; inicio: string; fin: string | null; mensaje: string | null } | null;
    fallas_24h: number;
    corridas_24h: number;
  }[];
  funciones: { respuestas_6h: number; errores_6h: number; ultimos_errores: { cuando: string; estado: number | null; detalle: string }[] };
  apis_hoy: { api: "anthropic" | "google_maps"; llamadas: number; rechazadas: number; tope: number }[];
  apis_7d: { dia: string; api: string; llamadas: number }[];
  errores_cliente_24h: number;
  errores_cliente: { cuando: string; ruta: string | null; mensaje: string; usuario: string }[];
}

export const saludSistema = () => rpc<SaludSistema>("fn_salud_sistema");

/** T.2.1 · solo si hay sesión (la función también lo exige). */
export async function registrarErrorCliente(e: { ruta: string; mensaje: string; pila: string | null; navegador: string }) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  await rpc("fn_registrar_error_cliente", { p_ruta: e.ruta, p_mensaje: e.mensaje, p_pila: e.pila, p_navegador: e.navegador });
}
