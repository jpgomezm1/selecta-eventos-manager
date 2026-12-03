import { format } from "date-fns";
import { es } from "date-fns/locale";
import { fechaLocal } from "@/lib/formato";

/** "jueves 15 de enero · 11:00" */
export function cuandoPrueba(p: { fecha: string; hora: string | null }): string {
  return `${format(fechaLocal(p.fecha), "EEEE d 'de' MMMM", { locale: es })}${p.hora ? ` · ${p.hora}` : ""}`;
}
