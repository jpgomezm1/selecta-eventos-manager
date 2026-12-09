-- Recorrido #94 · la tarjeta del envío urgente dice para qué fecha es y cuánto hay libre de cada pieza.
drop function if exists public.fn_envios_urgentes();
create function public.fn_envios_urgentes()
 returns table(id uuid, evento_id uuid, nombre_evento text, fecha_evento date, ubicacion text, items jsonb, causa text, estado text, created_at timestamptz)
 language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select u.id, u.evento_id, e.nombre_evento, e.fecha_evento, e.ubicacion,
         (select coalesce(jsonb_agg(it || jsonb_build_object('libre',
            greatest(m.stock_total - m.fuera_bodega
              - public._fn_menaje_reservado(m.id, e.fecha_evento, e.fecha_evento, public.fn_dias_lavado(m.id)), 0))), '[]'::jsonb)
          from jsonb_array_elements(u.items) it left join public.menaje_catalogo m on m.id = (it->>'menaje_id')::uuid),
         u.causa, u.estado, u.created_at
  from public.bodega_envios_urgentes u join public.eventos e on e.id = u.evento_id
  where u.estado = 'pendiente' and public.has_any_role_ver('{admin,bodega,logistica,comercial,conductor}'::public.user_role[])
  order by u.created_at;
$function$;
revoke execute on function public.fn_envios_urgentes() from public, anon;
grant execute on function public.fn_envios_urgentes() to authenticated;
