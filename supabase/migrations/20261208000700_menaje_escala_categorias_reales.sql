-- Recorrido #56 y #67: al subir invitados el menaje no se ajustaba porque las categorías de la regla
-- ('Vajilla', 'Cristalería', 'Cubertería'…) no son las del catálogo cargado el 2026-12-05 ('Copas', 'Cubiertos y utensilios'…).
-- Lo que se pone por cada invitado: platos, copas, vasos, cubiertos, tazas y servilletas (misma regla que el cotizador,
-- src/lib/menajeSugerido.ts). Las categorías viejas se mantienen por si vuelven.
create or replace function public._fn_menaje_es_por_invitado(p_categoria text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select coalesce(trim(p_categoria), '') ~* '^(platos|copas|copita|vasos|cubiertos|tazas|servilletas|vajilla|cristaler|cuberter|sillas)';
$$;
revoke execute on function public._fn_menaje_es_por_invitado(text) from public, anon;

create or replace function public._fn_menaje_por_invitados(p_evento_id uuid, p_nuevos integer)
 returns table(menaje_id uuid, nombre text, antes integer, despues integer, precio numeric)
 language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select rm.menaje_id, rm.nombre, rm.cantidad::int,
         greatest(ceil(rm.cantidad::numeric * p_nuevos / nullif(e.numero_invitados, 0)), 0)::int,
         coalesce(rm.precio_alquiler, 0)
  from public.eventos e
  join public.evento_requerimiento_menaje rm on rm.evento_id = e.id
  join public.menaje_catalogo mc on mc.id = rm.menaje_id
  where e.id = p_evento_id
    and coalesce(e.numero_invitados, 0) > 0
    and p_nuevos is not null and p_nuevos <> e.numero_invitados
    and public._fn_menaje_es_por_invitado(mc.categoria)
    and rm.cantidad > 0;
$function$;
