-- Bodega: catálogo ampliado (F1.3.1) y reserva con rango real (F1.3.3).

-- ── 1. Ficha de bodega ──────────────────────────────────────────────────────
alter table public.menaje_catalogo
  add column if not exists tipo_bodega text not null default 'menaje',
  add column if not exists embalaje_nombre text,
  add column if not exists unidades_por_embalaje int,
  add column if not exists volumen_embalaje_m3 numeric,
  add column if not exists peso_embalaje_kg numeric,
  add column if not exists ubicacion_bodega text,
  add column if not exists dias_lavado int;

alter table public.menaje_catalogo drop constraint if exists menaje_catalogo_tipo_bodega_check;
alter table public.menaje_catalogo add constraint menaje_catalogo_tipo_bodega_check
  check (tipo_bodega in ('menaje', 'mobiliario', 'decoracion', 'equipo_cocina', 'equipo_electrico'));
alter table public.menaje_catalogo drop constraint if exists menaje_catalogo_embalaje_check;
alter table public.menaje_catalogo add constraint menaje_catalogo_embalaje_check
  check ((unidades_por_embalaje is null or unidades_por_embalaje > 0)
     and (volumen_embalaje_m3 is null or volumen_embalaje_m3 >= 0)
     and (peso_embalaje_kg is null or peso_embalaje_kg >= 0)
     and (dias_lavado is null or dias_lavado >= 0));

-- La "categoría" que ya existía (Cubiertos, Platos, Vasos…) queda como subcategoría.
update public.menaje_catalogo set tipo_bodega = 'decoracion'
where lower(categoria) like 'decora%' and tipo_bodega = 'menaje';

-- ── 2. Rango de ocupación ──────────────────────────────────────────────────
-- Días de lavado de un ítem: los de su ficha o el parámetro lavado_horas.
create or replace function public.fn_dias_lavado(p_menaje_id uuid)
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select dias_lavado from public.menaje_catalogo where id = p_menaje_id),
    ceil(coalesce((public.get_parametro('lavado_horas'))::numeric, 24) / 24)::int
  );
$$;

-- Mientras no existan los tramos de transporte: sale el día anterior y vuelve
-- el día siguiente; luego se lava.
create or replace function public.fn_ocupacion_menaje(p_inicio date, p_fin date, p_dias_lavado int)
returns daterange
language sql
immutable
as $$
  select daterange(p_inicio - 1, p_fin + 1 + greatest(coalesce(p_dias_lavado, 0), 0), '[]');
$$;

create or replace function public.fn_menaje_disponible(_inicio date, _fin date)
returns table(id uuid, nombre text, categoria text, unidad text, stock_total integer, reservado integer, disponible integer)
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  return query
    with base as (
      select m.id, m.nombre, m.categoria, m.unidad, m.stock_total::int as stock,
             public.fn_dias_lavado(m.id) as lav
      from public.menaje_catalogo m
      where m.activo = true
    ),
    res as (
      select b.id,
             coalesce((
               select sum(ri.cantidad)::int
               from public.menaje_reservas r
               join public.menaje_reserva_items ri on ri.reserva_id = r.id
               where ri.menaje_id = b.id
                 and r.estado in ('borrador', 'confirmado')
                 and public.fn_ocupacion_menaje(r.fecha_inicio, r.fecha_fin, b.lav)
                     && public.fn_ocupacion_menaje(_inicio, _fin, b.lav)
             ), 0)::int as reservado
      from base b
    )
    select b.id, b.nombre, b.categoria, b.unidad, b.stock, r.reservado, (b.stock - r.reservado)::int
    from base b join res r on r.id = b.id
    order by b.categoria, b.nombre;
end;
$$;

create or replace function public.trg_menaje_reserva_items_validar()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_inicio date;
  v_fin date;
  v_estado text;
  v_stock int;
  v_nombre text;
  v_otros int;
  v_lav int;
begin
  if new.cantidad is null or new.cantidad <= 0 then
    raise exception 'La cantidad reservada tiene que ser mayor que cero.' using errcode = '22023';
  end if;
  select fecha_inicio, fecha_fin, estado into v_inicio, v_fin, v_estado
  from public.menaje_reservas where id = new.reserva_id;
  if v_estado not in ('borrador', 'confirmado') then
    return new;
  end if;
  select stock_total, nombre into v_stock, v_nombre
  from public.menaje_catalogo where id = new.menaje_id
  for update;
  v_lav := public.fn_dias_lavado(new.menaje_id);
  select coalesce(sum(ri.cantidad), 0)::int into v_otros
  from public.menaje_reservas r
  join public.menaje_reserva_items ri on ri.reserva_id = r.id
  where ri.menaje_id = new.menaje_id
    and r.estado in ('borrador', 'confirmado')
    and public.fn_ocupacion_menaje(r.fecha_inicio, r.fecha_fin, v_lav)
        && public.fn_ocupacion_menaje(v_inicio, v_fin, v_lav)
    and (tg_op = 'INSERT' or ri.id <> new.id);
  if new.cantidad > v_stock - v_otros then
    raise exception 'Solo hay % disponibles de "%" para esas fechas, contando salida, regreso y lavado (se pidieron %).',
      greatest(v_stock - v_otros, 0), v_nombre, new.cantidad
      using errcode = '22023';
  end if;
  return new;
end;
$$;
