-- F2.3.3 · Plan de producción: por día de producción (no por día del evento), lo que hay que
-- cocinar agrupado por receta y por sub-receta (todos los niveles). La producción empieza
-- produccion_dias_antes días antes del evento; los eventos grandes (desde
-- produccion_umbral_invitados) empiezan produccion_dias_extra días antes.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select * from (values
  ('produccion_umbral_invitados', '200'::jsonb, 'global', 'Eventos', 'Desde cuántos invitados un evento se empieza a producir antes', 'invitados', '200'::jsonb),
  ('produccion_dias_extra', '1'::jsonb, 'global', 'Eventos', 'Días adicionales de producción para los eventos grandes', 'días', '1'::jsonb)
) v(clave, valor, alcance, area, descripcion, unidad, def)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

create or replace function public.fn_dias_produccion(p_invitados int)
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((public.get_parametro('produccion_dias_antes', '{}'::jsonb))::int, 2)
       + case when coalesce(p_invitados, 0) >= coalesce((public.get_parametro('produccion_umbral_invitados', '{}'::jsonb))::int, 200)
              then coalesce((public.get_parametro('produccion_dias_extra', '{}'::jsonb))::int, 1) else 0 end;
$$;

create or replace function public.fn_plan_produccion(p_desde date, p_hasta date)
returns table (fecha_produccion date, tipo text, receta_id uuid, nombre text, cantidad numeric, unidad text, nivel int, eventos jsonb)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with recursive ev as (
    select e.id, e.nombre_evento, e.fecha_evento, e.numero_invitados,
           e.fecha_evento - public.fn_dias_produccion(e.numero_invitados) as fecha_prod
    from public.eventos e
    where e.estado in ('confirmado', 'congelado', 'en_ejecucion')
  ), base as (
    select ev.fecha_prod, ev.id as evento_id, ev.nombre_evento, ev.fecha_evento, rp.plato_id as receta_id, sum(rp.cantidad)::numeric as cant, 0 as nivel
    from ev join public.evento_requerimiento_platos rp on rp.evento_id = ev.id
    where ev.fecha_prod between p_desde and p_hasta
    group by ev.fecha_prod, ev.id, ev.nombre_evento, ev.fecha_evento, rp.plato_id
  ), arbol as (
    select * from base
    union all
    select a.fecha_prod, a.evento_id, a.nombre_evento, a.fecha_evento, s.subreceta_id,
           a.cant / coalesce(nullif(p.porciones_receta, 0), 1) * s.cantidad, a.nivel + 1
    from arbol a
    join public.platos_catalogo p on p.id = a.receta_id
    join public.plato_subrecetas s on s.plato_id = a.receta_id
    where a.nivel < 10
  )
  select a.fecha_prod,
         case when bool_and(a.nivel = 0) then 'plato' when bool_and(a.nivel > 0) then 'subreceta' else 'ambos' end,
         a.receta_id, pc.nombre, round(sum(a.cant), 2),
         case when bool_and(a.nivel = 0) then 'porciones' else coalesce(pc.rendimiento_unidad, 'porciones') end,
         min(a.nivel),
         jsonb_agg(distinct jsonb_build_object('evento_id', a.evento_id, 'evento', a.nombre_evento, 'fecha', a.fecha_evento))
  from arbol a join public.platos_catalogo pc on pc.id = a.receta_id
  where public.has_any_role('{admin,produccion,compras,cocina,comercial,operaciones}'::public.user_role[])
  group by a.fecha_prod, a.receta_id, pc.nombre, pc.rendimiento_unidad
  order by a.fecha_prod, max(a.nivel) desc, pc.nombre;
$$;
revoke execute on function public.fn_plan_produccion(date, date) from public, anon;
grant execute on function public.fn_plan_produccion(date, date) to authenticated;
