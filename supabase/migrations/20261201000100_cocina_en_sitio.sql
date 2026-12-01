-- F2.3.7 · Plato que "se termina en el lugar": su equipo de cocina (del catálogo de bodega)
-- se agrega al menaje del evento —y por ahí a la reserva y a la solicitud de bodega— y se
-- sugiere personal de cocina en sitio.
-- Equipo fijo por evento (por_porciones = 0; p. ej. la estufa) se comparte entre platos (se
-- toma el mayor); el que va por porciones (p. ej. 1 chafing cada 50) se suma.

alter table public.platos_catalogo add column if not exists termina_en_sitio boolean not null default false;

create table if not exists public.plato_equipo_sitio (
  id uuid primary key default gen_random_uuid(),
  plato_id uuid not null references public.platos_catalogo(id) on delete cascade,
  menaje_id uuid not null,        -- sin FK: evitaría un puente platos ↔ menaje ambiguo para PostgREST
  cantidad int not null check (cantidad > 0),
  por_porciones int not null default 0 check (por_porciones >= 0),
  unique (plato_id, menaje_id)
);
alter table public.plato_equipo_sitio enable row level security;
create policy leer on public.plato_equipo_sitio for select using (auth.uid() is not null);
create policy escribir on public.plato_equipo_sitio for all
  using (public.has_any_role('{admin,produccion,bodega}'::public.user_role[]))
  with check (public.has_any_role('{admin,produccion,bodega}'::public.user_role[]));

alter table public.evento_requerimiento_menaje add column if not exists origen text not null default 'cotizacion'
  check (origen in ('cotizacion', 'cocina_sitio'));

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'cocina_sitio_porciones_por_persona', '150'::jsonb, 'global', 'Eventos',
       'Porciones que termina una persona de cocina en el lugar (para sugerir el personal)', 'porciones', '150'::jsonb
where not exists (select 1 from public.parametros where clave = 'cocina_sitio_porciones_por_persona' and alcance = 'global');

create or replace function public.fn_equipo_sitio_evento(p_evento_id uuid)
returns table (menaje_id uuid, nombre text, cantidad int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with platos as (
    select rp.plato_id, sum(rp.cantidad) as porciones
    from public.evento_requerimiento_platos rp join public.platos_catalogo pc on pc.id = rp.plato_id
    where rp.evento_id = p_evento_id and pc.termina_en_sitio group by rp.plato_id
  ), necesidad as (
    select e.menaje_id,
           max(case when e.por_porciones = 0 then e.cantidad else 0 end) as fijo,
           sum(case when e.por_porciones > 0 then e.cantidad * ceil(p.porciones::numeric / e.por_porciones) else 0 end) as escalado
    from platos p join public.plato_equipo_sitio e on e.plato_id = p.plato_id
    group by e.menaje_id
  )
  select n.menaje_id, m.nombre, greatest(n.fijo, 0)::int + n.escalado::int
  from necesidad n join public.menaje_catalogo m on m.id = n.menaje_id
  where greatest(n.fijo, 0) + n.escalado > 0;
$$;
revoke execute on function public.fn_equipo_sitio_evento(uuid) from public, anon;
grant execute on function public.fn_equipo_sitio_evento(uuid) to authenticated;

create or replace function public.fn_sincronizar_equipo_sitio(p_evento_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare ev record; v_reserva uuid; r record; v_hay int;
begin
  select * into ev from public.eventos where id = p_evento_id;
  if not found or ev.estado in ('cancelado', 'cerrado_operativo', 'facturado', 'pagado') then return; end if;

  delete from public.evento_requerimiento_menaje where evento_id = p_evento_id and origen = 'cocina_sitio';
  insert into public.evento_requerimiento_menaje (evento_id, menaje_id, nombre, precio_alquiler, cantidad, subtotal, origen)
  select p_evento_id, menaje_id, nombre || ' · cocina en sitio', 0, cantidad, 0, 'cocina_sitio'
  from public.fn_equipo_sitio_evento(p_evento_id);

  -- Reserva de bodega ya armada (y sin despachar): completar lo que falte, sin quitar nada.
  select r2.id into v_reserva from public.menaje_reservas r2
  where r2.evento_id = p_evento_id and r2.estado in ('borrador', 'confirmado') order by r2.created_at desc limit 1;
  if v_reserva is not null and not exists (select 1 from public.bodega_solicitudes where evento_id = p_evento_id and estado = 'despachada') then
    for r in select * from public.fn_equipo_sitio_evento(p_evento_id) loop
      select coalesce(sum(cantidad), 0) into v_hay from public.menaje_reserva_items where reserva_id = v_reserva and menaje_id = r.menaje_id;
      -- lo que ya pide la cotización para ese mismo ítem también cuenta
      if v_hay < r.cantidad + coalesce((select sum(cantidad) from public.evento_requerimiento_menaje
                                        where evento_id = p_evento_id and menaje_id = r.menaje_id and origen = 'cotizacion'), 0) then
        insert into public.menaje_reserva_items (reserva_id, menaje_id, cantidad)
        values (v_reserva, r.menaje_id,
                r.cantidad + coalesce((select sum(cantidad) from public.evento_requerimiento_menaje
                                       where evento_id = p_evento_id and menaje_id = r.menaje_id and origen = 'cotizacion'), 0) - v_hay);
      end if;
    end loop;
    perform public.fn_asegurar_solicitud_bodega(p_evento_id);
  end if;
end;
$$;
revoke execute on function public.fn_sincronizar_equipo_sitio(uuid) from public, anon, authenticated;

create or replace function public.trg_equipo_sitio_platos()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.fn_sincronizar_equipo_sitio(coalesce(new.evento_id, old.evento_id));
  return null;
end;
$$;
drop trigger if exists trg_equipo_sitio_platos on public.evento_requerimiento_platos;
create trigger trg_equipo_sitio_platos after insert or update or delete on public.evento_requerimiento_platos
  for each row execute function public.trg_equipo_sitio_platos();

-- Cambió el equipo o la marca de un plato: resincronizar los eventos futuros que lo tienen.
create or replace function public.fn_resincronizar_equipo_plato(p_plato_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record;
begin
  for r in
    select distinct rp.evento_id from public.evento_requerimiento_platos rp join public.eventos e on e.id = rp.evento_id
    where rp.plato_id = p_plato_id and e.fecha_evento >= (now() at time zone 'America/Bogota')::date
  loop
    perform public.fn_sincronizar_equipo_sitio(r.evento_id);
  end loop;
end;
$$;
revoke execute on function public.fn_resincronizar_equipo_plato(uuid) from public, anon, authenticated;

create or replace function public.trg_equipo_sitio_catalogo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'platos_catalogo' then
    if new.termina_en_sitio is distinct from old.termina_en_sitio then perform public.fn_resincronizar_equipo_plato(new.id); end if;
  else
    perform public.fn_resincronizar_equipo_plato(coalesce(new.plato_id, old.plato_id));
  end if;
  return null;
end;
$$;
drop trigger if exists trg_equipo_sitio_catalogo on public.platos_catalogo;
create trigger trg_equipo_sitio_catalogo after update of termina_en_sitio on public.platos_catalogo
  for each row execute function public.trg_equipo_sitio_catalogo();
drop trigger if exists trg_equipo_sitio_catalogo on public.plato_equipo_sitio;
create trigger trg_equipo_sitio_catalogo after insert or update or delete on public.plato_equipo_sitio
  for each row execute function public.trg_equipo_sitio_catalogo();

-- Guardar el equipo de un plato (reemplaza).
create or replace function public.fn_guardar_equipo_sitio(p_plato_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,produccion,bodega}'::public.user_role[]) then
    raise exception 'Solo producción o bodega editan el equipo de un plato.' using errcode = '42501';
  end if;
  delete from public.plato_equipo_sitio where plato_id = p_plato_id;
  insert into public.plato_equipo_sitio (plato_id, menaje_id, cantidad, por_porciones)
  select p_plato_id, (x->>'menaje_id')::uuid, (x->>'cantidad')::int, coalesce((x->>'por_porciones')::int, 0)
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
  where coalesce((x->>'cantidad')::int, 0) > 0;
end;
$$;
revoke execute on function public.fn_guardar_equipo_sitio(uuid, jsonb) from public, anon;
grant execute on function public.fn_guardar_equipo_sitio(uuid, jsonb) to authenticated;

create or replace function public.fn_listar_equipo_sitio(p_plato_id uuid)
returns table (menaje_id uuid, nombre text, cantidad int, por_porciones int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.menaje_id, m.nombre, e.cantidad, e.por_porciones
  from public.plato_equipo_sitio e join public.menaje_catalogo m on m.id = e.menaje_id
  where e.plato_id = p_plato_id and auth.uid() is not null
  order by m.nombre;
$$;
revoke execute on function public.fn_listar_equipo_sitio(uuid) from public, anon;
grant execute on function public.fn_listar_equipo_sitio(uuid) to authenticated;

-- Sugerencia de personal de cocina en sitio por evento (para la asignación de turnos).
create or replace function public.fn_sugerencias_cocina_sitio(p_desde date, p_hasta date)
returns table (evento_id uuid, porciones numeric, sugeridos int, cupos_cocina int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.id, sum(rp.cantidad)::numeric,
         ceil(sum(rp.cantidad)::numeric / greatest(coalesce((public.get_parametro('cocina_sitio_porciones_por_persona', '{}'::jsonb))::int, 150), 1))::int,
         coalesce((select sum(c.cantidad) from public.evento_cupos_personal c where c.evento_id = e.id and c.cargo ilike '%cocina%'), 0)::int
  from public.eventos e
  join public.evento_requerimiento_platos rp on rp.evento_id = e.id
  join public.platos_catalogo pc on pc.id = rp.plato_id and pc.termina_en_sitio
  where e.fecha_evento between p_desde and p_hasta and e.estado not in ('cancelado') and auth.uid() is not null
  group by e.id;
$$;
revoke execute on function public.fn_sugerencias_cocina_sitio(date, date) from public, anon;
grant execute on function public.fn_sugerencias_cocina_sitio(date, date) to authenticated;
