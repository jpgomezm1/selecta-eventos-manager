-- Solicitudes a bodega (F1.3.4) y alistamiento por embalajes (F1.3.5).
-- La solicitud no copia los ítems: los lee vivos de la reserva del evento, así
-- un cambio tardío aprobado se ve en la bandeja sin sincronizar nada. El
-- alistamiento guarda solo lo que bodega realmente alistó.

create table if not exists public.bodega_solicitudes (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null unique references public.eventos(id) on delete cascade,
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'en_alistamiento', 'lista', 'despachada', 'cancelada')),
  fecha_salida date not null,
  alistado_por uuid references auth.users(id) on delete set null,
  lista_at timestamptz,
  con_faltantes boolean not null default false,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bodega_alistamiento (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references public.bodega_solicitudes(id) on delete cascade,
  menaje_id uuid not null references public.menaje_catalogo(id) on delete cascade,
  cantidad_alistada int not null check (cantidad_alistada >= 0),
  nota text,
  updated_at timestamptz not null default now(),
  unique (solicitud_id, menaje_id)
);

alter table public.bodega_solicitudes enable row level security;
alter table public.bodega_alistamiento enable row level security;
drop policy if exists leer on public.bodega_solicitudes;
create policy leer on public.bodega_solicitudes for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,logistica}'::public.user_role[]));
drop policy if exists leer on public.bodega_alistamiento;
create policy leer on public.bodega_alistamiento for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,logistica}'::public.user_role[]));
-- Las escrituras van solo por las funciones de abajo.

-- ── Crear la solicitud ──────────────────────────────────────────────────────
create or replace function public.fn_asegurar_solicitud_bodega(p_evento_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_id uuid;
begin
  select id, estado, fecha_evento, nombre_evento into e from public.eventos where id = p_evento_id;
  if not found or e.estado not in ('confirmado', 'congelado') then
    return null;
  end if;
  if not exists (
    select 1 from public.menaje_reservas r join public.menaje_reserva_items ri on ri.reserva_id = r.id
    where r.evento_id = p_evento_id and r.estado in ('borrador', 'confirmado')
  ) then
    return null;
  end if;

  select id into v_id from public.bodega_solicitudes where evento_id = p_evento_id;
  if v_id is not null then
    -- Si el evento se reprogramó, la salida se mueve con él.
    update public.bodega_solicitudes set fecha_salida = e.fecha_evento - 1, updated_at = now()
    where id = v_id and fecha_salida <> e.fecha_evento - 1 and estado in ('pendiente', 'en_alistamiento', 'lista');
    return v_id;
  end if;

  insert into public.bodega_solicitudes (evento_id, fecha_salida)
  values (p_evento_id, e.fecha_evento - 1)
  returning id into v_id;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, 'Nueva solicitud a bodega',
         format('%s · sale el %s', e.nombre_evento, to_char(e.fecha_evento - 1, 'DD/MM')),
         '/bodega/alistamiento/' || v_id
  from public.user_roles ur where ur.role = 'bodega';
  return v_id;
end;
$$;
revoke execute on function public.fn_asegurar_solicitud_bodega(uuid) from public, anon, authenticated;

create or replace function public.trg_evento_solicitud_bodega()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.estado in ('confirmado', 'congelado') then
    perform public.fn_asegurar_solicitud_bodega(new.id);
  elsif new.estado = 'cancelado' then
    update public.bodega_solicitudes set estado = 'cancelada', updated_at = now()
    where evento_id = new.id and estado <> 'despachada';
  end if;
  return new;
end;
$$;
drop trigger if exists evento_solicitud_bodega on public.eventos;
create trigger evento_solicitud_bodega
  after update of estado, fecha_evento on public.eventos
  for each row execute function public.trg_evento_solicitud_bodega();

create or replace function public.trg_reserva_item_solicitud_bodega()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.fn_asegurar_solicitud_bodega(r.evento_id)
  from public.menaje_reservas r where r.id = new.reserva_id and r.evento_id is not null;
  return new;
end;
$$;
drop trigger if exists reserva_item_solicitud_bodega on public.menaje_reserva_items;
create trigger reserva_item_solicitud_bodega
  after insert on public.menaje_reserva_items
  for each row execute function public.trg_reserva_item_solicitud_bodega();

-- ── Bandeja ────────────────────────────────────────────────────────────────
create or replace function public.fn_bandeja_bodega()
returns table (
  id uuid, evento_id uuid, nombre_evento text, fecha_evento date, fecha_salida date,
  estado text, con_faltantes boolean, items int, unidades int, embalajes int, volumen_m3 numeric, peso_kg numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.evento_id, e.nombre_evento, e.fecha_evento, s.fecha_salida, s.estado, s.con_faltantes,
         count(ri.id)::int,
         coalesce(sum(ri.cantidad), 0)::int,
         coalesce(sum(ceil(ri.cantidad::numeric / greatest(coalesce(m.unidades_por_embalaje, 1), 1))), 0)::int,
         round(coalesce(sum(ceil(ri.cantidad::numeric / greatest(coalesce(m.unidades_por_embalaje, 1), 1)) * coalesce(m.volumen_embalaje_m3, 0)), 0), 2),
         round(coalesce(sum(ceil(ri.cantidad::numeric / greatest(coalesce(m.unidades_por_embalaje, 1), 1)) * coalesce(m.peso_embalaje_kg, 0)), 0), 1)
  from public.bodega_solicitudes s
  join public.eventos e on e.id = s.evento_id
  left join public.menaje_reservas r on r.evento_id = s.evento_id and r.estado in ('borrador', 'confirmado', 'devuelto')
  left join public.menaje_reserva_items ri on ri.reserva_id = r.id
  left join public.menaje_catalogo m on m.id = ri.menaje_id
  where public.has_any_role('{admin,bodega,comercial,logistica}'::public.user_role[])
  group by s.id, e.id
  order by (s.estado in ('despachada', 'cancelada')), s.fecha_salida, e.nombre_evento;
$$;
revoke execute on function public.fn_bandeja_bodega() from public, anon;
grant execute on function public.fn_bandeja_bodega() to authenticated;

-- Detalle para alistar: cada ítem con su embalaje, ubicación y lo alistado.
create or replace function public.fn_alistamiento_detalle(p_solicitud_id uuid)
returns table (
  menaje_id uuid, nombre text, tipo_bodega text, ubicacion text, unidad text,
  cantidad_pedida int, embalaje text, unidades_por_embalaje int, embalajes int,
  cantidad_alistada int, nota text, stock_total int
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.id, m.nombre, m.tipo_bodega, m.ubicacion_bodega, m.unidad,
         sum(ri.cantidad)::int,
         m.embalaje_nombre, m.unidades_por_embalaje,
         ceil(sum(ri.cantidad)::numeric / greatest(coalesce(m.unidades_por_embalaje, 1), 1))::int,
         a.cantidad_alistada, a.nota, m.stock_total
  from public.bodega_solicitudes s
  join public.menaje_reservas r on r.evento_id = s.evento_id and r.estado in ('borrador', 'confirmado', 'devuelto')
  join public.menaje_reserva_items ri on ri.reserva_id = r.id
  join public.menaje_catalogo m on m.id = ri.menaje_id
  left join public.bodega_alistamiento a on a.solicitud_id = s.id and a.menaje_id = m.id
  where s.id = p_solicitud_id
    and public.has_any_role('{admin,bodega,comercial,logistica}'::public.user_role[])
  group by m.id, a.cantidad_alistada, a.nota
  order by m.ubicacion_bodega nulls last, m.nombre;
$$;
revoke execute on function public.fn_alistamiento_detalle(uuid) from public, anon;
grant execute on function public.fn_alistamiento_detalle(uuid) to authenticated;

-- ── Alistar ────────────────────────────────────────────────────────────────
create or replace function public.fn_guardar_alistamiento(p_solicitud_id uuid, p_menaje_id uuid, p_cantidad int, p_nota text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_estado text;
begin
  if not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'Solo bodega alista.' using errcode = '42501';
  end if;
  select estado into v_estado from public.bodega_solicitudes where id = p_solicitud_id for update;
  if v_estado is null then raise exception 'La solicitud no existe.' using errcode = '22023'; end if;
  if v_estado in ('despachada', 'cancelada') then
    raise exception 'La solicitud ya está %.', v_estado using errcode = '22023';
  end if;
  if p_cantidad is null or p_cantidad < 0 then
    raise exception 'La cantidad alistada no puede ser negativa.' using errcode = '22023';
  end if;
  insert into public.bodega_alistamiento (solicitud_id, menaje_id, cantidad_alistada, nota)
  values (p_solicitud_id, p_menaje_id, p_cantidad, nullif(trim(p_nota), ''))
  on conflict (solicitud_id, menaje_id) do update
    set cantidad_alistada = excluded.cantidad_alistada, nota = excluded.nota, updated_at = now();
  update public.bodega_solicitudes
  set estado = case when estado in ('pendiente', 'lista') then 'en_alistamiento' else estado end,
      alistado_por = coalesce(alistado_por, auth.uid()), updated_at = now()
  where id = p_solicitud_id;
end;
$$;
revoke execute on function public.fn_guardar_alistamiento(uuid, uuid, int, text) from public, anon;
grant execute on function public.fn_guardar_alistamiento(uuid, uuid, int, text) to authenticated;

-- Marcar lista: exige que cada ítem tenga su cantidad alistada. Lo que no
-- alcanza queda como faltante y se avisa al comercial y a administración.
create or replace function public.fn_marcar_solicitud_lista(p_solicitud_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s record;
  v_sin int;
  v_faltantes text;
  v_comercial uuid;
begin
  if not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'Solo bodega marca una solicitud como lista.' using errcode = '42501';
  end if;
  select bs.*, e.nombre_evento, e.fecha_evento, e.cotizacion_version_id into s
  from public.bodega_solicitudes bs join public.eventos e on e.id = bs.evento_id
  where bs.id = p_solicitud_id for update of bs;
  if not found then raise exception 'La solicitud no existe.' using errcode = '22023'; end if;
  if s.estado in ('despachada', 'cancelada') then
    raise exception 'La solicitud ya está %.', s.estado using errcode = '22023';
  end if;

  select count(*) into v_sin from public.fn_alistamiento_detalle(p_solicitud_id) d where d.cantidad_alistada is null;
  if v_sin > 0 then
    raise exception 'Faltan % ítems por contar antes de marcarla lista.', v_sin using errcode = '22023';
  end if;

  select string_agg(format('%s: %s de %s', d.nombre, d.cantidad_alistada, d.cantidad_pedida), ', ' order by d.nombre)
    into v_faltantes
  from public.fn_alistamiento_detalle(p_solicitud_id) d
  where d.cantidad_alistada < d.cantidad_pedida;

  update public.bodega_solicitudes
  set estado = 'lista', lista_at = now(), con_faltantes = v_faltantes is not null, updated_at = now()
  where id = p_solicitud_id;

  if v_faltantes is not null then
    select c.comercial_id into v_comercial
    from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id
    where v.id = s.cotizacion_version_id;
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u.user_id, 'Bodega no completa un pedido',
           format('%s (%s): %s', s.nombre_evento, to_char(s.fecha_evento, 'DD/MM'), v_faltantes),
           '/eventos/' || s.evento_id
    from (
      select v_comercial as user_id where v_comercial is not null
      union select user_id from public.user_roles where role = 'admin'
    ) u;
  end if;

  return jsonb_build_object('faltantes', v_faltantes);
end;
$$;
revoke execute on function public.fn_marcar_solicitud_lista(uuid) from public, anon;
grant execute on function public.fn_marcar_solicitud_lista(uuid) to authenticated;

-- El despacho actual (desde la reserva) cierra la solicitud.
create or replace function public.trg_mov_salida_cierra_solicitud()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.tipo = 'salida' and new.evento_id is not null then
    update public.bodega_solicitudes set estado = 'despachada', updated_at = now()
    where evento_id = new.evento_id and estado <> 'cancelada';
  end if;
  return new;
end;
$$;
drop trigger if exists mov_salida_cierra_solicitud on public.menaje_movimientos;
create trigger mov_salida_cierra_solicitud
  after insert on public.menaje_movimientos
  for each row execute function public.trg_mov_salida_cierra_solicitud();

-- Eventos ya confirmados o congelados con reserva: generar su solicitud.
select public.fn_asegurar_solicitud_bodega(e.id) from public.eventos e where e.estado in ('confirmado', 'congelado');
