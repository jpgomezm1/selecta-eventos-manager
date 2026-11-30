-- F2.1.1 · Cupos por cargo y F2.1.2 · asignación.
-- Lo cotizado (evento_requerimiento_personal) se vuelve cupos con horario; Jhonatan
-- (rol personal) llena cada cupo con personas. evento_personal.cupo_id liga la persona
-- al cupo. La tabla de equivalencias dice qué rol de empleado sirve para cada cargo
-- cotizado (es una sugerencia: se puede asignar a cualquiera).

create table if not exists public.cargo_rol_equivalencias (
  personal_costo_id uuid not null references public.personal_costos_catalogo(id) on delete cascade,
  rol text not null,
  primary key (personal_costo_id, rol)
);
alter table public.cargo_rol_equivalencias enable row level security;
create policy leer on public.cargo_rol_equivalencias for select using (auth.uid() is not null);
create policy escribir on public.cargo_rol_equivalencias for all
  using (public.has_any_role('{admin,personal}'::public.user_role[]))
  with check (public.has_any_role('{admin,personal}'::public.user_role[]));

-- Semilla provisional por palabras del cargo (editable).
insert into public.cargo_rol_equivalencias (personal_costo_id, rol)
select c.id, r.rol
from public.personal_costos_catalogo c
cross join lateral (values
  (case when c.rol ilike '%COORDINADOR%' or c.rol ilike '%CAPITAN%' or c.rol ilike '%WEDDING%' then 'Coordinador' end),
  (case when c.rol ilike '%MESERO%' or c.rol ilike '%BARMAN%' or c.rol ilike '%SERVICIO DE ALIMENTOS%' then 'Mesero' end),
  (case when c.rol ilike '%PARRILLERO%' or c.rol ilike '%ALIMENTOS%' then 'Chef' end),
  (case when c.rol ilike '%MONTAJE%' or c.rol ilike '%DECORACI%' then 'Decorador' end),
  (case when c.rol ilike '%STEWARD%' then 'Otro' end)
) r(rol)
where r.rol is not null
on conflict do nothing;

create table if not exists public.evento_cupos_personal (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  -- sin FK a propósito: con FK esta tabla haría de puente eventos ↔ requerimientos /
  -- catálogo para PostgREST y volvería ambiguos los embeds existentes (PGRST201).
  requerimiento_id uuid,
  personal_costo_id uuid,
  cargo text not null,
  cantidad int not null check (cantidad >= 0),
  hora_inicio time,
  hora_fin time,
  created_at timestamptz not null default now(),
  unique (requerimiento_id)
);
create index if not exists evento_cupos_personal_evento_idx on public.evento_cupos_personal (evento_id);
alter table public.evento_cupos_personal enable row level security;
create policy leer on public.evento_cupos_personal for select using (auth.uid() is not null);
create policy escribir on public.evento_cupos_personal for all
  using (public.has_any_role('{admin,personal}'::public.user_role[]))
  with check (public.has_any_role('{admin,personal}'::public.user_role[]));

alter table public.evento_personal add column if not exists cupo_id uuid references public.evento_cupos_personal(id) on delete set null;
create index if not exists evento_personal_cupo_idx on public.evento_personal (cupo_id);

-- Horario del cupo: montaje/desmontaje arranca en la hora de montaje; el resto en la
-- hora de inicio del evento. Fin = inicio + horas cotizadas (o fin del evento).
create or replace function public.fn_sincronizar_cupos_evento(p_evento_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare ev record;
begin
  select * into ev from public.eventos where id = p_evento_id;
  if not found then return; end if;

  insert into public.evento_cupos_personal (evento_id, requerimiento_id, personal_costo_id, cargo, cantidad, hora_inicio, hora_fin)
  select r.evento_id, r.id, r.personal_costo_id, coalesce(r.rol, 'Personal'), greatest(coalesce(r.cantidad, 0), 0),
         x.ini,
         case when r.horas is not null and x.ini is not null then (x.ini + make_interval(mins => round(r.horas * 60)::int))::time
              else ev.hora_fin end
  from public.evento_requerimiento_personal r
  cross join lateral (select case when r.rol ilike '%MONTAJE%' then coalesce(ev.hora_montaje_inicio, ev.hora_inicio) else ev.hora_inicio end as ini) x
  where r.evento_id = p_evento_id
  on conflict (requerimiento_id) do update
    set cargo = excluded.cargo,
        personal_costo_id = excluded.personal_costo_id,
        -- nunca por debajo de lo ya asignado
        cantidad = greatest(excluded.cantidad, (select count(*) from public.evento_personal ep where ep.cupo_id = evento_cupos_personal.id)),
        hora_inicio = coalesce(evento_cupos_personal.hora_inicio, excluded.hora_inicio),
        hora_fin = coalesce(evento_cupos_personal.hora_fin, excluded.hora_fin);

  -- requerimiento borrado: el cupo sin gente se va; con gente queda como cupo manual
  delete from public.evento_cupos_personal c
  where c.evento_id = p_evento_id and c.requerimiento_id is not null
    and not exists (select 1 from public.evento_requerimiento_personal r where r.id = c.requerimiento_id)
    and not exists (select 1 from public.evento_personal ep where ep.cupo_id = c.id);
  update public.evento_cupos_personal c set requerimiento_id = null
  where c.evento_id = p_evento_id and c.requerimiento_id is not null
    and not exists (select 1 from public.evento_requerimiento_personal r where r.id = c.requerimiento_id);
end;
$$;
revoke execute on function public.fn_sincronizar_cupos_evento(uuid) from public, anon, authenticated;

create or replace function public.trg_cupos_desde_requerimiento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.fn_sincronizar_cupos_evento(coalesce(new.evento_id, old.evento_id));
  return null;
end;
$$;
drop trigger if exists trg_cupos_desde_requerimiento on public.evento_requerimiento_personal;
create trigger trg_cupos_desde_requerimiento
  after insert or update or delete on public.evento_requerimiento_personal
  for each row execute function public.trg_cupos_desde_requerimiento();

-- Cupo manual (cargo no cotizado).
create or replace function public.fn_crear_cupo(p_evento_id uuid, p_cargo text, p_cantidad int, p_hora_inicio time, p_hora_fin time)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if not public.has_any_role('{admin,personal}'::public.user_role[]) then
    raise exception 'Solo quien programa el personal crea cupos.' using errcode = '42501';
  end if;
  if coalesce(trim(p_cargo), '') = '' or coalesce(p_cantidad, 0) < 1 then
    raise exception 'Cargo y cantidad son obligatorios.';
  end if;
  insert into public.evento_cupos_personal (evento_id, cargo, cantidad, hora_inicio, hora_fin)
  values (p_evento_id, trim(p_cargo), p_cantidad, p_hora_inicio, p_hora_fin) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_crear_cupo(uuid, text, int, time, time) from public, anon;
grant execute on function public.fn_crear_cupo(uuid, text, int, time, time) to authenticated;

-- Asignación masiva a un cupo. Devuelve cuántas quedaron asignadas. Valida cupo libre
-- y que la persona no esté ya en el mismo evento. Los cruces con otros eventos del día
-- se avisan en pantalla, no se bloquean (puede ser montaje en uno y servicio en otro).
create or replace function public.fn_asignar_cupo(p_cupo_id uuid, p_personal_ids uuid[])
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare c record; v_libres int; v_n int := 0; pid uuid;
begin
  if not public.has_any_role('{admin,personal}'::public.user_role[]) then
    raise exception 'Solo quien programa el personal asigna.' using errcode = '42501';
  end if;
  select * into c from public.evento_cupos_personal where id = p_cupo_id for update;
  if not found then raise exception 'Cupo no encontrado.'; end if;
  v_libres := c.cantidad - (select count(*) from public.evento_personal where cupo_id = c.id);
  if coalesce(array_length(p_personal_ids, 1), 0) > v_libres then
    raise exception 'El cupo de % tiene % libre(s) y elegiste %.', c.cargo, v_libres, array_length(p_personal_ids, 1);
  end if;
  foreach pid in array coalesce(p_personal_ids, '{}') loop
    if exists (select 1 from public.evento_personal where evento_id = c.evento_id and personal_id = pid) then
      raise exception '% ya está en este evento.', (select nombre_completo from public.personal where id = pid);
    end if;
    insert into public.evento_personal (evento_id, personal_id, cupo_id, hora_inicio, hora_fin, estado_pago)
    values (c.evento_id, pid, c.id, c.hora_inicio, c.hora_fin, 'pendiente');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.fn_asignar_cupo(uuid, uuid[]) from public, anon;
grant execute on function public.fn_asignar_cupo(uuid, uuid[]) to authenticated;

create or replace function public.fn_quitar_asignacion(p_evento_personal_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,personal}'::public.user_role[]) then
    raise exception 'Solo quien programa el personal quita asignaciones.' using errcode = '42501';
  end if;
  if exists (select 1 from public.evento_personal where id = p_evento_personal_id and estado_pago = 'pagado') then
    raise exception 'Ya se le pagó este turno: no se puede quitar.';
  end if;
  delete from public.evento_personal where id = p_evento_personal_id;
end;
$$;
revoke execute on function public.fn_quitar_asignacion(uuid) from public, anon;
grant execute on function public.fn_quitar_asignacion(uuid) to authenticated;

-- Bandeja: cupos de eventos desde hoy (o rango), con asignados.
create or replace function public.fn_bandeja_cupos(p_desde date, p_hasta date)
returns table (
  cupo_id uuid, evento_id uuid, evento_nombre text, fecha_evento date, ubicacion text, estado_evento text,
  cargo text, personal_costo_id uuid, cantidad int, hora_inicio time, hora_fin time, asignados jsonb
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, e.id, e.nombre_evento, e.fecha_evento, e.ubicacion, e.estado,
         c.cargo, c.personal_costo_id, c.cantidad, c.hora_inicio, c.hora_fin,
         coalesce((select jsonb_agg(jsonb_build_object('evento_personal_id', ep.id, 'personal_id', p.id, 'nombre', p.nombre_completo, 'rol', p.rol, 'estado_pago', ep.estado_pago) order by p.nombre_completo)
                   from public.evento_personal ep join public.personal p on p.id = ep.personal_id where ep.cupo_id = c.id), '[]'::jsonb)
  from public.evento_cupos_personal c
  join public.eventos e on e.id = c.evento_id
  where auth.uid() is not null
    and e.fecha_evento between p_desde and p_hasta
    and coalesce(e.estado, '') not in ('cancelado', 'cerrado')
  order by e.fecha_evento, e.hora_inicio nulls last, e.nombre_evento, c.hora_inicio nulls last, c.cargo;
$$;
revoke execute on function public.fn_bandeja_cupos(date, date) from public, anon;
grant execute on function public.fn_bandeja_cupos(date, date) to authenticated;

-- Disponibilidad de un día: por persona, los turnos que ya tiene ese día.
create or replace function public.fn_turnos_del_dia(p_fecha date)
returns table (personal_id uuid, evento_id uuid, evento_nombre text, hora_inicio time, hora_fin time)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select ep.personal_id, e.id, e.nombre_evento, ep.hora_inicio, ep.hora_fin
  from public.evento_personal ep join public.eventos e on e.id = ep.evento_id
  where auth.uid() is not null and e.fecha_evento = p_fecha and coalesce(e.estado, '') <> 'cancelado';
$$;
revoke execute on function public.fn_turnos_del_dia(date) from public, anon;
grant execute on function public.fn_turnos_del_dia(date) to authenticated;

-- Eventos existentes: generar cupos.
do $$ declare r record; begin
  for r in select id from public.eventos loop perform public.fn_sincronizar_cupos_evento(r.id); end loop;
end $$;

-- Si la hora del evento se fija después de los requerimientos, completar el horario
-- de los cupos que lo tengan vacío (los editados a mano se respetan).
create or replace function public.trg_cupos_horario_evento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.fn_sincronizar_cupos_evento(new.id);
  return null;
end;
$$;
drop trigger if exists trg_cupos_horario_evento on public.eventos;
create trigger trg_cupos_horario_evento
  after update of hora_inicio, hora_fin, hora_montaje_inicio on public.eventos
  for each row when (old.hora_inicio is distinct from new.hora_inicio or old.hora_fin is distinct from new.hora_fin or old.hora_montaje_inicio is distinct from new.hora_montaje_inicio)
  execute function public.trg_cupos_horario_evento();
