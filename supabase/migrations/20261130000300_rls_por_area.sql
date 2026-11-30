-- Permisos por área (backlog F0.3.1, F0.3.2, F0.3.3, F0.3.4, F0.1.7).
--
-- Roles (2b §19): admin, comercial, finanzas, compras, produccion, bodega,
-- logistica, personal, conductor. Los roles viejos se mapean:
--   operaciones → bodega + logistica + personal
--   cocina      → produccion + compras
-- `has_role('operaciones')` y `has_role('cocina')` siguen respondiendo para
-- quien tenga sus roles derivados, así las funciones con chequeos internos
-- siguen funcionando mientras se migran.

-- ── 1. Helpers ─────────────────────────────────────────────────────────────
create or replace function public.has_role(_role public.user_role)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid()
      and (
        role = _role
        or (_role = 'operaciones' and role in ('bodega', 'logistica', 'personal'))
        or (_role = 'cocina' and role in ('produccion', 'compras'))
      )
  );
$$;

create or replace function public.has_any_role(_roles public.user_role[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = any(_roles)
  );
$$;
revoke execute on function public.has_any_role(public.user_role[]) from public, anon;
grant execute on function public.has_any_role(public.user_role[]) to authenticated;

-- ── 2. Usuarios existentes: roles viejos → roles por área ──────────────────
insert into public.user_roles (user_id, role)
select ur.user_id, nuevo.role
from public.user_roles ur
cross join lateral (
  select unnest(case ur.role
    when 'operaciones' then array['bodega', 'logistica', 'personal']::public.user_role[]
    when 'cocina'      then array['produccion', 'compras']::public.user_role[]
  end) as role
) nuevo
where ur.role in ('operaciones', 'cocina')
on conflict do nothing;

-- ── 3. Permiso "aprobador" (F0.3.3) ────────────────────────────────────────
create table if not exists public.user_permisos (
  user_id uuid not null references auth.users(id) on delete cascade,
  permiso text not null check (permiso in ('aprobador')),
  created_at timestamptz not null default now(),
  primary key (user_id, permiso)
);
alter table public.user_permisos enable row level security;

drop policy if exists "user_permisos: leer los propios o admin" on public.user_permisos;
create policy "user_permisos: leer los propios o admin" on public.user_permisos
  for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));
drop policy if exists "user_permisos: admin gestiona" on public.user_permisos;
create policy "user_permisos: admin gestiona" on public.user_permisos
  for all to authenticated using (public.has_role('admin')) with check (public.has_role('admin'));

create or replace function public.has_permiso(_permiso text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.user_permisos where user_id = auth.uid() and permiso = _permiso);
$$;
revoke execute on function public.has_permiso(text) from public, anon;
grant execute on function public.has_permiso(text) to authenticated;

-- ── 4. Encargado del evento (F0.3.4) ───────────────────────────────────────
alter table public.eventos
  add column if not exists encargado_id uuid references auth.users(id) on delete set null;

create or replace function public.es_encargado_evento(_evento_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.eventos where id = _evento_id and encargado_id = auth.uid());
$$;
revoke execute on function public.es_encargado_evento(uuid) from public, anon;
grant execute on function public.es_encargado_evento(uuid) to authenticated;

-- ── 5. Matriz de permisos por tabla (F0.3.2) ───────────────────────────────
-- leer / escribir / borrar: roles; 'todos' = cualquier usuario con sesión.
-- borrar vacío = mismo que escribir. extra_escribir: condición adicional (OR).
create temp table matriz (
  tabla text primary key,
  leer text[] not null,
  escribir text[] not null,
  borrar text[],
  extra_escribir text
) on commit drop;

insert into matriz values
  -- Comercial
  ('clientes',                    '{admin,comercial,finanzas}', '{admin,comercial,finanzas}', null, null),
  ('cliente_contactos',           '{admin,comercial,finanzas}', '{admin,comercial,finanzas}', null, null),
  ('cotizacion_share_tokens',     '{admin,comercial}', '{admin,comercial}', null, null),
  ('cotizaciones',                '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_versiones',        '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_platos',           '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_personal_items',   '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_transporte_items', '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_menaje_items',     '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_lugares',          '{admin,comercial,finanzas,bodega,logistica,personal,produccion,compras}', '{admin,comercial}', null, null),
  ('cotizacion_audit_log',        '{admin,comercial,finanzas}', '{}', null, null),
  ('cotizacion_personal_asignaciones', '{admin,comercial,personal}', '{admin,comercial,personal}', null, null),
  -- Evento
  ('eventos',                     '{todos}', '{admin,comercial,bodega,logistica,personal}', '{admin}', null),
  ('evento_cargos_adicionales',   '{todos}', '{admin,comercial}', null, 'public.es_encargado_evento(evento_id)'),
  ('evento_costos',               '{admin,comercial,finanzas,bodega,logistica,personal}', '{admin,finanzas,bodega,logistica,personal}', null, null),
  ('evento_orden_compra',         '{todos}', '{admin,compras,produccion}', null, null),
  ('evento_orden_compra_items',   '{todos}', '{admin,compras,produccion}', null, null),
  ('evento_personal',             '{todos}', '{admin,personal}', null, null),
  ('evento_requerimiento_menaje', '{todos}', '{admin,bodega,logistica}', null, null),
  ('evento_requerimiento_personal','{todos}', '{admin,personal}', null, null),
  ('evento_requerimiento_platos', '{todos}', '{admin,comercial,produccion}', null, null),
  ('evento_requerimiento_transporte','{todos}', '{admin,logistica}', null, null),
  -- Finanzas
  ('empresas_emisoras',           '{admin,comercial,finanzas}', '{admin,finanzas}', null, null),
  ('facturas_venta',              '{admin,comercial,finanzas}', '{admin,finanzas}', null, null),
  ('factura_abonos',              '{admin,comercial,finanzas}', '{admin,comercial,finanzas}', null, null),
  ('soportes_pago',               '{admin,comercial,finanzas}', '{admin,finanzas}', null, null),
  ('registro_pagos',              '{admin,personal,finanzas}', '{admin,personal,finanzas}', null, null),
  ('registro_pago_eventos',       '{admin,personal,finanzas}', '{admin,personal,finanzas}', null, null),
  -- Compras y producción
  ('ingredientes_catalogo',       '{todos}', '{admin,compras,produccion}', null, null),
  ('ingrediente_proveedores',     '{todos}', '{admin,compras,produccion}', null, null),
  ('plato_ingredientes',          '{todos}', '{admin,compras,produccion}', null, null),
  ('inventario_movimientos',      '{admin,compras,produccion}', '{admin,compras,produccion}', null, null),
  ('inventario_mov_items',        '{admin,compras,produccion}', '{admin,compras,produccion}', null, null),
  -- Bodega
  ('menaje_catalogo',             '{todos}', '{admin,bodega}', null, null),
  ('menaje_reservas',             '{todos}', '{admin,bodega,logistica}', null, null),
  ('menaje_reserva_items',        '{todos}', '{admin,bodega,logistica}', null, null),
  ('menaje_movimientos',          '{admin,bodega,logistica}', '{admin,bodega,logistica}', null, null),
  ('menaje_mov_items',            '{admin,bodega,logistica}', '{admin,bodega,logistica}', null, null),
  -- Personal y logística
  ('personal',                    '{admin,personal,finanzas,comercial,logistica}', '{admin,personal}', null, null),
  ('transporte_ordenes',          '{admin,logistica,bodega,personal,conductor}', '{admin,logistica}', null, null),
  -- Catálogos maestros
  ('lugares_catalogo',            '{todos}', '{admin}', null, null),
  ('personal_costos_catalogo',    '{todos}', '{admin}', null, null),
  ('platos_catalogo',             '{todos}', '{admin}', null, null),
  ('transporte_tarifas',          '{todos}', '{admin}', null, null);

do $$
declare
  m record;
  p record;
  cond_leer text;
  cond_escribir text;
  cond_borrar text;
  cond text;
  roles_sql text;
begin
  for m in select * from matriz loop
    -- borrar las políticas actuales de la tabla
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = m.tabla loop
      execute format('drop policy %I on public.%I', p.policyname, m.tabla);
    end loop;
    execute format('alter table public.%I enable row level security', m.tabla);

    cond_leer := case when 'todos' = any(m.leer) then 'auth.uid() is not null'
                      else format('public.has_any_role(%L::public.user_role[])', m.leer) end;
    cond_escribir := case when cardinality(m.escribir) = 0 then 'false'
                          else format('public.has_any_role(%L::public.user_role[])', m.escribir) end;
    if m.extra_escribir is not null then
      cond_escribir := format('(%s or %s)', cond_escribir, m.extra_escribir);
    end if;
    cond_borrar := case when m.borrar is null then cond_escribir
                        else format('public.has_any_role(%L::public.user_role[])', m.borrar) end;

    execute format('create policy %I on public.%I for select to authenticated using (%s)',
                   'leer', m.tabla, cond_leer);
    if cond_escribir <> 'false' then
      execute format('create policy %I on public.%I for insert to authenticated with check (%s)',
                     'crear', m.tabla, cond_escribir);
      execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)',
                     'editar', m.tabla, cond_escribir, cond_escribir);
      execute format('create policy %I on public.%I for delete to authenticated using (%s)',
                     'borrar', m.tabla, cond_borrar);
    end if;
  end loop;
end $$;

-- ── 6. Storage por rol (F0.1.7) ────────────────────────────────────────────
drop policy if exists "soportes-pago: lectura autenticada" on storage.objects;
drop policy if exists "soportes-pago: escritura autenticada" on storage.objects;
create policy "soportes-pago: leer finanzas y comercial" on storage.objects
  for select to authenticated
  using (bucket_id = 'soportes-pago' and public.has_any_role('{admin,finanzas,comercial}'::public.user_role[]));
create policy "soportes-pago: subir finanzas y comercial" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'soportes-pago' and public.has_any_role('{admin,finanzas,comercial}'::public.user_role[]));

drop policy if exists "Auth read facturas" on storage.objects;
drop policy if exists "Auth upload facturas" on storage.objects;
drop policy if exists "Auth delete facturas" on storage.objects;
create policy "facturas: leer compras y producción" on storage.objects
  for select to authenticated
  using (bucket_id = 'facturas' and public.has_any_role('{admin,compras,produccion,finanzas}'::public.user_role[]));
create policy "facturas: subir compras y producción" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'facturas' and public.has_any_role('{admin,compras,produccion}'::public.user_role[]));
create policy "facturas: borrar compras y producción" on storage.objects
  for delete to authenticated
  using (bucket_id = 'facturas' and public.has_any_role('{admin,compras,produccion}'::public.user_role[]));

-- ── 7. Aprobar crea el evento completo aunque quien aprueba sea comercial ──
-- ensure_event_from_version escribe requerimientos de bodega, personal y
-- transporte. Corre como dueña (SECURITY DEFINER) con su propio chequeo de rol.
do $mig$
declare
  v_def text;
  v_ancla text := E'begin\n  select e.id into v_evento_id';
  v_check text := E'begin\n  -- F0.3.2 · corre como dueña: valida el rol aquí\n'
    || E'  if not public.has_any_role(''{admin,comercial}''::public.user_role[]) then\n'
    || E'    raise exception ''Solo comercial o administración aprueban cotizaciones.'' using errcode = ''42501'';\n'
    || E'  end if;\n\n  select e.id into v_evento_id';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'ensure_event_from_version';
  if position('F0.3.2' in v_def) = 0 then
    if position(v_ancla in v_def) = 0 then
      raise exception 'No se encontró el punto de inserción en ensure_event_from_version';
    end if;
    execute replace(v_def, v_ancla, v_check);
  end if;
end
$mig$;

alter function public.ensure_event_from_version(uuid, uuid, text, date, text, text)
  security definer set search_path = public, pg_temp;
revoke execute on function public.ensure_event_from_version(uuid, uuid, text, date, text, text) from public, anon;
grant execute on function public.ensure_event_from_version(uuid, uuid, text, date, text, text) to authenticated;
