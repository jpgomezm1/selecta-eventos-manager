-- Bodega de menaje y mobiliario (Rionegro): inventario real, alistamiento 2 días antes y
-- traslados directos entre eventos (2026-12-05, pedido de JP con lo que contó bodega).
--
-- 1. Ficha: medidas, piezas fuera de bodega (préstamos) y "por contar"; tipo "mantelería".
--    Lo que está fuera de bodega no cuenta como disponible.
-- 2. El menaje queda apartado desde 2 días antes del evento (parámetro
--    menaje_dias_alistamiento; antes era 1).
-- 3. Traslado directo: piezas que pasan del evento A al evento B sin volver a bodega (se lavan
--    en el sitio). Cuentan una sola vez en la disponibilidad, no se alistan en bodega para B,
--    no se cobran como perdidas en el regreso de A y se esperan en el regreso de B.
--
-- Idempotente.

-- ── 1. Ficha ──────────────────────────────────────────────────────────────
alter table public.menaje_catalogo
  add column if not exists medidas text,
  add column if not exists fuera_bodega int not null default 0,
  add column if not exists fuera_bodega_nota text,
  add column if not exists por_contar boolean not null default false;
alter table public.menaje_catalogo drop constraint if exists menaje_catalogo_fuera_bodega_check;
alter table public.menaje_catalogo add constraint menaje_catalogo_fuera_bodega_check check (fuera_bodega >= 0);

alter table public.menaje_catalogo drop constraint if exists menaje_catalogo_tipo_bodega_check;
alter table public.menaje_catalogo add constraint menaje_catalogo_tipo_bodega_check
  check (tipo_bodega in ('menaje', 'mobiliario', 'decoracion', 'manteleria', 'equipo_cocina', 'equipo_electrico'));

-- ── 2. Alistamiento desde 2 días antes ───────────────────────────────────
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'menaje_dias_alistamiento', '2'::jsonb, 'global', 'Bodega',
       'Días antes del evento en que el menaje y el mobiliario quedan apartados para alistarlos', 'días', '2'::jsonb
where not exists (select 1 from public.parametros where clave = 'menaje_dias_alistamiento' and alcance = 'global');

create or replace function public.fn_ocupacion_menaje(p_inicio date, p_fin date, p_dias_lavado int)
returns daterange
language sql
stable
set search_path = public, pg_temp
as $$
  select daterange(
    p_inicio - greatest(coalesce((public.get_parametro('menaje_dias_alistamiento'))::numeric, 2)::int, 1),
    p_fin + 1 + greatest(coalesce(p_dias_lavado, 0), 0),
    '[]');
$$;

-- ── 3. Traslados directos ─────────────────────────────────────────────────
create table if not exists public.menaje_traslados (
  id uuid primary key default gen_random_uuid(),
  menaje_id uuid not null references public.menaje_catalogo(id) on delete restrict,
  desde_evento_id uuid not null references public.eventos(id) on delete cascade,
  hacia_evento_id uuid not null references public.eventos(id) on delete cascade,
  cantidad int not null check (cantidad > 0),
  notas text,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (menaje_id, desde_evento_id, hacia_evento_id),
  check (desde_evento_id <> hacia_evento_id)
);
create index if not exists menaje_traslados_hacia_idx on public.menaje_traslados (hacia_evento_id);
create index if not exists menaje_traslados_desde_idx on public.menaje_traslados (desde_evento_id);
alter table public.menaje_traslados enable row level security;
drop policy if exists leer on public.menaje_traslados;
create policy leer on public.menaje_traslados for select
  using (public.has_any_role('{admin,bodega,logistica,comercial,conductor}'::public.user_role[]));

-- Unidades ocupadas de un ítem en un rango, descontando las que se cuentan dos veces porque
-- pasan directo de un evento a otro. p_evento_propio: el evento para el que se pregunta (sus
-- reservas no cuentan; si se pasa p_excluir_item, solo se excluye ese renglón).
create or replace function public._fn_menaje_reservado(
  p_menaje uuid, p_inicio date, p_fin date, p_lav int,
  p_evento_propio uuid default null, p_excluir_item uuid default null, p_cant_propia int default null)
returns int
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with r as (
    select res.evento_id, sum(ri.cantidad)::int as cant
    from public.menaje_reservas res
    join public.menaje_reserva_items ri on ri.reserva_id = res.id
    where ri.menaje_id = p_menaje
      and res.estado in ('borrador', 'confirmado')
      and public.fn_ocupacion_menaje(res.fecha_inicio, res.fecha_fin, p_lav) && public.fn_ocupacion_menaje(p_inicio, p_fin, p_lav)
      and (p_excluir_item is null or ri.id <> p_excluir_item)
      and (p_excluir_item is not null or p_evento_propio is null or res.evento_id <> p_evento_propio)
    group by res.evento_id
  )
  select (coalesce((select sum(cant) from r), 0)
        - coalesce((
            select sum(least(t.cantidad,
                       case when t.desde_evento_id = p_evento_propio then coalesce(p_cant_propia, t.cantidad) else ra.cant end,
                       case when t.hacia_evento_id = p_evento_propio then coalesce(p_cant_propia, t.cantidad) else rb.cant end))
            from public.menaje_traslados t
            left join r ra on ra.evento_id = t.desde_evento_id
            left join r rb on rb.evento_id = t.hacia_evento_id
            where t.menaje_id = p_menaje
              and (t.desde_evento_id = p_evento_propio or ra.evento_id is not null)
              and (t.hacia_evento_id = p_evento_propio or rb.evento_id is not null)
          ), 0))::int;
$$;
-- El trigger de reservas corre como el usuario: necesita ejecutarla.
revoke execute on function public._fn_menaje_reservado(uuid, date, date, int, uuid, uuid, int) from public, anon;
grant execute on function public._fn_menaje_reservado(uuid, date, date, int, uuid, uuid, int) to authenticated;

-- Disponibilidad: stock en bodega (sin lo prestado afuera) menos lo ocupado.
drop function if exists public.fn_menaje_disponible(date, date);
create or replace function public.fn_menaje_disponible(_inicio date, _fin date, _evento_id uuid default null)
returns table(id uuid, nombre text, categoria text, unidad text, stock_total integer, reservado integer, disponible integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.id, b.nombre, b.categoria, b.unidad, b.stock, b.res, (b.stock - b.res)::int
  from (
    select m.id, m.nombre, m.categoria, m.unidad,
           greatest(m.stock_total - m.fuera_bodega, 0)::int as stock,
           public._fn_menaje_reservado(m.id, _inicio, _fin, public.fn_dias_lavado(m.id), _evento_id) as res
    from public.menaje_catalogo m
    where m.activo and auth.uid() is not null
  ) b
  order by b.categoria, b.nombre;
$$;
revoke execute on function public.fn_menaje_disponible(date, date, uuid) from public, anon;
grant execute on function public.fn_menaje_disponible(date, date, uuid) to authenticated;

create or replace function public.trg_menaje_reserva_items_validar()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_inicio date;
  v_fin date;
  v_estado text;
  v_evento uuid;
  v_stock int;
  v_nombre text;
  v_otros int;
  v_lav int;
begin
  if new.cantidad is null or new.cantidad <= 0 then
    raise exception 'La cantidad reservada tiene que ser mayor que cero.' using errcode = '22023';
  end if;
  select fecha_inicio, fecha_fin, estado, evento_id into v_inicio, v_fin, v_estado, v_evento
  from public.menaje_reservas where id = new.reserva_id;
  if v_estado not in ('borrador', 'confirmado') then
    return new;
  end if;
  select greatest(stock_total - fuera_bodega, 0), nombre into v_stock, v_nombre
  from public.menaje_catalogo where id = new.menaje_id
  for update;
  v_lav := public.fn_dias_lavado(new.menaje_id);
  v_otros := public._fn_menaje_reservado(new.menaje_id, v_inicio, v_fin, v_lav, v_evento,
                                         case when tg_op = 'INSERT' then null else new.id end, new.cantidad);
  if new.cantidad > v_stock - v_otros then
    raise exception 'Solo hay % disponibles de "%" para esas fechas, contando alistamiento, regreso y lavado (se pidieron %). Si hay piezas en un evento del día anterior, regístralas como traslado directo.',
      greatest(v_stock - v_otros, 0), v_nombre, new.cantidad
      using errcode = '22023';
  end if;
  return new;
end;
$$;

-- Guardar (o quitar con cantidad 0) un traslado directo.
create or replace function public.fn_guardar_traslado(p_desde uuid, p_hacia uuid, p_menaje uuid, p_cantidad int, p_notas text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  a record;
  b record;
  v_en_a int;
  v_otros int;
begin
  if not public.has_any_role('{admin,bodega,logistica,comercial}'::public.user_role[]) then
    raise exception 'Solo bodega, logística o comercial registran traslados.' using errcode = '42501';
  end if;
  if coalesce(p_cantidad, 0) <= 0 then
    delete from public.menaje_traslados where desde_evento_id = p_desde and hacia_evento_id = p_hacia and menaje_id = p_menaje;
    return;
  end if;
  select id, nombre_evento, fecha_evento, estado into a from public.eventos where id = p_desde;
  select id, nombre_evento, fecha_evento, estado into b from public.eventos where id = p_hacia;
  if a.id is null or b.id is null then
    raise exception 'El evento no existe.' using errcode = '22023';
  end if;
  if a.estado = 'cancelado' or b.estado = 'cancelado' then
    raise exception 'No se trasladan piezas desde o hacia un evento cancelado.' using errcode = '22023';
  end if;
  if b.fecha_evento <= a.fecha_evento or b.fecha_evento > a.fecha_evento + 3 then
    raise exception 'El traslado directo es para eventos seguidos: % es el % y % el %.',
      a.nombre_evento, to_char(a.fecha_evento, 'DD/MM'), b.nombre_evento, to_char(b.fecha_evento, 'DD/MM') using errcode = '22023';
  end if;
  select coalesce(sum(ri.cantidad), 0)::int into v_en_a
  from public.menaje_reservas r join public.menaje_reserva_items ri on ri.reserva_id = r.id
  where r.evento_id = p_desde and r.estado in ('borrador', 'confirmado') and ri.menaje_id = p_menaje;
  select coalesce(sum(cantidad), 0)::int into v_otros
  from public.menaje_traslados
  where desde_evento_id = p_desde and menaje_id = p_menaje and hacia_evento_id <> p_hacia;
  if p_cantidad > v_en_a - v_otros then
    raise exception '% tiene % reservadas de esta pieza (% ya van a otro evento): no alcanza para trasladar %.',
      a.nombre_evento, v_en_a, v_otros, p_cantidad using errcode = '22023';
  end if;
  insert into public.menaje_traslados (menaje_id, desde_evento_id, hacia_evento_id, cantidad, notas)
  values (p_menaje, p_desde, p_hacia, p_cantidad, nullif(trim(p_notas), ''))
  on conflict (menaje_id, desde_evento_id, hacia_evento_id)
  do update set cantidad = excluded.cantidad, notas = excluded.notas, updated_at = now();
end;
$$;
revoke execute on function public.fn_guardar_traslado(uuid, uuid, uuid, int, text) from public, anon;
grant execute on function public.fn_guardar_traslado(uuid, uuid, uuid, int, text) to authenticated;

-- Traslados que entran o salen de un evento.
create or replace function public.fn_traslados_evento(p_evento_id uuid)
returns table (id uuid, direccion text, otro_evento_id uuid, otro_evento text, otro_fecha date, otro_lugar text,
               menaje_id uuid, nombre text, unidad text, cantidad int, notas text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.id, case when t.hacia_evento_id = p_evento_id then 'entra' else 'sale' end,
         o.id, o.nombre_evento, o.fecha_evento, o.ubicacion,
         m.id, m.nombre, m.unidad, t.cantidad, t.notas
  from public.menaje_traslados t
  join public.menaje_catalogo m on m.id = t.menaje_id
  join public.eventos o on o.id = case when t.hacia_evento_id = p_evento_id then t.desde_evento_id else t.hacia_evento_id end
  where (t.hacia_evento_id = p_evento_id or t.desde_evento_id = p_evento_id)
    and public.has_any_role('{admin,bodega,logistica,comercial,conductor}'::public.user_role[])
  order by 2, o.fecha_evento, m.nombre;
$$;
revoke execute on function public.fn_traslados_evento(uuid) from public, anon;
grant execute on function public.fn_traslados_evento(uuid) to authenticated;

-- De qué eventos de los 3 días anteriores se pueden traer piezas que este evento necesita.
create or replace function public.fn_traslado_candidatos(p_evento_id uuid)
returns table (desde_evento_id uuid, desde_evento text, desde_fecha date, desde_lugar text,
               menaje_id uuid, nombre text, unidad text, necesita int, en_origen int, ya_viene int, libre_en_origen int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with b as (select id, fecha_evento from public.eventos where id = p_evento_id),
  necesita as (
    select x.menaje_id, max(x.cant)::int as cant from (
      select ri.menaje_id, sum(ri.cantidad) as cant
      from public.menaje_reservas r join public.menaje_reserva_items ri on ri.reserva_id = r.id
      where r.evento_id = p_evento_id and r.estado in ('borrador', 'confirmado') group by 1
      union all
      select rm.menaje_id, sum(rm.cantidad) from public.evento_requerimiento_menaje rm
      where rm.evento_id = p_evento_id and rm.menaje_id is not null group by 1
    ) x group by 1
  ),
  origen as (
    select a.id as evento_id, a.nombre_evento, a.fecha_evento, a.ubicacion, ri.menaje_id, sum(ri.cantidad)::int as cant
    from b
    join public.eventos a on a.fecha_evento >= b.fecha_evento - 3 and a.fecha_evento < b.fecha_evento
                         and a.id <> b.id and a.estado <> 'cancelado'
    join public.menaje_reservas r on r.evento_id = a.id and r.estado in ('borrador', 'confirmado')
    join public.menaje_reserva_items ri on ri.reserva_id = r.id
    group by 1, 2, 3, 4, 5
  )
  select o.evento_id, o.nombre_evento, o.fecha_evento, o.ubicacion, m.id, m.nombre, m.unidad,
         n.cant, o.cant,
         coalesce((select t.cantidad from public.menaje_traslados t where t.desde_evento_id = o.evento_id and t.hacia_evento_id = p_evento_id and t.menaje_id = m.id), 0)::int,
         (o.cant - coalesce((select sum(t.cantidad) from public.menaje_traslados t where t.desde_evento_id = o.evento_id and t.hacia_evento_id <> p_evento_id and t.menaje_id = m.id), 0))::int
  from origen o
  join necesita n on n.menaje_id = o.menaje_id
  join public.menaje_catalogo m on m.id = o.menaje_id
  where public.has_any_role('{admin,bodega,logistica,comercial}'::public.user_role[])
  order by o.fecha_evento desc, o.nombre_evento, m.nombre;
$$;
revoke execute on function public.fn_traslado_candidatos(uuid) from public, anon;
grant execute on function public.fn_traslado_candidatos(uuid) to authenticated;

-- Traslados de un rango de fechas (del evento destino), para logística.
create or replace function public.fn_traslados_rango(p_desde date, p_hasta date)
returns table (desde_evento_id uuid, desde_evento text, desde_fecha date, desde_lugar text,
               hacia_evento_id uuid, hacia_evento text, hacia_fecha date, hacia_lugar text, piezas int, detalle text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.id, a.nombre_evento, a.fecha_evento, a.ubicacion, b.id, b.nombre_evento, b.fecha_evento, b.ubicacion,
         sum(t.cantidad)::int, string_agg(t.cantidad || ' ' || m.nombre, ', ' order by m.nombre)
  from public.menaje_traslados t
  join public.eventos a on a.id = t.desde_evento_id
  join public.eventos b on b.id = t.hacia_evento_id
  join public.menaje_catalogo m on m.id = t.menaje_id
  where b.fecha_evento between p_desde and p_hasta
    and public.has_any_role('{admin,bodega,logistica,comercial,conductor}'::public.user_role[])
  group by a.id, b.id
  order by b.fecha_evento, a.nombre_evento;
$$;
revoke execute on function public.fn_traslados_rango(date, date) from public, anon;
grant execute on function public.fn_traslados_rango(date, date) to authenticated;

-- Lo que se espera de vuelta en bodega por una remisión: lo despachado, menos lo que siguió
-- directo a otro evento, más lo que llegó directo de otro evento (solo en la primera remisión).
create or replace function public.fn_regreso_esperado(p_remision_id uuid)
returns table (menaje_id uuid, cantidad int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with rem as (
    select br.evento_id,
           br.id = (select b2.id from public.bodega_remisiones b2 where b2.evento_id = br.evento_id order by b2.created_at, b2.id limit 1) as principal
    from public.bodega_remisiones br where br.id = p_remision_id
  ),
  base as (
    select ri.menaje_id, sum(ri.cantidad)::int as c from public.bodega_remision_items ri where ri.remision_id = p_remision_id group by 1
  ),
  ajuste as (
    select t.menaje_id, sum(case when t.hacia_evento_id = rem.evento_id then t.cantidad else -t.cantidad end)::int as c
    from public.menaje_traslados t cross join rem
    where rem.principal and (t.hacia_evento_id = rem.evento_id or t.desde_evento_id = rem.evento_id)
    group by 1
  )
  select coalesce(b.menaje_id, a.menaje_id), greatest(coalesce(b.c, 0) + coalesce(a.c, 0), 0)::int
  from base b full join ajuste a on a.menaje_id = b.menaje_id;
$$;
revoke execute on function public.fn_regreso_esperado(uuid) from public, anon, authenticated;

-- Alistamiento: lo que entra directo de otro evento no se aliste en bodega.
drop function if exists public.fn_alistamiento_detalle(uuid);
create or replace function public.fn_alistamiento_detalle(p_solicitud_id uuid)
returns table(menaje_id uuid, nombre text, tipo_bodega text, ubicacion text, unidad text, cantidad_pedida integer, embalaje text,
              unidades_por_embalaje integer, embalajes integer, cantidad_alistada integer, nota text, stock_total integer, directo integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with pedido as (
    select m.id as menaje_id, sum(ri.cantidad)::int as reservado,
           coalesce((select sum(t.cantidad) from public.menaje_traslados t where t.hacia_evento_id = s.evento_id and t.menaje_id = m.id), 0)::int as directo
    from public.bodega_solicitudes s
    join public.menaje_reservas r on r.evento_id = s.evento_id and r.estado in ('borrador', 'confirmado', 'devuelto')
    join public.menaje_reserva_items ri on ri.reserva_id = r.id
    join public.menaje_catalogo m on m.id = ri.menaje_id
    where s.id = p_solicitud_id
    group by m.id, s.evento_id
  )
  select m.id, m.nombre, m.tipo_bodega, m.ubicacion_bodega, m.unidad,
         greatest(p.reservado - p.directo, 0),
         m.embalaje_nombre, m.unidades_por_embalaje,
         ceil(greatest(p.reservado - p.directo, 0)::numeric / greatest(coalesce(m.unidades_por_embalaje, 1), 1))::int,
         a.cantidad_alistada, a.nota, m.stock_total, least(p.directo, p.reservado)
  from pedido p
  join public.menaje_catalogo m on m.id = p.menaje_id
  left join public.bodega_alistamiento a on a.solicitud_id = p_solicitud_id and a.menaje_id = m.id
  where p.reservado - p.directo > 0
    and public.has_any_role('{admin,bodega,comercial,logistica}'::public.user_role[])
  order by m.ubicacion_bodega nulls last, m.nombre;
$$;
revoke execute on function public.fn_alistamiento_detalle(uuid) from public, anon;
grant execute on function public.fn_alistamiento_detalle(uuid) to authenticated;

-- Conteo de regreso con lo esperado (traslados incluidos).
do $mig$
declare v_def text;
begin
  -- fn_registrar_conteo
  select pg_get_functiondef('public.fn_registrar_conteo'::regproc) into v_def;
  if position('fn_regreso_esperado' in v_def) = 0 then
    if position('from public.bodega_remision_items ri' || chr(10) || '  left join lateral' in v_def) = 0
       or position('where ri.remision_id = p_remision_id and ri.cantidad > 0;' in v_def) = 0 then
      raise exception 'fn_registrar_conteo cambió: revisar el reemplazo';
    end if;
    v_def := replace(v_def, 'from public.bodega_remision_items ri' || chr(10) || '  left join lateral',
                            'from public.fn_regreso_esperado(p_remision_id) ri' || chr(10) || '  left join lateral');
    v_def := replace(v_def, 'where ri.remision_id = p_remision_id and ri.cantidad > 0;', 'where ri.cantidad > 0;');
    execute v_def;
  end if;

  -- fn_conteo_detalle
  select pg_get_functiondef('public.fn_conteo_detalle'::regproc) into v_def;
  if position('fn_regreso_esperado' in v_def) = 0 then
    if position('from public.bodega_remision_items ri' in v_def) = 0
       or position('where ri.remision_id = p_remision_id and ri.cantidad > 0' in v_def) = 0 then
      raise exception 'fn_conteo_detalle cambió: revisar el reemplazo';
    end if;
    v_def := replace(v_def, 'from public.bodega_remision_items ri', 'from public.fn_regreso_esperado(p_remision_id) ri');
    v_def := replace(v_def, 'where ri.remision_id = p_remision_id and ri.cantidad > 0', 'where ri.cantidad > 0');
    execute v_def;
  end if;

  -- fn_comparacion_conteos
  select pg_get_functiondef('public.fn_comparacion_conteos'::regproc) into v_def;
  if position('fn_regreso_esperado' in v_def) = 0 then
    if position('from public.bodega_remision_items ri' in v_def) = 0 then
      raise exception 'fn_comparacion_conteos cambió: revisar el reemplazo';
    end if;
    v_def := replace(v_def, 'from public.bodega_remision_items ri',
      'from (select p_remision_id as remision_id, e.menaje_id, e.cantidad from public.fn_regreso_esperado(p_remision_id) e) ri');
    execute v_def;
  end if;

  -- fn_reprogramar_evento: lo prestado afuera no cuenta como disponible
  select pg_get_functiondef('public.fn_reprogramar_evento'::regproc) into v_def;
  if position('mc.fuera_bodega' in v_def) = 0 then
    if position('mc.stock_total' in v_def) = 0 then
      raise exception 'fn_reprogramar_evento cambió: revisar el reemplazo';
    end if;
    execute replace(v_def, 'mc.stock_total', '(mc.stock_total - mc.fuera_bodega)');
  end if;
end
$mig$;
