-- Recorrido R10 · conductor.
-- #81 No se marca una ruta de un día que no ha llegado (salvo logística); la distancia al lugar se guarda y,
--     si pasa de 1 km, logística recibe el aviso.
-- #83 Una novedad al cerrar la entrega avisa a logística, bodega y al comercial del evento.
alter table public.ruta_paradas add column if not exists distancia_m integer;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_marcar_parada'::regproc);
  n := replace(d, $a$  if p_estado not in ('en_ruta', 'llego', 'hecha', 'omitida') then$a$, $b$  if ru.fecha > ((now() at time zone 'America/Bogota') - interval '5 hours')::date
     and p_estado <> 'omitida' and not public.has_any_role('{admin,logistica}'::public.user_role[]) then
    raise exception 'Esta ruta es del %: todavía no se puede marcar.', to_char(ru.fecha, 'DD/MM') using errcode = '22023';
  end if;
  if p_estado not in ('en_ruta', 'llego', 'hecha', 'omitida') then$b$);
  n := replace(n, $a$    nota = coalesce(nullif(trim(p_nota), ''), nota), marcado_por = auth.uid()
  where id = p_parada_id;$a$, $b$    nota = coalesce(nullif(trim(p_nota), ''), nota), marcado_por = auth.uid(),
    distancia_m = case when p_estado in ('llego', 'hecha') and p_lat is not null and pa.lat is not null
                       then round(public.fn_distancia_m(p_lat, p_lng, pa.lat, pa.lng))::int else distancia_m end
  where id = p_parada_id;

  if p_estado in ('llego', 'hecha') and p_lat is not null and pa.lat is not null and pa.distancia_m is null
     and public.fn_distancia_m(p_lat, p_lng, pa.lat, pa.lng) > 1000 then
    perform public._fn_avisar_roles(array['logistica'], 'Marcó lejos del lugar',
      format('%s · %s: se marcó "%s" a %s km de %s.', ru.vehiculo_nombre, coalesce(pa.evento, pa.lugar),
             case p_estado when 'llego' then 'llegué' else 'hecho' end,
             to_char(public.fn_distancia_m(p_lat, p_lng, pa.lat, pa.lng) / 1000.0, 'FM990D0'), pa.lugar),
      '/logistica');
  end if;

  if p_estado = 'hecha' and nullif(trim(p_nota), '') is not null and pa.tipo <> 'regreso' then
    perform public._fn_avisar_roles(array['logistica', 'bodega'], 'Novedad en ruta',
      format('%s · %s: %s', coalesce(pa.evento, pa.lugar), ru.vehiculo_nombre, trim(p_nota)), '/logistica');
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select c.comercial_id, 'Novedad en la entrega', format('%s: %s', e.nombre_evento, trim(p_nota)), '/eventos/' || e.id
    from public.evento_tramos t join public.eventos e on e.id = t.evento_id
    join public.cotizacion_versiones v on v.id = e.cotizacion_version_id join public.cotizaciones c on c.id = v.cotizacion_id
    where t.id = pa.tramo_id and c.comercial_id is not null;
  end if;$b$);
  if n = d or position('todavía no se puede marcar' in n) = 0 or position('Novedad en ruta' in n) = 0 then
    raise exception 'fn_marcar_parada: el reemplazo no aplicó';
  end if;
  execute n;
end $$;
