import { useQuery } from "@tanstack/react-query";
import { listParametros } from "@/integrations/supabase/apiAprobaciones";

/**
 * Valor global de un parámetro (F0.4.1), con su valor por defecto mientras
 * carga o si no existe. Para valores por cliente o emisora usar la RPC
 * get_parametro(clave, contexto) desde el servidor.
 */
export function useParametro<T = number>(clave: string, porDefecto: T): T {
  const { data } = useQuery({ queryKey: ["parametros"], queryFn: listParametros, staleTime: 5 * 60_000 });
  const p = data?.find((x) => x.clave === clave && x.alcance === "global");
  return (p?.valor as T | undefined) ?? porDefecto;
}
