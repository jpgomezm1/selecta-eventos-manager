import { supabase } from "./client";

/**
 * Llamada a una función de la base sin pasar por los tipos generados.
 *
 * El archivo types.ts llegó al tamaño en que TypeScript deja de inferir las
 * consultas anidadas más complejas (degradan a any[] en archivos que no se
 * tocaron). Las funciones nuevas se llaman por aquí y no se agregan a
 * types.ts; el contrato vive en la migración y en el tipo del api que la usa.
 */
export async function rpc<T = unknown>(nombre: string, args?: Record<string, unknown>): Promise<T> {
  const llamar = supabase.rpc as unknown as (
    n: string,
    a?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
  const { data, error } = await llamar.call(supabase, nombre, args);
  if (error) throw error;
  return data as T;
}
