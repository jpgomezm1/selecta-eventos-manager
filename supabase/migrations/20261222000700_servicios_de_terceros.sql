-- QA2 Bloque B (decisión de JP, 22-dic): servicios de terceros (carpa, planta,
-- pista, sonido…) como línea de la cotización con costo, precio y proveedor.
--   · Suman al total de la opción (y por eso a la factura y al plan de pagos).
--   · El evento los hereda. Al confirmarlo se crean solos el costo del evento
--     (evento_costos, categoría "Servicios de terceros") y, si tiene proveedor,
--     la cuenta por pagar (origen 'tercero', con evento_id: no es gasto general).
--   · Cuando llega la factura del proveedor (correo o gasto a mano), se cruza con
--     esa cuenta: la de la factura toma el evento y la provisional se anula. Así no
--     se cuenta dos veces ni en caja ni en resultados.
--   · Cancelar el evento anula la cuenta y el costo si no se le ha pagado nada.

-- ── Tablas ───────────────────────────────────────────────────────────────
create table if not exists public.cotizacion_terceros_items (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references public.cotizaciones(id) on delete cascade,
  cotizacion_version_id uuid not null references public.cotizacion_versiones(id) on delete cascade,
  descripcion text not null check (btrim(descripcion) <> ''),
  proveedor_id uuid references public.proveedores(id) on delete set null,
  cantidad numeric not null check (cantidad > 0),
  costo_unitario numeric not null default 0 check (costo_unitario >= 0),
  precio_unitario numeric not null check (precio_unitario >= 0),
  subtotal numeric not null default 0,
  orden int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists cotizacion_terceros_items_version_idx on public.cotizacion_terceros_items (cotizacion_version_id);
alter table public.cotizacion_terceros_items enable row level security;
create policy leer on public.cotizacion_terceros_items for select
  using (public.has_any_role('{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}'::public.user_role[]));
create policy gerencia_lee on public.cotizacion_terceros_items for select
  using (public.has_any_role('{gerencia}'::public.user_role[]));
create policy crear on public.cotizacion_terceros_items for insert
  with check (public.has_any_role('{admin,comercial}'::public.user_role[]));
create policy editar on public.cotizacion_terceros_items for update
  using (public.has_any_role('{admin,comercial}'::public.user_role[]))
  with check (public.has_any_role('{admin,comercial}'::public.user_role[]));
create policy borrar on public.cotizacion_terceros_items for delete
  using (public.has_any_role('{admin,comercial}'::public.user_role[]));

create table if not exists public.evento_requerimiento_terceros (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  descripcion text not null,
  proveedor_id uuid references public.proveedores(id) on delete set null,
  cantidad numeric not null,
  costo_unitario numeric not null default 0,
  precio_unitario numeric not null default 0,
  subtotal numeric not null default 0,
  evento_costo_id uuid references public.evento_costos(id) on delete set null,
  cuenta_por_pagar_id uuid references public.cuentas_por_pagar(id) on delete set null,
  orden int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists evento_requerimiento_terceros_evento_idx on public.evento_requerimiento_terceros (evento_id);
alter table public.evento_requerimiento_terceros enable row level security;
create policy leer on public.evento_requerimiento_terceros for select
  using (public.has_any_role('{admin,comercial,finanzas,compras,logistica,bodega,gerencia}'::public.user_role[]));
-- Escritura solo por las funciones de abajo.

alter table public.cuentas_por_pagar drop constraint if exists cuentas_por_pagar_origen_check;
alter table public.cuentas_por_pagar add constraint cuentas_por_pagar_origen_check
  check (origen = any (array['recepcion', 'vehiculo_apoyo', 'gasto', 'factura_compra', 'tercero']));

-- ── Total de la opción ───────────────────────────────────────────────────
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_total_version(uuid)'::regprocedure);
  v_new := replace(v_def,
    '+ coalesce((select sum(subtotal) from public.cotizacion_menaje_items where cotizacion_version_id = p_version_id), 0)',
    '+ coalesce((select sum(subtotal) from public.cotizacion_menaje_items where cotizacion_version_id = p_version_id), 0)
  + coalesce((select sum(subtotal) from public.cotizacion_terceros_items where cotizacion_version_id = p_version_id), 0)');
  if v_new = v_def then raise exception 'fn_total_version: no aplicó'; end if;
  execute v_new;
end $$;

-- ── Guardar la cotización ────────────────────────────────────────────────
do $$
declare v_def text; v_new text; v_ancla text := 'from jsonb_array_elements(coalesce(v_items->''menaje'', ''[]''::jsonb)) as x;';
begin
  v_def := pg_get_functiondef('public.create_cotizacion_with_versions(jsonb)'::regprocedure);
  v_new := replace(v_def, v_ancla, v_ancla || '

    insert into public.cotizacion_terceros_items (
      cotizacion_id, cotizacion_version_id, descripcion, proveedor_id, cantidad,
      costo_unitario, precio_unitario, subtotal, orden
    )
    select v_cotizacion_id, v_ver_id, btrim(t.x->>''descripcion''), nullif(t.x->>''proveedor_id'', '''')::uuid,
           (t.x->>''cantidad'')::numeric, coalesce(nullif(t.x->>''costo_unitario'', '''')::numeric, 0),
           (t.x->>''precio_unitario'')::numeric, (t.x->>''precio_unitario'')::numeric * (t.x->>''cantidad'')::numeric, t.o
    from jsonb_array_elements(coalesce(v_items->''terceros'', ''[]''::jsonb)) with ordinality as t(x, o);');
  if v_new = v_def then raise exception 'create_cotizacion_with_versions: no aplicó'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.fn_update_version_cotizacion_atomic(jsonb)'::regprocedure);
  v_new := replace(v_def,
    'delete from public.cotizacion_menaje_items where cotizacion_version_id = v_version_id;',
    'delete from public.cotizacion_menaje_items where cotizacion_version_id = v_version_id;
  delete from public.cotizacion_terceros_items where cotizacion_version_id = v_version_id;');
  v_new := replace(v_new, v_ancla, v_ancla || '

  insert into public.cotizacion_terceros_items (
    cotizacion_id, cotizacion_version_id, descripcion, proveedor_id, cantidad,
    costo_unitario, precio_unitario, subtotal, orden
  )
  select v_cotizacion_id, v_version_id, btrim(t.x->>''descripcion''), nullif(t.x->>''proveedor_id'', '''')::uuid,
         (t.x->>''cantidad'')::numeric, coalesce(nullif(t.x->>''costo_unitario'', '''')::numeric, 0),
         (t.x->>''precio_unitario'')::numeric, (t.x->>''precio_unitario'')::numeric * (t.x->>''cantidad'')::numeric, t.o
  from jsonb_array_elements(coalesce(v_items->''terceros'', ''[]''::jsonb)) with ordinality as t(x, o);');
  if v_new = v_def or position('cotizacion_terceros_items (' in v_new) = 0 then
    raise exception 'fn_update_version_cotizacion_atomic: no aplicó';
  end if;
  execute v_new;
end $$;

-- ── Propuesta pública: sin el costo ──────────────────────────────────────
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure);
  v_new := replace(v_def,
    'where m.cotizacion_version_id = v.id), ''[]''::jsonb)
        )',
    'where m.cotizacion_version_id = v.id), ''[]''::jsonb),
          ''terceros'', coalesce((
            select jsonb_agg(jsonb_build_object(
              ''descripcion'', t.descripcion, ''precio_unitario'', t.precio_unitario, ''cantidad'', t.cantidad)
              order by t.orden)
            from public.cotizacion_terceros_items t
            where t.cotizacion_version_id = v.id), ''[]''::jsonb)
        )');
  if v_new = v_def then raise exception 'fn_cotizacion_publica: no aplicó'; end if;
  execute v_new;
end $$;

-- ── El evento hereda los terceros ────────────────────────────────────────
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.ensure_event_from_version(uuid, uuid, text, date, text, text)'::regprocedure);
  v_new := replace(v_def,
    '  where cmi.cotizacion_version_id = p_cotizacion_version_id;
',
    '  where cmi.cotizacion_version_id = p_cotizacion_version_id;

  insert into public.evento_requerimiento_terceros (
    evento_id, descripcion, proveedor_id, cantidad, costo_unitario, precio_unitario, subtotal, orden
  )
  select v_evento_id, t.descripcion, t.proveedor_id, t.cantidad, t.costo_unitario, t.precio_unitario, t.subtotal, t.orden
  from public.cotizacion_terceros_items t
  where t.cotizacion_version_id = p_cotizacion_version_id;
');
  if v_new = v_def then raise exception 'ensure_event_from_version: no aplicó'; end if;
  execute v_new;
end $$;

-- ── Costo y cuenta por pagar ─────────────────────────────────────────────
-- Crea lo que falte (idempotente): el costo siempre, la cuenta si hay proveedor y costo.
create or replace function public._fn_terceros_contratar(p_evento_id uuid)
returns int language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare t record; e record; v_costo uuid; v_cxp uuid; v_monto numeric; n int := 0;
begin
  select id, nombre_evento, fecha_evento into e from public.eventos where id = p_evento_id;
  for t in select r.*, p.nombre as proveedor_nombre, p.dias_credito
           from public.evento_requerimiento_terceros r
           left join public.proveedores p on p.id = r.proveedor_id
           where r.evento_id = p_evento_id
           order by r.orden loop
    v_monto := round(t.costo_unitario * t.cantidad);
    if t.evento_costo_id is null and v_monto > 0 then
      insert into public.evento_costos (evento_id, categoria, descripcion, proveedor, monto, estado_pago)
      values (p_evento_id, 'Servicios de terceros', t.descripcion, t.proveedor_nombre, v_monto, 'pendiente')
      returning id into v_costo;
      update public.evento_requerimiento_terceros set evento_costo_id = v_costo where id = t.id;
      n := n + 1;
    end if;
    if t.cuenta_por_pagar_id is null and t.proveedor_id is not null and v_monto > 0 then
      insert into public.cuentas_por_pagar (proveedor_id, origen, evento_id, fecha_factura, monto, vencimiento,
                                            estado, categoria, centro_costo, notas)
      values (t.proveedor_id, 'tercero', p_evento_id, current_date, v_monto,
              coalesce(e.fecha_evento, current_date) + coalesce(t.dias_credito, 0),
              'pendiente', 'Servicios de terceros', null,
              'Servicio de tercero: ' || t.descripcion || ' · ' || e.nombre_evento
                || '. Provisional: al llegar la factura del proveedor queda ligada a ella.')
      returning id into v_cxp;
      update public.evento_requerimiento_terceros set cuenta_por_pagar_id = v_cxp where id = t.id;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public._fn_terceros_contratar(uuid) from public, anon, authenticated;

-- Al cancelar: anula lo que no se ha pagado; lo pagado se queda (es costo real).
create or replace function public._fn_terceros_liberar(p_evento_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare t record; v_pagado boolean;
begin
  for t in select * from public.evento_requerimiento_terceros where evento_id = p_evento_id loop
    v_pagado := t.cuenta_por_pagar_id is not null and exists (
      select 1 from public.cxp_pagos where cxp_id = t.cuenta_por_pagar_id);
    if v_pagado then continue; end if;
    if t.cuenta_por_pagar_id is not null then
      update public.cuentas_por_pagar
      set estado = 'anulada', notas = coalesce(notas, '') || ' · Anulada: se canceló el evento.'
      where id = t.cuenta_por_pagar_id and estado = 'pendiente';
    end if;
    if t.evento_costo_id is not null then
      delete from public.evento_costos where id = t.evento_costo_id;
    end if;
    update public.evento_requerimiento_terceros set cuenta_por_pagar_id = null, evento_costo_id = null where id = t.id;
  end loop;
end $$;
revoke execute on function public._fn_terceros_liberar(uuid) from public, anon, authenticated;

create or replace function public.trg_evento_terceros()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not exists (select 1 from public.evento_requerimiento_terceros where evento_id = new.id) then return null; end if;
  if new.estado in ('confirmado', 'congelado') and old.estado not in ('confirmado', 'congelado', 'en_ejecucion') then
    perform public._fn_terceros_contratar(new.id);
    perform public._fn_avisar_roles(array['compras', 'finanzas'],
      'Contratar servicios de terceros',
      'Se confirmó ' || new.nombre_evento || ' (' || to_char(new.fecha_evento, 'DD/MM/YYYY') || '): '
        || (select string_agg(descripcion, ', ' order by orden) from public.evento_requerimiento_terceros where evento_id = new.id)
        || '. El costo y la cuenta por pagar ya quedaron creados.',
      '/eventos/' || new.id);
  elsif new.estado = 'cancelado' and old.estado <> 'cancelado' then
    perform public._fn_terceros_liberar(new.id);
  end if;
  return null;
end $$;
revoke execute on function public.trg_evento_terceros() from public, anon, authenticated;
drop trigger if exists evento_terceros on public.eventos;
create trigger evento_terceros after update of estado on public.eventos
for each row execute function public.trg_evento_terceros();

-- Poner el proveedor que faltaba (o cambiarlo si aún no hay pagos ni factura).
create or replace function public.fn_tercero_asignar_proveedor(p_tercero_id uuid, p_proveedor_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare t record; e record;
begin
  if not public.has_any_role('{admin,finanzas,compras,comercial}'::public.user_role[]) then
    raise exception 'No puedes cambiar el proveedor de este servicio.' using errcode = '42501';
  end if;
  select * into t from public.evento_requerimiento_terceros where id = p_tercero_id for update;
  if not found then raise exception 'El servicio no existe.' using errcode = '22023'; end if;
  if not exists (select 1 from public.proveedores where id = p_proveedor_id) then
    raise exception 'El proveedor no existe.' using errcode = '22023';
  end if;
  if t.cuenta_por_pagar_id is not null then
    if exists (select 1 from public.cxp_pagos where cxp_id = t.cuenta_por_pagar_id)
       or exists (select 1 from public.cuentas_por_pagar where id = t.cuenta_por_pagar_id and origen <> 'tercero') then
      raise exception 'Este servicio ya tiene factura o pagos: cambia el proveedor desde Cuentas por pagar.' using errcode = '22023';
    end if;
    update public.cuentas_por_pagar set proveedor_id = p_proveedor_id where id = t.cuenta_por_pagar_id;
  end if;
  update public.evento_requerimiento_terceros set proveedor_id = p_proveedor_id where id = p_tercero_id;
  update public.evento_costos set proveedor = (select nombre from public.proveedores where id = p_proveedor_id)
  where id = t.evento_costo_id;
  select estado into e from public.eventos where id = t.evento_id;
  if e.estado in ('confirmado', 'congelado', 'en_ejecucion', 'cerrado_operativo', 'facturado', 'pagado') then
    perform public._fn_terceros_contratar(t.evento_id);
  end if;
end $$;
revoke execute on function public.fn_tercero_asignar_proveedor(uuid, uuid) from public, anon;
grant execute on function public.fn_tercero_asignar_proveedor(uuid, uuid) to authenticated;

-- ── La factura del proveedor toma el lugar de la cuenta provisional ─────
create or replace function public.trg_cxp_toma_tercero()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare t record;
begin
  if new.origen not in ('factura_compra', 'gasto') or new.estado = 'anulada' or new.evento_id is not null then
    return null;
  end if;
  select r.id, r.evento_id, r.cuenta_por_pagar_id, r.descripcion into t
  from public.evento_requerimiento_terceros r
  join public.cuentas_por_pagar c on c.id = r.cuenta_por_pagar_id
  join public.eventos e on e.id = r.evento_id
  where c.origen = 'tercero' and c.estado = 'pendiente' and c.proveedor_id = new.proveedor_id
    and not exists (select 1 from public.cxp_pagos p where p.cxp_id = c.id)
    and e.fecha_evento between new.fecha_factura - 45 and new.fecha_factura + 45
  order by abs(c.monto - new.monto), abs(e.fecha_evento - new.fecha_factura)
  limit 1;
  if not found then return null; end if;

  update public.cuentas_por_pagar
  set evento_id = t.evento_id, categoria = 'Servicios de terceros',
      notas = coalesce(nullif(notas, '') || ' · ', '') || 'Servicio de tercero: ' || t.descripcion
  where id = new.id;
  update public.cuentas_por_pagar
  set estado = 'anulada',
      notas = coalesce(notas, '') || ' · Reemplazada por la factura ' || coalesce(new.numero_factura, '(sin número)') || '.'
  where id = t.cuenta_por_pagar_id;
  update public.evento_requerimiento_terceros set cuenta_por_pagar_id = new.id where id = t.id;
  update public.facturas_compra set evento_id = t.evento_id where cuenta_por_pagar_id = new.id and evento_id is null;
  return null;
end $$;
revoke execute on function public.trg_cxp_toma_tercero() from public, anon, authenticated;
drop trigger if exists cxp_toma_tercero on public.cuentas_por_pagar;
create trigger cxp_toma_tercero after insert on public.cuentas_por_pagar
for each row execute function public.trg_cxp_toma_tercero();

-- Ajuste: al cancelar, la factura real del proveedor no se anula (ya llegó; finanzas decide).
create or replace function public._fn_terceros_liberar(p_evento_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare t record; v_queda boolean; v_avisar text := '';
begin
  for t in select r.*, e.nombre_evento from public.evento_requerimiento_terceros r
           join public.eventos e on e.id = r.evento_id where r.evento_id = p_evento_id loop
    v_queda := t.cuenta_por_pagar_id is not null and (
      exists (select 1 from public.cxp_pagos where cxp_id = t.cuenta_por_pagar_id)
      or exists (select 1 from public.cuentas_por_pagar where id = t.cuenta_por_pagar_id and origen <> 'tercero'));
    if v_queda then
      v_avisar := v_avisar || case when v_avisar = '' then '' else ', ' end || t.descripcion;
      continue;
    end if;
    if t.cuenta_por_pagar_id is not null then
      update public.cuentas_por_pagar
      set estado = 'anulada', notas = coalesce(notas, '') || ' · Anulada: se canceló el evento.'
      where id = t.cuenta_por_pagar_id and estado = 'pendiente';
    end if;
    if t.evento_costo_id is not null then
      delete from public.evento_costos where id = t.evento_costo_id;
    end if;
    update public.evento_requerimiento_terceros set cuenta_por_pagar_id = null, evento_costo_id = null where id = t.id;
  end loop;
  if v_avisar <> '' then
    perform public._fn_avisar_roles(array['finanzas', 'compras'],
      'Evento cancelado con servicios ya facturados o pagados',
      'Se canceló ' || (select nombre_evento from public.eventos where id = p_evento_id) || '. Ya hay factura o pago de: '
        || v_avisar || '. Revisa con el proveedor si se anula o se cobra la cancelación.',
      '/eventos/' || p_evento_id);
  end if;
end $$;
revoke execute on function public._fn_terceros_liberar(uuid) from public, anon, authenticated;
