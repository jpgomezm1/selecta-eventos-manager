-- B4 · los platos también se ajustan con los invitados (decisión de JP, 2026-12-06, tras el recorrido).
-- Si cambian los invitados, cada plato por persona sube o baja en la misma proporción (hacia arriba). Se considera
-- "por persona" el plato cuya cantidad es al menos la mitad de los invitados; lo que va por unidades sueltas
-- (una torta, una estación) se queda igual. Lo que escriba quien pide el cambio manda sobre lo sugerido.
-- fn_aplicar_cambio_evento aplica las líneas del impacto (antes leía solo lo que venía escrito en p_cambio.platos).

create or replace function public._fn_plato_sugerido(p_cantidad numeric, p_antes int, p_despues int)
returns int language sql immutable set search_path = public, pg_temp as $$
  select case
    when coalesce(p_cantidad, 0) <= 0 or coalesce(p_antes, 0) <= 0 or p_despues is null or p_despues = p_antes then coalesce(p_cantidad, 0)::int
    when p_cantidad < p_antes * 0.5 then p_cantidad::int
    else greatest(ceil(p_cantidad * p_despues::numeric / p_antes), 0)::int
  end;
$$;
revoke execute on function public._fn_plato_sugerido(numeric, int, int) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_impacto_cambio_evento'::regproc);
  n := replace(d, $q$  for r in
    select x.plato_id, greatest(x.cantidad, 0) as nueva,
           coalesce(rp.cantidad, 0) as actual,
           coalesce(rp.precio_unitario, pc.precio, 0) as precio,
           coalesce(rp.nombre, pc.nombre) as nombre
    from jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int)
    left join public.evento_requerimiento_platos rp on rp.evento_id = p_evento_id and rp.plato_id = x.plato_id
    left join public.platos_catalogo pc on pc.id = x.plato_id
  loop
    if r.nueva <> r.actual then
      v_lineas := v_lineas || jsonb_build_object('plato_id', r.plato_id, 'nombre', r.nombre, 'antes', r.actual, 'despues', r.nueva,$q$,
$q$  for r in
    select coalesce(x.plato_id, rp.plato_id) as plato_id,
           case when x.plato_id is not null then greatest(x.cantidad, 0)
                else public._fn_plato_sugerido(rp.cantidad, e.numero_invitados, v_nuevos) end as nueva,
           x.plato_id is not null as manual,
           coalesce(rp.cantidad, 0) as actual,
           coalesce(rp.precio_unitario, pc.precio, 0) as precio,
           coalesce(rp.nombre, pc.nombre) as nombre
    from (select * from public.evento_requerimiento_platos where evento_id = p_evento_id and plato_id is not null) rp
    full join jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int) on x.plato_id = rp.plato_id
    left join public.platos_catalogo pc on pc.id = coalesce(x.plato_id, rp.plato_id)
  loop
    if r.nueva <> r.actual then
      v_lineas := v_lineas || jsonb_build_object('plato_id', r.plato_id, 'nombre', r.nombre, 'antes', r.actual, 'despues', r.nueva, 'manual', r.manual,$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_impacto_cambio_evento'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_aplicar_cambio_evento'::regproc);
  n := replace(d, $q$    select x.plato_id, greatest(x.cantidad, 0) as cantidad, pc.nombre, pc.precio
    from jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int)
    left join public.platos_catalogo pc on pc.id = x.plato_id$q$,
$q$    select (l->>'plato_id')::uuid as plato_id, greatest((l->>'despues')::int, 0) as cantidad, pc.nombre, pc.precio
    from jsonb_array_elements(coalesce(v_imp->'lineas', '[]'::jsonb)) l
    left join public.platos_catalogo pc on pc.id = (l->>'plato_id')::uuid$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_aplicar_cambio_evento'; end if;
  execute n;
end $$;
