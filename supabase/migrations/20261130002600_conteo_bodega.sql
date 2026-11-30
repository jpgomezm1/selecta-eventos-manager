-- Conteo en bodega y diferencias (F1.3.8) + aviso de diferencia sitio/bodega (F1.3.9).
-- El conteo en bodega es la devolución oficial: llama a registrar_devolucion_menaje
-- (buenos = devueltos, rotos = merma, el resto faltante), que descuenta del
-- inventario lo roto y lo perdido y deja la reserva devuelta. Un solo camino.

-- Comparación por ítem.
create or replace function public.fn_comparacion_conteos(p_remision_id uuid)
returns table (menaje_id uuid, nombre text, despachado int,
               sitio_buenos int, sitio_rotos int, sitio_perdidos int,
               bodega_buenos int, bodega_rotos int, bodega_perdidos int, diferencia boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.id, m.nombre, ri.cantidad,
         s.buenos, s.rotos, s.perdidos, b.buenos, b.rotos, b.perdidos,
         (s.id is not null and b.id is not null and (s.buenos <> b.buenos or s.rotos <> b.rotos))
  from public.bodega_remision_items ri
  join public.menaje_catalogo m on m.id = ri.menaje_id
  left join public.bodega_conteos cs on cs.remision_id = ri.remision_id and cs.tipo = 'sitio'
  left join public.bodega_conteo_items s on s.conteo_id = cs.id and s.menaje_id = ri.menaje_id
  left join public.bodega_conteos cb on cb.remision_id = ri.remision_id and cb.tipo = 'bodega'
  left join public.bodega_conteo_items b on b.conteo_id = cb.id and b.menaje_id = ri.menaje_id
  where ri.remision_id = p_remision_id and ri.cantidad > 0
    and public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[])
  order by m.nombre;
$$;
revoke execute on function public.fn_comparacion_conteos(uuid) from public, anon;
grant execute on function public.fn_comparacion_conteos(uuid) to authenticated;

-- Estado de los conteos de una remisión (para la pantalla de bodega).
create or replace function public.fn_estado_conteos(p_remision_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'sitio', (select jsonb_build_object('contado_nombre', contado_nombre, 'cliente_nombre', cliente_nombre,
                                        'cliente_acepta', cliente_acepta, 'firma', firma_cliente is not null, 'contado_at', contado_at)
              from public.bodega_conteos where remision_id = p_remision_id and tipo = 'sitio'),
    'bodega', (select jsonb_build_object('contado_nombre', contado_nombre, 'contado_at', contado_at)
               from public.bodega_conteos where remision_id = p_remision_id and tipo = 'bodega'))
  where public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[]);
$$;
revoke execute on function public.fn_estado_conteos(uuid) from public, anon;
grant execute on function public.fn_estado_conteos(uuid) to authenticated;

-- fn_registrar_conteo: igual que antes + para 'bodega': aviso de diferencias y devolución.
create or replace function public.fn_registrar_conteo(
  p_client_id uuid, p_remision_id uuid, p_tipo text, p_items jsonb, p_contado_nombre text,
  p_cliente_nombre text, p_firma_cliente text, p_cliente_acepta boolean, p_contado_at timestamptz,
  p_observaciones text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  rem record;
  v_faltas text;
  v_dif text;
  v_comercial uuid;
  v_reserva uuid;
  v_dev jsonb;
begin
  select id into v_id from public.bodega_conteos where client_id = p_client_id;
  if v_id is not null then
    return jsonb_build_object('id', v_id, 'repetido', true);
  end if;

  if p_tipo not in ('sitio', 'bodega') then raise exception 'Tipo de conteo inválido.' using errcode = '22023'; end if;
  if p_tipo = 'sitio' and not public.fn_puede_contar(p_remision_id) then
    raise exception 'No tienes permiso para contar esta remisión.' using errcode = '42501';
  end if;
  if p_tipo = 'bodega' and not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'El conteo en bodega lo hace bodega.' using errcode = '42501';
  end if;
  if exists (select 1 from public.bodega_conteos where remision_id = p_remision_id and tipo = p_tipo) then
    raise exception 'Esta remisión ya tiene conteo %.', case p_tipo when 'sitio' then 'en sitio' else 'en bodega' end using errcode = '22023';
  end if;
  if coalesce(trim(p_contado_nombre), '') = '' then
    raise exception 'Falta el nombre de quien cuenta.' using errcode = '22023';
  end if;
  if p_tipo = 'sitio' and coalesce(p_firma_cliente, '') = '' and not (coalesce(p_cliente_acepta, false) and coalesce(trim(p_cliente_nombre), '') <> '') then
    raise exception 'Falta la firma del contacto del cliente o su aceptación con nombre.' using errcode = '22023';
  end if;

  select br.id, br.evento_id, br.movimiento_id, e.nombre_evento, e.fecha_evento, e.cotizacion_version_id into rem
  from public.bodega_remisiones br join public.eventos e on e.id = br.evento_id where br.id = p_remision_id;
  if not found then raise exception 'La remisión no existe.' using errcode = '22023'; end if;

  insert into public.bodega_conteos (client_id, remision_id, tipo, contado_nombre, cliente_nombre, firma_cliente,
                                     cliente_acepta, observaciones, contado_at)
  values (p_client_id, p_remision_id, p_tipo, trim(p_contado_nombre), nullif(trim(p_cliente_nombre), ''),
          nullif(p_firma_cliente, ''), coalesce(p_cliente_acepta, false), nullif(trim(p_observaciones), ''),
          least(coalesce(p_contado_at, now()), now()))
  returning id into v_id;

  insert into public.bodega_conteo_items (conteo_id, menaje_id, despachado, buenos, rotos, perdidos, foto_path, nota)
  select v_id, ri.menaje_id, ri.cantidad,
         least(greatest(coalesce((x.it->>'buenos')::int, 0), 0), ri.cantidad),
         least(greatest(coalesce((x.it->>'rotos')::int, 0), 0), ri.cantidad - least(greatest(coalesce((x.it->>'buenos')::int, 0), 0), ri.cantidad)),
         ri.cantidad - least(greatest(coalesce((x.it->>'buenos')::int, 0), 0), ri.cantidad)
           - least(greatest(coalesce((x.it->>'rotos')::int, 0), 0), ri.cantidad - least(greatest(coalesce((x.it->>'buenos')::int, 0), 0), ri.cantidad)),
         nullif(x.it->>'foto_path', ''), nullif(trim(x.it->>'nota'), '')
  from public.bodega_remision_items ri
  left join lateral (select it from jsonb_array_elements(p_items) it where (it->>'menaje_id')::uuid = ri.menaje_id limit 1) x on true
  where ri.remision_id = p_remision_id and ri.cantidad > 0;

  select string_agg(format('%s: %s', m.nombre,
           concat_ws(' y ', case when ci.rotos > 0 then ci.rotos || ' rotos' end, case when ci.perdidos > 0 then ci.perdidos || ' perdidos' end)),
           ', ' order by m.nombre)
    into v_faltas
  from public.bodega_conteo_items ci join public.menaje_catalogo m on m.id = ci.menaje_id
  where ci.conteo_id = v_id and (ci.rotos > 0 or ci.perdidos > 0);

  if p_tipo = 'bodega' then
    -- F1.3.9 · diferencias contra lo contado en el sitio.
    select string_agg(format('%s: sitio %s buenos/%s rotos, bodega %s/%s', d.nombre, d.sitio_buenos, d.sitio_rotos, d.bodega_buenos, d.bodega_rotos), '; ')
      into v_dif
    from public.fn_comparacion_conteos(p_remision_id) d where d.diferencia;

    -- La devolución oficial (descuenta merma y faltante del inventario).
    select reserva_id into v_reserva from public.menaje_movimientos where id = rem.movimiento_id;
    if v_reserva is null then
      select r.id into v_reserva from public.menaje_reservas r where r.evento_id = rem.evento_id and r.estado = 'confirmado' order by r.created_at limit 1;
    end if;
    select jsonb_agg(jsonb_build_object(
             'menaje_id', ci.menaje_id, 'cantidad_despachada', ci.despachado, 'cantidad_devuelta', ci.buenos,
             'merma', ci.rotos, 'causa', case when ci.rotos > 0 and ci.perdidos > 0 then 'otro' when ci.rotos > 0 then 'roto' when ci.perdidos > 0 then 'perdido' end, 'nota', ci.nota))
      into v_dev
    from public.bodega_conteo_items ci where ci.conteo_id = v_id;
    perform set_config('selecta.conteo_bodega', 'on', true);
    perform public.registrar_devolucion_menaje(v_reserva, rem.evento_id, v_dev);
    perform set_config('selecta.conteo_bodega', '', true);
  end if;

  if v_faltas is not null or v_dif is not null then
    select c.comercial_id into v_comercial
    from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id
    where v.id = rem.cotizacion_version_id;
  end if;

  if v_faltas is not null then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u.user_id,
           case p_tipo when 'sitio' then 'Faltante en el evento' else 'Faltante al llegar a bodega' end,
           format('%s (%s): %s', rem.nombre_evento, to_char(rem.fecha_evento, 'DD/MM'), v_faltas),
           '/eventos/' || rem.evento_id
    from (
      select v_comercial as user_id where v_comercial is not null
      union select user_id from public.user_roles where role in ('bodega', 'admin')
    ) u;
  end if;

  if v_dif is not null then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u.user_id, 'Diferencia entre sitio y bodega',
           format('%s (%s): %s', rem.nombre_evento, to_char(rem.fecha_evento, 'DD/MM'), v_dif),
           '/eventos/' || rem.evento_id
    from (
      select v_comercial as user_id where v_comercial is not null
      union select user_id from public.user_roles where role in ('bodega', 'admin')
    ) u;
  end if;

  return jsonb_build_object('id', v_id, 'repetido', false, 'faltantes', v_faltas, 'diferencias', v_dif);
end;
$$;
revoke execute on function public.fn_registrar_conteo(uuid, uuid, text, jsonb, text, text, text, boolean, timestamptz, text) from public, anon;
grant execute on function public.fn_registrar_conteo(uuid, uuid, text, jsonb, text, text, text, boolean, timestamptz, text) to authenticated;

-- La devolución directa queda solo para eventos que salieron sin remisión.
do $mig$
declare
  v_def text;
  v_ancla text := E'  if exists (\n    select 1 from public.menaje_movimientos\n    where reserva_id = p_reserva_id and tipo = ''ingreso''\n  ) then';
begin
  select pg_get_functiondef('public.registrar_devolucion_menaje(uuid,uuid,jsonb)'::regprocedure) into v_def;
  if position('selecta.conteo_bodega' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en registrar_devolucion_menaje';
  end if;
  execute replace(v_def, v_ancla,
       E'  -- F1.3.8 · con remisión, la devolución es el conteo en bodega\n'
    || E'  if coalesce(current_setting(''selecta.conteo_bodega'', true), '''') <> ''on''\n'
    || E'     and exists (select 1 from public.bodega_remisiones where evento_id = p_evento_id) then\n'
    || E'    raise exception ''Este evento salió con remisión: registra la devolución con el conteo en bodega (Bodega → Solicitudes).'' using errcode = ''22023'';\n'
    || E'  end if;\n\n' || v_ancla);
end
$mig$;
