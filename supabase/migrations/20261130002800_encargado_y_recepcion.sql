-- Vista del encargado (F1.4.1), recepción contra la remisión (F1.4.2) y envío
-- urgente (F1.3.11, sin tramos todavía: pedido urgente a bodega y logística).

-- ── Asignar encargado (F0.3.4 tenía la columna pero no la pantalla) ─────────
create or replace function public.fn_asignar_encargado(p_evento_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare e record;
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración asignan el encargado.' using errcode = '42501';
  end if;
  select id, nombre_evento, fecha_evento, encargado_id into e from public.eventos where id = p_evento_id for update;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  update public.eventos set encargado_id = p_user_id, updated_at = now() where id = p_evento_id;
  if p_user_id is not null and p_user_id is distinct from e.encargado_id then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    values (p_user_id, 'Eres el encargado de un evento',
            format('%s · %s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM')), '/hoy');
  end if;
end;
$$;
revoke execute on function public.fn_asignar_encargado(uuid, uuid) from public, anon;
grant execute on function public.fn_asignar_encargado(uuid, uuid) to authenticated;

-- ── Mis eventos del día ────────────────────────────────────────────────────
-- Para el encargado: los suyos. Admin y comercial pueden ver todos (p_todos).
create or replace function public.fn_mis_eventos(p_fecha date default null, p_todos boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(x order by x->>'hora_inicio' nulls last, x->>'nombre'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', e.id, 'nombre', e.nombre_evento, 'fecha', e.fecha_evento, 'estado', e.estado,
      'hora_montaje', to_char(e.hora_montaje_inicio, 'HH24:MI'), 'hora_inicio', to_char(e.hora_inicio, 'HH24:MI'),
      'hora_fin', to_char(e.hora_fin, 'HH24:MI'), 'invitados', e.numero_invitados, 'ubicacion', e.ubicacion,
      'encargado_id', e.encargado_id,
      'lugar', (select jsonb_build_object('nombre', l.nombre, 'direccion', coalesce(l.direccion_normalizada, l.direccion),
                                          'ciudad', l.ciudad, 'lat', l.lat, 'lng', l.lng, 'notas_logistica', l.notas_logistica,
                                          'horario_cargue', l.horario_cargue, 'acceso_camion', l.acceso_camion)
                from public.cotizacion_lugares l where l.cotizacion_id = c.id
                order by l.es_seleccionado desc, l.orden limit 1),
      'cliente', case when cl.id is null then null else jsonb_build_object('nombre', cl.nombre, 'telefono', cl.telefono) end,
      'contacto', (select jsonb_build_object('nombre', cc.nombre, 'telefono', cc.telefono, 'cargo', cc.cargo)
                   from public.cliente_contactos cc where cc.cliente_id = cl.id order by cc.es_principal desc, cc.created_at limit 1),
      'comercial', (select jsonb_build_object('nombre', p.nombre, 'telefono', p.telefono) from public.perfiles p where p.user_id = c.comercial_id),
      'remision', (select jsonb_build_object('id', r.id, 'numero', r.numero,
                     'recibida', exists (select 1 from public.bodega_conteos k where k.remision_id = r.id and k.tipo = 'recepcion'),
                     'contada', exists (select 1 from public.bodega_conteos k where k.remision_id = r.id and k.tipo = 'sitio'))
                   from public.bodega_remisiones r where r.evento_id = e.id)
    ) as x
    from public.eventos e
    left join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
    left join public.cotizaciones c on c.id = v.cotizacion_id
    left join public.clientes cl on cl.id = c.cliente_id
    where e.fecha_evento = coalesce(p_fecha, (now() at time zone 'America/Bogota')::date)
      and e.estado not in ('cancelado')
      and (e.encargado_id = auth.uid()
           or (p_todos and public.has_any_role('{admin,comercial}'::public.user_role[])))
  ) t;
$$;
revoke execute on function public.fn_mis_eventos(date, boolean) from public, anon;
grant execute on function public.fn_mis_eventos(date, boolean) to authenticated;

-- ── Envíos urgentes (F1.3.11) ──────────────────────────────────────────────
create table if not exists public.bodega_envios_urgentes (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  remision_id uuid,
  conteo_id uuid,
  items jsonb not null,
  causa text not null default 'error_despacho' check (causa in ('error_despacho', 'pedido_cliente', 'otro')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'cancelado')),
  atendido_por uuid references auth.users(id) on delete set null,
  atendido_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.bodega_envios_urgentes enable row level security;
drop policy if exists leer on public.bodega_envios_urgentes;
create policy leer on public.bodega_envios_urgentes for select to authenticated
  using (public.has_any_role('{admin,bodega,logistica,comercial,conductor}'::public.user_role[]));

create or replace function public.fn_envios_urgentes()
returns table (id uuid, evento_id uuid, nombre_evento text, ubicacion text, items jsonb, causa text, estado text, created_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id, u.evento_id, e.nombre_evento, e.ubicacion, u.items, u.causa, u.estado, u.created_at
  from public.bodega_envios_urgentes u join public.eventos e on e.id = u.evento_id
  where u.estado = 'pendiente' and public.has_any_role('{admin,bodega,logistica,comercial,conductor}'::public.user_role[])
  order by u.created_at;
$$;
revoke execute on function public.fn_envios_urgentes() from public, anon;
grant execute on function public.fn_envios_urgentes() to authenticated;

create or replace function public.fn_marcar_envio_urgente(p_id uuid, p_estado text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,bodega,logistica}'::public.user_role[]) then
    raise exception 'Solo bodega o logística atienden un envío urgente.' using errcode = '42501';
  end if;
  if p_estado not in ('enviado', 'cancelado') then raise exception 'Estado inválido.' using errcode = '22023'; end if;
  update public.bodega_envios_urgentes set estado = p_estado, atendido_por = auth.uid(), atendido_at = now()
  where id = p_id and estado = 'pendiente';
  if not found then raise exception 'El envío ya fue atendido.' using errcode = '22023'; end if;
end;
$$;
revoke execute on function public.fn_marcar_envio_urgente(uuid, text) from public, anon;
grant execute on function public.fn_marcar_envio_urgente(uuid, text) to authenticated;

-- ── Recepción: tercer tipo de conteo ───────────────────────────────────────
alter table public.bodega_conteos drop constraint if exists bodega_conteos_tipo_check;
alter table public.bodega_conteos add constraint bodega_conteos_tipo_check check (tipo in ('sitio', 'bodega', 'recepcion'));

-- fn_registrar_conteo: + 'recepcion' (encargado o logística, sin firma del
-- cliente; lo que no llegó o llegó roto crea el envío urgente).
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
  v_urg jsonb;
begin
  select id into v_id from public.bodega_conteos where client_id = p_client_id;
  if v_id is not null then
    return jsonb_build_object('id', v_id, 'repetido', true);
  end if;

  if p_tipo not in ('sitio', 'bodega', 'recepcion') then raise exception 'Tipo de conteo inválido.' using errcode = '22023'; end if;
  if p_tipo in ('sitio', 'recepcion') and not public.fn_puede_contar(p_remision_id) then
    raise exception 'No tienes permiso para contar esta remisión.' using errcode = '42501';
  end if;
  if p_tipo = 'bodega' and not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'El conteo en bodega lo hace bodega.' using errcode = '42501';
  end if;
  if exists (select 1 from public.bodega_conteos where remision_id = p_remision_id and tipo = p_tipo) then
    raise exception 'Esta remisión ya tiene %.', case p_tipo when 'sitio' then 'conteo en sitio' when 'bodega' then 'conteo en bodega' else 'recepción' end using errcode = '22023';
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
           concat_ws(' y ', case when ci.rotos > 0 then ci.rotos || case when p_tipo = 'recepcion' then ' llegaron rotos' else ' rotos' end end,
                            case when ci.perdidos > 0 then ci.perdidos || case when p_tipo = 'recepcion' then ' no llegaron' else ' perdidos' end end)),
           ', ' order by m.nombre)
    into v_faltas
  from public.bodega_conteo_items ci join public.menaje_catalogo m on m.id = ci.menaje_id
  where ci.conteo_id = v_id and (ci.rotos > 0 or ci.perdidos > 0);

  if p_tipo = 'bodega' then
    select string_agg(format('%s: sitio %s buenos/%s rotos, bodega %s/%s', d.nombre, d.sitio_buenos, d.sitio_rotos, d.bodega_buenos, d.bodega_rotos), '; ')
      into v_dif
    from public.fn_comparacion_conteos(p_remision_id) d where d.diferencia;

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

  if p_tipo = 'recepcion' and v_faltas is not null then
    -- F1.3.11 · lo que no llegó (o llegó roto) se pide urgente, atribuido a error de despacho.
    select jsonb_agg(jsonb_build_object('menaje_id', ci.menaje_id, 'nombre', m.nombre, 'cantidad', ci.rotos + ci.perdidos,
                                        'no_llego', ci.perdidos, 'llego_roto', ci.rotos))
      into v_urg
    from public.bodega_conteo_items ci join public.menaje_catalogo m on m.id = ci.menaje_id
    where ci.conteo_id = v_id and (ci.rotos > 0 or ci.perdidos > 0);
    insert into public.bodega_envios_urgentes (evento_id, remision_id, conteo_id, items)
    values (rem.evento_id, p_remision_id, v_id, v_urg);
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u.user_id, 'Envío urgente',
           format('%s (%s): %s', rem.nombre_evento, to_char(rem.fecha_evento, 'DD/MM'), v_faltas), '/bodega'
    from (
      select v_comercial as user_id where v_comercial is not null
      union select user_id from public.user_roles where role in ('bodega', 'logistica', 'admin')
    ) u;
  elsif v_faltas is not null then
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

-- La comparación sitio/bodega no debe mezclar la recepción: ya filtra por tipo.
-- La lista de conteos pendientes: excluir remisiones ya contadas en sitio (igual que antes).
