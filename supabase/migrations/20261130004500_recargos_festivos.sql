-- F2.1.8 · Recargos nocturno, dominical y festivo (reglas por modalidad, APAGADAS por
-- defecto) y calendario de festivos de Colombia (Ley 51 de 1983 · "Ley Emiliani").

-- ── Festivos ───────────────────────────────────────────────────────────────
create table if not exists public.festivos (
  fecha date primary key,
  nombre text not null,
  manual boolean not null default false
);
alter table public.festivos enable row level security;
create policy leer on public.festivos for select using (auth.uid() is not null);
create policy escribir on public.festivos for all
  using (public.has_any_role('{admin,personal}'::public.user_role[]))
  with check (public.has_any_role('{admin,personal}'::public.user_role[]));

-- Domingo de Pascua (algoritmo gregoriano anónimo, Meeus/Jones/Butcher).
create or replace function public.fn_domingo_pascua(p_anio int)
returns date
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; mes int; dia int;
begin
  a := p_anio % 19; b := p_anio / 100; c := p_anio % 100; d := b / 4; e := b % 4;
  f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  mes := (h + l - 7 * m + 114) / 31; dia := ((h + l - 7 * m + 114) % 31) + 1;
  return make_date(p_anio, mes, dia);
end;
$$;

-- Lunes siguiente (o el mismo día si ya es lunes).
create or replace function public.fn_lunes_emiliani(p_fecha date)
returns date
language sql
immutable
set search_path = public, pg_temp
as $$ select p_fecha + ((8 - extract(isodow from p_fecha)::int) % 7); $$;

create or replace function public.fn_festivos_colombia(p_anio int)
returns table (fecha date, nombre text)
language sql
immutable
set search_path = public, pg_temp
as $$
  with p as (select public.fn_domingo_pascua(p_anio) as e)
  select x.fecha, x.nombre from p, lateral (values
    (make_date(p_anio, 1, 1), 'Año Nuevo'),
    (public.fn_lunes_emiliani(make_date(p_anio, 1, 6)), 'Reyes Magos'),
    (public.fn_lunes_emiliani(make_date(p_anio, 3, 19)), 'San José'),
    (p.e - 3, 'Jueves Santo'),
    (p.e - 2, 'Viernes Santo'),
    (make_date(p_anio, 5, 1), 'Día del Trabajo'),
    (public.fn_lunes_emiliani(p.e + 39), 'Ascensión del Señor'),
    (public.fn_lunes_emiliani(p.e + 60), 'Corpus Christi'),
    (public.fn_lunes_emiliani(p.e + 68), 'Sagrado Corazón'),
    (public.fn_lunes_emiliani(make_date(p_anio, 6, 29)), 'San Pedro y San Pablo'),
    (make_date(p_anio, 7, 20), 'Independencia'),
    (make_date(p_anio, 8, 7), 'Batalla de Boyacá'),
    (public.fn_lunes_emiliani(make_date(p_anio, 8, 15)), 'Asunción de la Virgen'),
    (public.fn_lunes_emiliani(make_date(p_anio, 10, 12)), 'Día de la Raza'),
    (public.fn_lunes_emiliani(make_date(p_anio, 11, 1)), 'Todos los Santos'),
    (public.fn_lunes_emiliani(make_date(p_anio, 11, 11)), 'Independencia de Cartagena'),
    (make_date(p_anio, 12, 8), 'Inmaculada Concepción'),
    (make_date(p_anio, 12, 25), 'Navidad')
  ) x(fecha, nombre);
$$;

insert into public.festivos (fecha, nombre)
select f.fecha, f.nombre from generate_series(2025, 2030) a, lateral public.fn_festivos_colombia(a) f
on conflict (fecha) do nothing;

-- ── Reglas de recargo ──────────────────────────────────────────────────────
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select * from (values
  ('recargo_nocturno_inicio', '"19:00"'::jsonb, 'global', 'Eventos', 'Hora en que empieza la franja nocturna para recargos (Ley 2466 de 2025: 7 p. m.)', 'HH:MM', '"19:00"'::jsonb),
  ('recargo_nocturno_fin', '"06:00"'::jsonb, 'global', 'Eventos', 'Hora en que termina la franja nocturna para recargos', 'HH:MM', '"06:00"'::jsonb)
) v(clave, valor, alcance, area, descripcion, unidad, def)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

create table if not exists public.recargos_reglas (
  modalidad_cobro text not null,
  tipo text not null check (tipo in ('nocturno', 'dominical', 'festivo')),
  pct numeric not null default 0 check (pct >= 0 and pct <= 300),
  activo boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (modalidad_cobro, tipo)
);
alter table public.recargos_reglas enable row level security;
create policy leer on public.recargos_reglas for select using (auth.uid() is not null);
create policy escribir on public.recargos_reglas for all
  using (public.has_any_role('{admin}'::public.user_role[]))
  with check (public.has_any_role('{admin}'::public.user_role[]));

-- Referencias de ley precargadas, todas apagadas. "por_evento" no se recarga (no hay hora).
insert into public.recargos_reglas (modalidad_cobro, tipo, pct)
select m, t, case t when 'nocturno' then 35 else 80 end
from unnest(array['por_hora', 'jornada_9h', 'jornada_10h', 'jornada_hasta_10h', 'jornada_nocturna']) m,
     unnest(array['nocturno', 'dominical', 'festivo']) t
on conflict do nothing;

-- Horas de un intervalo que caen en la franja nocturna y en domingo / festivo
-- (si el día es domingo y festivo cuenta como festivo). Hora de Colombia.
create or replace function public.fn_horas_recargo(p_ini timestamptz, p_fin timestamptz)
returns table (nocturnas numeric, dominicales numeric, festivas numeric)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_ini timestamp := p_ini at time zone 'America/Bogota';
  v_fin timestamp := p_fin at time zone 'America/Bogota';
  v_ni time := coalesce((public.get_parametro('recargo_nocturno_inicio', '{}'::jsonb) #>> '{}')::time, '19:00');
  v_nf time := coalesce((public.get_parametro('recargo_nocturno_fin', '{}'::jsonb) #>> '{}')::time, '06:00');
  d date; a timestamp; b timestamp; v_noc numeric := 0; v_dom numeric := 0; v_fes numeric := 0;
begin
  if p_ini is null or p_fin is null or p_fin <= p_ini then
    return query select 0::numeric, 0::numeric, 0::numeric; return;
  end if;
  for d in select generate_series(v_ini::date - 1, v_fin::date, interval '1 day')::date loop
    -- franja nocturna que empieza el día d
    a := greatest(v_ini, d + v_ni);
    b := least(v_fin, (d + case when v_nf <= v_ni then 1 else 0 end) + v_nf);
    if b > a then v_noc := v_noc + extract(epoch from b - a) / 3600; end if;
    -- el día d completo, si es domingo o festivo
    a := greatest(v_ini, d::timestamp);
    b := least(v_fin, (d + 1)::timestamp);
    if b > a then
      if exists (select 1 from public.festivos f where f.fecha = d) then v_fes := v_fes + extract(epoch from b - a) / 3600;
      elsif extract(isodow from d) = 7 then v_dom := v_dom + extract(epoch from b - a) / 3600;
      end if;
    end if;
  end loop;
  return query select round(v_noc, 2), round(v_dom, 2), round(v_fes, 2);
end;
$$;
revoke execute on function public.fn_horas_recargo(timestamptz, timestamptz) from public, anon;
grant execute on function public.fn_horas_recargo(timestamptz, timestamptz) to authenticated;

-- Valor de la hora base de una persona según su modalidad (sin la de horas extra).
create or replace function public.fn_valor_hora_persona(p_personal_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case modalidad_cobro
           when 'por_hora' then tarifa
           when 'jornada_9h' then round(tarifa / 9)
           when 'jornada_10h' then round(tarifa / 10)
           when 'jornada_hasta_10h' then round(tarifa / 10)
           when 'jornada_nocturna' then round(tarifa / 9)
           else null end
  from public.personal where id = p_personal_id;
$$;
revoke execute on function public.fn_valor_hora_persona(uuid) from public, anon, authenticated;

-- Recargos de una asignación. Intervalo: marcas efectivas (capitán > link); si faltan,
-- el horario del cupo. Solo suman las reglas activas de la modalidad de la persona.
create or replace function public.fn_recargos_evento_personal(p_evento_personal_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  ep record; v_ini timestamptz; v_fin timestamptz; h record; v_hora numeric; r jsonb := '[]'::jsonb; v_total numeric := 0; regla record; v_h numeric;
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas consultan recargos.' using errcode = '42501';
  end if;
  select x.*, e.fecha_evento, p.modalidad_cobro, p.id as pid into ep
  from public.evento_personal x join public.eventos e on e.id = x.evento_id join public.personal p on p.id = x.personal_id
  where x.id = p_evento_personal_id;
  if not found or ep.ausente then return jsonb_build_object('total', 0, 'detalle', '[]'::jsonb); end if;

  v_ini := coalesce((select marcado_at from public.evento_personal_marcas where evento_personal_id = ep.id and tipo = 'entrada' order by origen = 'capitan' desc limit 1),
                    case when ep.hora_inicio is not null then (ep.fecha_evento + ep.hora_inicio) at time zone 'America/Bogota' end);
  v_fin := coalesce((select marcado_at from public.evento_personal_marcas where evento_personal_id = ep.id and tipo = 'salida' order by origen = 'capitan' desc limit 1),
                    case when ep.hora_fin is not null then
                      ((ep.fecha_evento + case when ep.hora_inicio is not null and ep.hora_fin <= ep.hora_inicio then 1 else 0 end) + ep.hora_fin) at time zone 'America/Bogota' end);
  select * into h from public.fn_horas_recargo(v_ini, v_fin);
  v_hora := public.fn_valor_hora_persona(ep.pid);

  for regla in select * from public.recargos_reglas where modalidad_cobro = ep.modalidad_cobro and activo loop
    v_h := case regla.tipo when 'nocturno' then h.nocturnas when 'dominical' then h.dominicales else h.festivas end;
    if v_h > 0 and v_hora is not null then
      r := r || jsonb_build_object('tipo', regla.tipo, 'horas', v_h, 'pct', regla.pct, 'valor', round(v_h * v_hora * regla.pct / 100));
      v_total := v_total + round(v_h * v_hora * regla.pct / 100);
    end if;
  end loop;
  return jsonb_build_object('total', v_total, 'detalle', r, 'horas', to_jsonb(h), 'valor_hora', v_hora);
end;
$$;
revoke execute on function public.fn_recargos_evento_personal(uuid) from public, anon;
grant execute on function public.fn_recargos_evento_personal(uuid) to authenticated;
