-- Compras de emergencia (F1.4.5) e incidentes (F1.4.6), desde el celular del
-- encargado. La compra siempre es costo del evento (la plata salió); si fue a
-- pedido del cliente, además se le cobra como consumo. Quien pagó de su
-- bolsillo queda con reembolso pendiente para finanzas.

create or replace function public.fn_puede_registrar_en_evento(p_evento_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_any_role('{admin,comercial,logistica}'::public.user_role[]) or public.es_encargado_evento(p_evento_id);
$$;
revoke execute on function public.fn_puede_registrar_en_evento(uuid) from public, anon;
grant execute on function public.fn_puede_registrar_en_evento(uuid) to authenticated;

-- Fotos (factura, incidente): bucket privado, ruta evento/<evento_id>/…
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('eventos', 'eventos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
drop policy if exists "eventos subir" on storage.objects;
create policy "eventos subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'eventos' and name like 'evento/%'
              and public.fn_puede_registrar_en_evento(nullif(split_part(name, '/', 2), '')::uuid));
drop policy if exists "eventos leer" on storage.objects;
create policy "eventos leer" on storage.objects for select to authenticated
  using (bucket_id = 'eventos' and (
    public.has_any_role('{admin,comercial,finanzas,logistica}'::public.user_role[])
    or (name like 'evento/%' and public.es_encargado_evento(nullif(split_part(name, '/', 2), '')::uuid))));

-- ── Compras de emergencia ──────────────────────────────────────────────────
create table if not exists public.evento_compras_emergencia (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  descripcion text not null,
  proveedor text,
  monto numeric not null check (monto > 0),
  causa text not null check (causa in ('error_despacho', 'calculo_corto', 'pedido_cliente')),
  pagado_por text not null,              -- nombre de quien pagó
  pago_empresa boolean not null default false,  -- pagó Selecta (sin reembolso)
  reembolso_estado text not null default 'pendiente' check (reembolso_estado in ('pendiente', 'pagado', 'no_aplica')),
  foto_path text,
  costo_id uuid,
  cargo_id uuid,
  registrado_por uuid references auth.users(id) on delete set null default auth.uid(),
  reembolsado_por uuid references auth.users(id) on delete set null,
  reembolsado_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.evento_compras_emergencia enable row level security;
drop policy if exists leer on public.evento_compras_emergencia;
create policy leer on public.evento_compras_emergencia for select to authenticated
  using (public.has_any_role('{admin,comercial,finanzas,logistica}'::public.user_role[]) or public.es_encargado_evento(evento_id));

create or replace function public.fn_registrar_compra_emergencia(
  p_evento_id uuid, p_descripcion text, p_monto numeric, p_causa text, p_pagado_por text,
  p_pago_empresa boolean default false, p_proveedor text default null, p_foto_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_id uuid;
  v_costo uuid;
  v_cargo uuid;
  v_causa text;
  v_comercial uuid;
begin
  if not public.fn_puede_registrar_en_evento(p_evento_id) then
    raise exception 'Solo el encargado, comercial, logística o administración registran compras del evento.' using errcode = '42501';
  end if;
  if coalesce(trim(p_descripcion), '') = '' or coalesce(trim(p_pagado_por), '') = '' then
    raise exception 'Escribe qué se compró y quién pagó.' using errcode = '22023';
  end if;
  if p_monto is null or p_monto <= 0 then raise exception 'El monto tiene que ser mayor que cero.' using errcode = '22023'; end if;
  if p_causa not in ('error_despacho', 'calculo_corto', 'pedido_cliente') then
    raise exception 'Causa inválida.' using errcode = '22023';
  end if;
  select id, nombre_evento, fecha_evento, cotizacion_version_id into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  v_causa := case p_causa when 'error_despacho' then 'error de despacho' when 'calculo_corto' then 'cálculo corto' else 'pedido del cliente' end;

  insert into public.evento_costos (evento_id, categoria, descripcion, proveedor, monto, estado_pago)
  values (p_evento_id, 'Compra de emergencia', format('%s (%s)', trim(p_descripcion), v_causa), nullif(trim(p_proveedor), ''), p_monto,
          case when coalesce(p_pago_empresa, false) then 'pagado' else 'pendiente' end)
  returning id into v_costo;

  if p_causa = 'pedido_cliente' then
    if exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada) then
      raise exception 'El evento ya está facturado: la compra no se puede cobrar al cliente.' using errcode = '22023';
    end if;
    insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, motivo, notas)
    values (p_evento_id, 'libre', 'Compra a pedido del cliente: ' || trim(p_descripcion), 1, p_monto,
            'Compra de emergencia a pedido del cliente', nullif(trim(p_proveedor), ''))
    returning id into v_cargo;
  end if;

  insert into public.evento_compras_emergencia (evento_id, descripcion, proveedor, monto, causa, pagado_por, pago_empresa,
                                                reembolso_estado, foto_path, costo_id, cargo_id)
  values (p_evento_id, trim(p_descripcion), nullif(trim(p_proveedor), ''), p_monto, p_causa, trim(p_pagado_por),
          coalesce(p_pago_empresa, false), case when coalesce(p_pago_empresa, false) then 'no_aplica' else 'pendiente' end,
          nullif(p_foto_path, ''), v_costo, v_cargo)
  returning id into v_id;

  select c.comercial_id into v_comercial
  from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id where v.id = e.cotizacion_version_id;
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct u.user_id,
         case when coalesce(p_pago_empresa, false) then 'Compra de emergencia en un evento' else 'Compra de emergencia: reembolso pendiente' end,
         format('%s (%s): %s por %s · %s · pagó %s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'), trim(p_descripcion),
                to_char(p_monto, 'FM$999G999G999'), v_causa, trim(p_pagado_por)),
         '/eventos/' || p_evento_id
  from (
    select v_comercial as user_id where v_comercial is not null
    union select user_id from public.user_roles where role in ('finanzas', 'admin')
  ) u
  where u.user_id is distinct from auth.uid();
  return v_id;
end;
$$;
revoke execute on function public.fn_registrar_compra_emergencia(uuid, text, numeric, text, text, boolean, text, text) from public, anon;
grant execute on function public.fn_registrar_compra_emergencia(uuid, text, numeric, text, text, boolean, text, text) to authenticated;

create or replace function public.fn_marcar_reembolso(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_costo uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas marca reembolsos.' using errcode = '42501';
  end if;
  update public.evento_compras_emergencia
  set reembolso_estado = 'pagado', reembolsado_por = auth.uid(), reembolsado_at = now()
  where id = p_id and reembolso_estado = 'pendiente'
  returning costo_id into v_costo;
  if not found then raise exception 'Ese reembolso no está pendiente.' using errcode = '22023'; end if;
  update public.evento_costos set estado_pago = 'pagado', updated_at = now() where id = v_costo;
end;
$$;
revoke execute on function public.fn_marcar_reembolso(uuid) from public, anon;
grant execute on function public.fn_marcar_reembolso(uuid) to authenticated;

-- ── Incidentes ─────────────────────────────────────────────────────────────
create table if not exists public.evento_incidentes (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  descripcion text not null,
  causa text not null check (causa in ('cliente', 'personal', 'proveedor', 'transporte', 'bodega', 'cocina', 'clima', 'otro')),
  responsable text,
  gravedad text not null default 'media' check (gravedad in ('baja', 'media', 'alta')),
  foto_path text,
  registrado_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.evento_incidentes enable row level security;
drop policy if exists leer on public.evento_incidentes;
create policy leer on public.evento_incidentes for select to authenticated
  using (public.has_any_role('{admin,comercial,finanzas,logistica}'::public.user_role[]) or public.es_encargado_evento(evento_id));

create or replace function public.fn_registrar_incidente(
  p_evento_id uuid, p_descripcion text, p_causa text, p_responsable text default null,
  p_gravedad text default 'media', p_foto_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_id uuid;
  v_comercial uuid;
begin
  if not public.fn_puede_registrar_en_evento(p_evento_id) then
    raise exception 'Solo el encargado, comercial, logística o administración registran incidentes.' using errcode = '42501';
  end if;
  if coalesce(trim(p_descripcion), '') = '' then raise exception 'Describe qué pasó.' using errcode = '22023'; end if;
  select id, nombre_evento, fecha_evento, cotizacion_version_id into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;

  insert into public.evento_incidentes (evento_id, descripcion, causa, responsable, gravedad, foto_path)
  values (p_evento_id, trim(p_descripcion), p_causa, nullif(trim(p_responsable), ''), coalesce(p_gravedad, 'media'), nullif(p_foto_path, ''))
  returning id into v_id;

  if coalesce(p_gravedad, 'media') = 'alta' then
    select c.comercial_id into v_comercial
    from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id where v.id = e.cotizacion_version_id;
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u.user_id, 'Incidente grave en un evento',
           format('%s (%s): %s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'), trim(p_descripcion)), '/eventos/' || p_evento_id
    from (
      select v_comercial as user_id where v_comercial is not null
      union select user_id from public.user_roles where role = 'admin'
    ) u
    where u.user_id is distinct from auth.uid();
  end if;
  return v_id;
end;
$$;
revoke execute on function public.fn_registrar_incidente(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.fn_registrar_incidente(uuid, text, text, text, text, text) to authenticated;
