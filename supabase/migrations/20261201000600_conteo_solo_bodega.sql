-- Decisión de JP (2026-12-01): el menaje y el mobiliario SOLO se cuentan en bodega (al salir, con la
-- remisión, y al regresar). Logística no cuenta en el lugar del evento ni al entregar ni al recoger.
--   · fn_registrar_conteo solo acepta el conteo de bodega (se quitan 'recepcion' y 'sitio').
--   · El acta de cierre toma los faltantes del conteo de bodega (llega después del evento).
--   · El envío urgente ya no nace de un conteo en el sitio: el encargado lo pide (fn_pedir_envio_urgente).
-- No había ningún conteo en sitio ni de recepción registrado.

alter table public.bodega_conteos drop constraint if exists bodega_conteos_tipo_check;
alter table public.bodega_conteos add constraint bodega_conteos_tipo_check check (tipo = 'bodega');

do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_registrar_conteo(uuid, uuid, text, jsonb, text, text, text, boolean, timestamp with time zone, text)'::regprocedure);
  d := replace(d,
    $r$if p_tipo not in ('sitio', 'bodega', 'recepcion') then raise exception 'Tipo de conteo inválido.' using errcode = '22023'; end if;$r$,
    $r$if p_tipo <> 'bodega' then raise exception 'El menaje y el mobiliario solo se cuentan en bodega, al salir y al regresar.' using errcode = '22023'; end if;$r$);
  if position('solo se cuentan en bodega' in d) = 0 then raise exception 'No se pudo ajustar fn_registrar_conteo'; end if;
  execute d;

  d := pg_get_functiondef('public.fn_resumen_acta(uuid)'::regprocedure);
  d := replace(d, $r$c.tipo = 'sitio'$r$, $r$c.tipo = 'bodega'$r$);
  if position($r$c.tipo = 'sitio'$r$ in d) > 0 then raise exception 'No se pudo ajustar fn_resumen_acta'; end if;
  execute d;
end $$;

-- El encargado (o comercial, logística, admin) pide a bodega lo que falta en el evento.
create or replace function public.fn_pedir_envio_urgente(p_evento_id uuid, p_items jsonb, p_causa text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_id uuid; v_items jsonb; v_texto text; ev record; v_comercial uuid;
begin
  if not (public.fn_puede_registrar_en_evento(p_evento_id)
          or public.has_any_role('{admin,comercial,logistica}'::public.user_role[])) then
    raise exception 'No puedes pedir envíos para este evento.' using errcode = '42501';
  end if;
  if p_causa not in ('error_despacho', 'pedido_cliente', 'otro') then
    raise exception 'Causa inválida.' using errcode = '22023';
  end if;

  select jsonb_agg(jsonb_build_object('menaje_id', m.id, 'nombre', m.nombre, 'cantidad', x.cantidad,
                                      'no_llego', 0, 'llego_roto', 0) order by m.nombre),
         string_agg(format('%s × %s', x.cantidad, m.nombre), ', ' order by m.nombre)
    into v_items, v_texto
  from (select (it->>'menaje_id')::uuid menaje_id, (it->>'cantidad')::int cantidad from jsonb_array_elements(p_items) it) x
  join public.menaje_catalogo m on m.id = x.menaje_id
  where x.cantidad > 0;
  if v_items is null then raise exception 'Indica al menos un ítem con cantidad.' using errcode = '22023'; end if;

  select e.id, e.nombre_evento, e.fecha_evento, e.cotizacion_version_id into ev from public.eventos e where e.id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;

  insert into public.bodega_envios_urgentes (evento_id, remision_id, items, causa)
  values (p_evento_id, (select id from public.bodega_remisiones where evento_id = p_evento_id order by created_at desc limit 1), v_items, p_causa)
  returning id into v_id;

  select c.comercial_id into v_comercial
  from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id where v.id = ev.cotizacion_version_id;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct u.user_id, 'Envío urgente', format('%s (%s): %s', ev.nombre_evento, to_char(ev.fecha_evento, 'DD/MM'), v_texto), '/bodega'
  from (select v_comercial as user_id where v_comercial is not null
        union select user_id from public.user_roles where role in ('bodega', 'logistica', 'admin')) u
  where u.user_id is distinct from auth.uid();
  return v_id;
end;
$$;
revoke execute on function public.fn_pedir_envio_urgente(uuid, jsonb, text) from public, anon;
grant execute on function public.fn_pedir_envio_urgente(uuid, jsonb, text) to authenticated;
