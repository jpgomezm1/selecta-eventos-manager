-- Cambio tardío (backlog F1.2.1 – F1.2.5, 2b §17).
-- Payload del cambio: { invitados?: int, hora_inicio?: 'HH:MM', hora_fin?: 'HH:MM',
--                       platos?: [{ plato_id, cantidad }] }   (cantidad 0 = quitar)

-- ── 0. Invitados en el evento (para poder cambiarlos sin tocar la cotización)
alter table public.eventos add column if not exists numero_invitados int;
update public.eventos e set numero_invitados = c.numero_invitados
from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id
where v.id = e.cotizacion_version_id and e.numero_invitados is null;

create or replace function public.trg_evento_desde_cotizacion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select coalesce(new.hora_inicio, c.hora_inicio),
         coalesce(new.hora_fin, c.hora_fin),
         coalesce(new.hora_montaje_inicio, c.hora_montaje_inicio),
         coalesce(new.empresa_emisora_id, c.empresa_emisora_id, cl.empresa_emisora_id),
         coalesce(new.tipo_evento, c.tipo_evento),
         coalesce(new.alcance, c.alcance),
         new.lugar_pagado_por_cliente or coalesce(c.lugar_pagado_por_cliente, false),
         coalesce(new.numero_invitados, c.numero_invitados)
    into new.hora_inicio, new.hora_fin, new.hora_montaje_inicio, new.empresa_emisora_id,
         new.tipo_evento, new.alcance, new.lugar_pagado_por_cliente, new.numero_invitados
  from public.cotizacion_versiones v
  join public.cotizaciones c on c.id = v.cotizacion_id
  left join public.clientes cl on cl.id = c.cliente_id
  where v.id = new.cotizacion_version_id;
  return new;
end;
$$;

-- ── 1. Congelamiento automático (F1.2.1) ───────────────────────────────────
create or replace function public.fn_congelar_eventos()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_dias int := coalesce((public.get_parametro('congelamiento_dias'))::int, 8);
  r record;
  n int := 0;
begin
  for r in select id from public.eventos where estado = 'confirmado' and fecha_evento <= current_date + v_dias loop
    perform set_config('selecta.cambio_estado', 'on', true);
    update public.eventos set estado = 'congelado', updated_at = now() where id = r.id;
    perform set_config('selecta.cambio_estado', '', true);
    insert into public.evento_estado_log (evento_id, de, a, motivo, cambiado_por)
    values (r.id, 'confirmado', 'congelado', format('Congelamiento automático (D-%s)', v_dias), null);
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.fn_congelar_eventos() from public, anon, authenticated;
do $$ begin perform cron.unschedule('congelar-eventos'); exception when others then null; end $$;
select cron.schedule('congelar-eventos', '5 11 * * *', 'select public.fn_congelar_eventos()');

-- ── 2. Versiones del evento (F1.2.2) ───────────────────────────────────────
create table if not exists public.evento_versiones (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  numero int not null,
  snapshot jsonb not null,           -- cómo estaba ANTES del cambio
  cambio jsonb not null,             -- el cambio aplicado
  impacto jsonb not null default '{}'::jsonb,
  motivo text,
  autor uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (evento_id, numero)
);
alter table public.evento_versiones enable row level security;
drop policy if exists leer on public.evento_versiones;
create policy leer on public.evento_versiones for select to authenticated using (auth.uid() is not null);

-- Costo de receta por porción de un plato (misma regla que construirCostoPorPlato).
create or replace function public.fn_costo_porcion_plato(p_plato_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(pi.cantidad * coalesce(i.costo_por_unidad, 0)), 0)
         / greatest(coalesce((select porciones_receta from public.platos_catalogo where id = p_plato_id), 1), 1)
  from public.plato_ingredientes pi
  left join public.ingredientes_catalogo i on i.id = pi.ingrediente_id
  where pi.plato_id = p_plato_id;
$$;

-- ── 3. Impacto de un cambio (F1.2.3) ───────────────────────────────────────
create or replace function public.fn_impacto_cambio_evento(p_evento_id uuid, p_cambio jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_lineas jsonb := '[]'::jsonb;
  v_dprecio numeric := 0;
  v_dcosto numeric := 0;
  r record;
  v_oc text;
begin
  select * into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;

  for r in
    select x.plato_id, greatest(x.cantidad, 0) as nueva,
           coalesce(rp.cantidad, 0) as actual,
           coalesce(rp.precio_unitario, pc.precio, 0) as precio,
           coalesce(rp.nombre, pc.nombre) as nombre
    from jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int)
    left join public.evento_requerimiento_platos rp on rp.evento_id = p_evento_id and rp.plato_id = x.plato_id
    left join public.platos_catalogo pc on pc.id = x.plato_id
  loop
    if r.nueva <> r.actual then
      v_lineas := v_lineas || jsonb_build_object('plato_id', r.plato_id, 'nombre', r.nombre, 'antes', r.actual, 'despues', r.nueva,
        'precio', r.precio, 'delta_precio', (r.nueva - r.actual) * r.precio,
        'delta_costo', round((r.nueva - r.actual) * public.fn_costo_porcion_plato(r.plato_id)));
      v_dprecio := v_dprecio + (r.nueva - r.actual) * r.precio;
      v_dcosto := v_dcosto + round((r.nueva - r.actual) * public.fn_costo_porcion_plato(r.plato_id));
    end if;
  end loop;

  select estado into v_oc from public.evento_orden_compra where evento_id = p_evento_id order by created_at desc limit 1;

  return jsonb_build_object(
    'estado_evento', e.estado,
    'dias_al_evento', e.fecha_evento - current_date,
    'requiere_aprobacion', e.estado = 'congelado',
    'invitados_antes', e.numero_invitados,
    'invitados_despues', coalesce((p_cambio->>'invitados')::int, e.numero_invitados),
    'horario_antes', concat_ws('–', to_char(e.hora_inicio, 'HH24:MI'), to_char(e.hora_fin, 'HH24:MI')),
    'horario_despues', concat_ws('–', coalesce(p_cambio->>'hora_inicio', to_char(e.hora_inicio, 'HH24:MI')), coalesce(p_cambio->>'hora_fin', to_char(e.hora_fin, 'HH24:MI'))),
    'lineas', v_lineas,
    'delta_precio', v_dprecio,
    'delta_costo', v_dcosto,
    'orden_compra', coalesce(v_oc, 'sin_orden'),
    'produccion_iniciada', current_date >= e.fecha_evento - 2
  );
end;
$$;
revoke execute on function public.fn_impacto_cambio_evento(uuid, jsonb) from public, anon;
grant execute on function public.fn_impacto_cambio_evento(uuid, jsonb) to authenticated;

-- ── 4. Aplicar el cambio (F1.2.4) y avisar (F1.2.5) ────────────────────────
create or replace function public.fn_aplicar_cambio_evento(p_evento_id uuid, p_cambio jsonb, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_imp jsonb;
  v_snapshot jsonb;
  r record;
  v_resumen text;
begin
  select * into e from public.eventos where id = p_evento_id for update;
  v_imp := public.fn_impacto_cambio_evento(p_evento_id, p_cambio);

  -- Foto de cómo estaba
  select jsonb_build_object(
    'invitados', e.numero_invitados,
    'hora_inicio', e.hora_inicio, 'hora_fin', e.hora_fin,
    'platos', coalesce((select jsonb_agg(jsonb_build_object('plato_id', plato_id, 'nombre', nombre, 'cantidad', cantidad, 'precio_unitario', precio_unitario))
                        from public.evento_requerimiento_platos where evento_id = p_evento_id), '[]'::jsonb)
  ) into v_snapshot;
  insert into public.evento_versiones (evento_id, numero, snapshot, cambio, impacto, motivo)
  values (p_evento_id, coalesce((select max(numero) from public.evento_versiones where evento_id = p_evento_id), 0) + 1,
          v_snapshot, p_cambio, v_imp, p_motivo);

  -- Platos
  for r in
    select x.plato_id, greatest(x.cantidad, 0) as cantidad, pc.nombre, pc.precio
    from jsonb_to_recordset(coalesce(p_cambio->'platos', '[]'::jsonb)) as x(plato_id uuid, cantidad int)
    left join public.platos_catalogo pc on pc.id = x.plato_id
  loop
    if r.cantidad = 0 then
      delete from public.evento_requerimiento_platos where evento_id = p_evento_id and plato_id = r.plato_id;
    elsif exists (select 1 from public.evento_requerimiento_platos where evento_id = p_evento_id and plato_id = r.plato_id) then
      update public.evento_requerimiento_platos set cantidad = r.cantidad, subtotal = r.cantidad * precio_unitario
      where evento_id = p_evento_id and plato_id = r.plato_id;
    else
      insert into public.evento_requerimiento_platos (evento_id, plato_id, nombre, precio_unitario, cantidad, subtotal)
      values (p_evento_id, r.plato_id, r.nombre, coalesce(r.precio, 0), r.cantidad, r.cantidad * coalesce(r.precio, 0));
    end if;
  end loop;

  -- Invitados y horario
  update public.eventos set
    numero_invitados = coalesce((p_cambio->>'invitados')::int, numero_invitados),
    hora_inicio = coalesce(nullif(p_cambio->>'hora_inicio', '')::time, hora_inicio),
    hora_fin = coalesce(nullif(p_cambio->>'hora_fin', '')::time, hora_fin),
    updated_at = now()
  where id = p_evento_id;

  -- La diferencia de precio se cobra como cargo del evento (entra al cierre).
  if (v_imp->>'delta_precio')::numeric > 0 then
    insert into public.evento_cargos_adicionales (evento_id, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id, 'Cambio tardío: ' || coalesce(p_motivo, 'ajuste del cliente'), 1, (v_imp->>'delta_precio')::numeric,
            'Generado al aplicar el cambio del evento');
  end if;

  -- La orden de compra sin comprar se vuelve a borrador para regenerarla.
  update public.evento_orden_compra set estado = 'borrador', updated_at = now()
  where evento_id = p_evento_id and estado = 'aprobada';

  -- Avisos a las áreas (F1.2.5)
  v_resumen := concat_ws(' · ',
    case when v_imp->>'invitados_antes' is distinct from v_imp->>'invitados_despues'
         then format('invitados %s → %s', v_imp->>'invitados_antes', v_imp->>'invitados_despues') end,
    case when v_imp->>'horario_antes' is distinct from v_imp->>'horario_despues'
         then format('horario %s → %s', v_imp->>'horario_antes', v_imp->>'horario_despues') end,
    (select string_agg(format('%s %s → %s', l->>'nombre', l->>'antes', l->>'despues'), ', ')
     from jsonb_array_elements(v_imp->'lineas') l));
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, 'Cambio en un evento',
         format('%s (%s): %s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'), coalesce(nullif(v_resumen, ''), 'sin cambios de cantidades')),
         '/eventos/' || p_evento_id
  from public.user_roles ur
  where ur.role in ('compras', 'produccion', 'bodega', 'logistica', 'personal');
end;
$$;
revoke execute on function public.fn_aplicar_cambio_evento(uuid, jsonb, text) from public, anon, authenticated;

-- Pedir el cambio: antes del congelamiento se aplica; congelado, pide aprobación.
create or replace function public.fn_solicitar_cambio_evento(p_evento_id uuid, p_cambio jsonb, p_motivo text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración cambian un evento.' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'El cambio necesita un motivo.' using errcode = '22023';
  end if;
  select * into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  if e.estado in ('tentativo', 'confirmado') then
    perform public.fn_aplicar_cambio_evento(p_evento_id, p_cambio, p_motivo);
    return 'aplicado';
  elsif e.estado = 'congelado' then
    perform public.fn_solicitar_aprobacion('cambio_tardio', 'evento', p_evento_id, p_motivo, p_cambio,
                                          public.fn_impacto_cambio_evento(p_evento_id, p_cambio));
    return 'pendiente';
  else
    raise exception 'Un evento en estado "%" ya no recibe cambios.', e.estado using errcode = '22023';
  end if;
end;
$$;
revoke execute on function public.fn_solicitar_cambio_evento(uuid, jsonb, text) from public, anon;
grant execute on function public.fn_solicitar_cambio_evento(uuid, jsonb, text) to authenticated;

-- Al aprobar un cambio tardío se aplica.
do $mig$
declare
  v_def text;
  v_ancla text := E'  if a.solicitado_por is not null then';
begin
  select pg_get_functiondef('public.fn_resolver_aprobacion(uuid,text,text)'::regprocedure) into v_def;
  if position('fn_aplicar_cambio_evento' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_resolver_aprobacion';
  end if;
  execute replace(v_def, v_ancla,
    E'  if p_decision = ''aprobada'' and a.tipo = ''cambio_tardio'' then\n'
    || E'    perform public.fn_aplicar_cambio_evento(a.entidad_id, a.payload, a.motivo);\n'
    || E'  end if;\n\n' || v_ancla);
end
$mig$;
