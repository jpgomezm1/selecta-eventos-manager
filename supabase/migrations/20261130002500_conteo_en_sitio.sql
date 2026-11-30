-- Conteo en sitio (F1.3.7) y aviso inmediato de faltantes (F1.3.9, parte sitio).
-- El conteo llega desde el celular, a veces horas después y reintentado: cada
-- envío trae un client_id generado en el teléfono y la función es idempotente.
-- Tabla preparada para el conteo en bodega (tipo 'bodega', F1.3.8).

create table if not exists public.bodega_conteos (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique,
  remision_id uuid not null references public.bodega_remisiones(id) on delete cascade,
  tipo text not null check (tipo in ('sitio', 'bodega')),
  contado_por uuid references auth.users(id) on delete set null default auth.uid(),
  contado_nombre text not null,
  cliente_nombre text,
  firma_cliente text check (firma_cliente is null or (firma_cliente like 'data:image/png;base64,%' and length(firma_cliente) < 300000)),
  cliente_acepta boolean not null default false,
  observaciones text,
  contado_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (remision_id, tipo)
);

create table if not exists public.bodega_conteo_items (
  id uuid primary key default gen_random_uuid(),
  conteo_id uuid not null references public.bodega_conteos(id) on delete cascade,
  menaje_id uuid not null references public.menaje_catalogo(id),
  despachado int not null,
  buenos int not null check (buenos >= 0),
  rotos int not null default 0 check (rotos >= 0),
  perdidos int not null default 0 check (perdidos >= 0),
  foto_path text,
  nota text,
  check (buenos + rotos + perdidos = despachado)
);

alter table public.bodega_conteos enable row level security;
alter table public.bodega_conteo_items enable row level security;
drop policy if exists leer on public.bodega_conteos;
create policy leer on public.bodega_conteos for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[]) or contado_por = auth.uid());
drop policy if exists leer on public.bodega_conteo_items;
create policy leer on public.bodega_conteo_items for select to authenticated
  using (exists (select 1 from public.bodega_conteos c where c.id = conteo_id
                 and (public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[]) or c.contado_por = auth.uid())));

-- Quién puede contar una remisión: logística, conductores, bodega, admin, o el
-- encargado del evento (F0.3.4) sea cual sea su rol.
create or replace function public.fn_puede_contar(p_remision_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_any_role('{admin,bodega,logistica,conductor}'::public.user_role[])
      or exists (select 1 from public.bodega_remisiones r join public.eventos e on e.id = r.evento_id
                 where r.id = p_remision_id and e.encargado_id = auth.uid());
$$;
revoke execute on function public.fn_puede_contar(uuid) from public, anon;
grant execute on function public.fn_puede_contar(uuid) to authenticated;

-- Remisiones que esperan conteo en sitio.
create or replace function public.fn_conteos_pendientes()
returns table (remision_id uuid, numero text, evento_id uuid, nombre_evento text, fecha_evento date,
               ubicacion text, items int, unidades int, contado boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id, r.numero, e.id, e.nombre_evento, e.fecha_evento, e.ubicacion,
         count(ri.id) filter (where ri.cantidad > 0)::int, coalesce(sum(ri.cantidad), 0)::int,
         exists (select 1 from public.bodega_conteos c where c.remision_id = r.id and c.tipo = 'sitio')
  from public.bodega_remisiones r
  join public.eventos e on e.id = r.evento_id
  left join public.bodega_remision_items ri on ri.remision_id = r.id
  where public.fn_puede_contar(r.id)
    and e.fecha_evento >= current_date - 15
  group by r.id, e.id
  order by 9, e.fecha_evento, e.nombre_evento;
$$;
revoke execute on function public.fn_conteos_pendientes() from public, anon;
grant execute on function public.fn_conteos_pendientes() to authenticated;

create or replace function public.fn_conteo_detalle(p_remision_id uuid)
returns table (menaje_id uuid, nombre text, unidad text, despachado int, embalaje text, unidades_por_embalaje int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.id, m.nombre, m.unidad, ri.cantidad, m.embalaje_nombre, m.unidades_por_embalaje
  from public.bodega_remision_items ri
  join public.menaje_catalogo m on m.id = ri.menaje_id
  where ri.remision_id = p_remision_id and ri.cantidad > 0 and public.fn_puede_contar(p_remision_id)
  order by m.nombre;
$$;
revoke execute on function public.fn_conteo_detalle(uuid) from public, anon;
grant execute on function public.fn_conteo_detalle(uuid) to authenticated;

-- Registrar el conteo. p_items: [{ menaje_id, buenos, rotos, foto_path?, nota? }]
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
  v_comercial uuid;
begin
  -- Reintento del mismo envío: no hace nada, devuelve lo ya guardado.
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

  select br.id, br.evento_id, e.nombre_evento, e.fecha_evento, e.cotizacion_version_id into rem
  from public.bodega_remisiones br join public.eventos e on e.id = br.evento_id where br.id = p_remision_id;
  if not found then raise exception 'La remisión no existe.' using errcode = '22023'; end if;

  insert into public.bodega_conteos (client_id, remision_id, tipo, contado_nombre, cliente_nombre, firma_cliente,
                                     cliente_acepta, observaciones, contado_at)
  values (p_client_id, p_remision_id, p_tipo, trim(p_contado_nombre), nullif(trim(p_cliente_nombre), ''),
          nullif(p_firma_cliente, ''), coalesce(p_cliente_acepta, false), nullif(trim(p_observaciones), ''),
          least(coalesce(p_contado_at, now()), now()))
  returning id into v_id;

  -- Cada ítem de la remisión; lo que no viene se cuenta como 0 buenos (todo perdido).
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

  -- F1.3.9 · aviso inmediato de roto o perdido.
  select string_agg(format('%s: %s', m.nombre,
           concat_ws(' y ', case when ci.rotos > 0 then ci.rotos || ' rotos' end, case when ci.perdidos > 0 then ci.perdidos || ' perdidos' end)),
           ', ' order by m.nombre)
    into v_faltas
  from public.bodega_conteo_items ci join public.menaje_catalogo m on m.id = ci.menaje_id
  where ci.conteo_id = v_id and (ci.rotos > 0 or ci.perdidos > 0);

  if v_faltas is not null then
    select c.comercial_id into v_comercial
    from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id
    where v.id = rem.cotizacion_version_id;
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

  return jsonb_build_object('id', v_id, 'repetido', false, 'faltantes', v_faltas);
end;
$$;
revoke execute on function public.fn_registrar_conteo(uuid, uuid, text, jsonb, text, text, text, boolean, timestamptz, text) from public, anon;
grant execute on function public.fn_registrar_conteo(uuid, uuid, text, jsonb, text, text, text, boolean, timestamptz, text) to authenticated;

-- Fotos del conteo: quien puede contar esa remisión sube a conteos/<remision>/…
drop policy if exists "remisiones subir" on storage.objects;
create policy "remisiones subir" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'remisiones' and (
      public.has_any_role('{admin,bodega}'::public.user_role[])
      or (name like 'conteos/%' and public.fn_puede_contar(nullif(split_part(name, '/', 2), '')::uuid))
    )
  );
drop policy if exists "remisiones leer" on storage.objects;
create policy "remisiones leer" on storage.objects for select to authenticated
  using (
    bucket_id = 'remisiones' and (
      public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[])
      or (name like 'conteos/%' and public.fn_puede_contar(nullif(split_part(name, '/', 2), '')::uuid))
    )
  );
