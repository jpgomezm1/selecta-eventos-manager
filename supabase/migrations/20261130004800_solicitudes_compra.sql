-- F2.2.2 · Solicitudes de compra desde el evento. Reemplazan la "orden de compra por
-- evento": al congelar el evento se genera la solicitud con lo que piden sus platos, con
-- fecha requerida = inicio de producción − 1 día. Si después cambian los platos (cambio
-- tardío aprobado), la solicitud pendiente se recalcula; si ya se está comprando, sale una
-- solicitud complementaria con lo que falta. Compras las consolida en su bandeja (F2.2.4).

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'produccion_dias_antes', '2'::jsonb, 'global', 'Eventos',
       'Días antes del evento en que empieza la producción en cocina (las compras se piden para el día anterior)', 'días', '2'::jsonb
where not exists (select 1 from public.parametros where clave = 'produccion_dias_antes' and alcance = 'global');

create table if not exists public.solicitudes_compra (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  tipo text not null default 'evento' check (tipo in ('evento', 'complemento')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_compra', 'atendida', 'cancelada')),
  fecha_requerida date not null,
  avisos text[] not null default '{}',
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists solicitudes_compra_evento_idx on public.solicitudes_compra (evento_id);
create index if not exists solicitudes_compra_estado_idx on public.solicitudes_compra (estado, fecha_requerida);
alter table public.solicitudes_compra enable row level security;
create policy leer on public.solicitudes_compra for select
  using (public.has_any_role('{admin,compras,produccion,comercial,finanzas,operaciones}'::public.user_role[]));

-- proveedor_id sin FK a propósito: con FK esta tabla sería un segundo puente
-- ingredientes ↔ proveedores (además de ingrediente_proveedores) y volvería ambiguos embeds.
create table if not exists public.solicitud_compra_items (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references public.solicitudes_compra(id) on delete cascade,
  ingrediente_id uuid not null references public.ingredientes_catalogo(id) on delete restrict,
  cantidad numeric not null check (cantidad > 0),
  unidad text,
  costo_unitario numeric not null default 0,
  proveedor_id uuid,
  unique (solicitud_id, ingrediente_id)
);
alter table public.solicitud_compra_items enable row level security;
create policy leer on public.solicitud_compra_items for select
  using (public.has_any_role('{admin,compras,produccion,comercial,finanzas,operaciones}'::public.user_role[]));

-- Insumos que piden los platos del evento (cantidad de la receta ÷ porciones de la receta ×
-- platos). Sin porciones cargadas se asume que la receta rinde 1 (como la orden anterior).
create or replace function public.fn_necesidades_evento(p_evento_id uuid)
returns table (ingrediente_id uuid, nombre text, unidad text, cantidad numeric, costo_unitario numeric, proveedor_id uuid, platos_sin_porciones bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with req as (
    select rp.plato_id, sum(rp.cantidad) as platos
    from public.evento_requerimiento_platos rp where rp.evento_id = p_evento_id group by rp.plato_id
  ), lineas as (
    select pi.ingrediente_id, pi.cantidad / coalesce(nullif(pc.porciones_receta, 0), 1) * r.platos as cant,
           (pc.porciones_receta is null or pc.porciones_receta = 0) as sin_porciones, pc.id as plato_id
    from req r
    join public.plato_ingredientes pi on pi.plato_id = r.plato_id
    join public.platos_catalogo pc on pc.id = r.plato_id
  )
  select i.id, i.nombre, i.unidad, round(sum(l.cant), 3), coalesce(i.costo_por_unidad, 0),
         (select ip.proveedor_id from public.ingrediente_proveedores ip where ip.ingrediente_id = i.id and ip.proveedor_id is not null
          order by ip.es_principal desc, ip.created_at limit 1),
         count(distinct l.plato_id) filter (where l.sin_porciones)
  from lineas l join public.ingredientes_catalogo i on i.id = l.ingrediente_id
  group by i.id, i.nombre, i.unidad, i.costo_por_unidad
  having sum(l.cant) > 0;
$$;
revoke execute on function public.fn_necesidades_evento(uuid) from public, anon;
grant execute on function public.fn_necesidades_evento(uuid) to authenticated;

create or replace function public.fn_asegurar_solicitud_compra(p_evento_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ev record; v_fecha date; v_dias int := coalesce((public.get_parametro('produccion_dias_antes', '{}'::jsonb))::int, 2);
  v_principal record; v_comp uuid; v_avisos text[] := '{}'; v_sin int;
begin
  select * into ev from public.eventos where id = p_evento_id;
  if not found or ev.estado = 'cancelado' then return null; end if;
  v_fecha := ev.fecha_evento - v_dias - 1;

  drop table if exists _nec;
  create temp table _nec on commit drop as select * from public.fn_necesidades_evento(p_evento_id);
  select coalesce(max(platos_sin_porciones), 0) into v_sin from _nec;
  if v_sin > 0 then
    v_avisos := array_append(v_avisos, format('%s plato(s) sin porciones por receta: se asume que la receta rinde 1', v_sin));
  end if;
  if not exists (select 1 from public.evento_requerimiento_platos where evento_id = p_evento_id) then
    v_avisos := array_append(v_avisos, 'El evento no tiene platos cargados'::text);
  end if;

  select * into v_principal from public.solicitudes_compra
  where evento_id = p_evento_id and tipo = 'evento' and estado <> 'cancelada' order by created_at limit 1;

  if v_principal.id is null then
    insert into public.solicitudes_compra (evento_id, tipo, fecha_requerida, avisos) values (p_evento_id, 'evento', v_fecha, v_avisos)
    returning * into v_principal;
    insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
    select v_principal.id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id from _nec;
    return v_principal.id;
  end if;

  -- La principal todavía no se compra y no hay complementos: se recalcula entera.
  if v_principal.estado = 'pendiente'
     and not exists (select 1 from public.solicitudes_compra where evento_id = p_evento_id and tipo = 'complemento' and estado <> 'cancelada') then
    delete from public.solicitud_compra_items where solicitud_id = v_principal.id;
    insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
    select v_principal.id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id from _nec;
    update public.solicitudes_compra set fecha_requerida = v_fecha, avisos = v_avisos, updated_at = now() where id = v_principal.id;
    return v_principal.id;
  end if;

  -- Ya se está comprando: lo que falta va en un complemento pendiente (uno solo, se recalcula).
  update public.solicitudes_compra set fecha_requerida = v_fecha, updated_at = now()
  where evento_id = p_evento_id and estado in ('pendiente', 'en_compra');
  select id into v_comp from public.solicitudes_compra
  where evento_id = p_evento_id and tipo = 'complemento' and estado = 'pendiente' order by created_at limit 1;

  drop table if exists _falta;
  create temp table _falta on commit drop as
  select n.ingrediente_id, n.unidad, n.costo_unitario, n.proveedor_id,
         n.cantidad - coalesce((select sum(it.cantidad) from public.solicitud_compra_items it
                                join public.solicitudes_compra s on s.id = it.solicitud_id
                                where s.evento_id = p_evento_id and s.estado <> 'cancelada' and s.id is distinct from v_comp
                                  and it.ingrediente_id = n.ingrediente_id), 0) as falta
  from _nec n;

  if exists (select 1 from _falta where falta > 0) then
    if v_comp is null then
      insert into public.solicitudes_compra (evento_id, tipo, fecha_requerida, avisos, notas)
      values (p_evento_id, 'complemento', v_fecha, v_avisos, 'Lo que faltó por cambios después de empezar la compra')
      returning id into v_comp;
    else
      delete from public.solicitud_compra_items where solicitud_id = v_comp;
      update public.solicitudes_compra set avisos = v_avisos, updated_at = now() where id = v_comp;
    end if;
    insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
    select v_comp, ingrediente_id, round(falta, 3), unidad, costo_unitario, proveedor_id from _falta where falta > 0;
  elsif v_comp is not null then
    update public.solicitudes_compra set estado = 'cancelada', notas = 'Ya no hace falta: los platos volvieron a lo comprado', updated_at = now() where id = v_comp;
  end if;
  return coalesce(v_comp, v_principal.id);
end;
$$;
revoke execute on function public.fn_asegurar_solicitud_compra(uuid) from public, anon, authenticated;

-- Generar antes del congelamiento (compra anticipada).
create or replace function public.fn_generar_solicitud_compra(p_evento_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,compras,produccion,comercial}'::public.user_role[]) then
    raise exception 'Solo compras, producción o comercial generan la solicitud.' using errcode = '42501';
  end if;
  return public.fn_asegurar_solicitud_compra(p_evento_id);
end;
$$;
revoke execute on function public.fn_generar_solicitud_compra(uuid) from public, anon;
grant execute on function public.fn_generar_solicitud_compra(uuid) to authenticated;

create or replace function public.fn_estado_solicitud_compra(p_id uuid, p_estado text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare s record;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras cambia el estado de la solicitud.' using errcode = '42501';
  end if;
  select * into s from public.solicitudes_compra where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if not (
    (s.estado = 'pendiente' and p_estado in ('en_compra', 'cancelada')) or
    (s.estado = 'en_compra' and p_estado in ('atendida', 'pendiente')) or
    (s.estado = 'atendida' and p_estado = 'en_compra')
  ) then
    raise exception 'No se puede pasar de % a %.', s.estado, p_estado;
  end if;
  update public.solicitudes_compra set estado = p_estado, updated_at = now() where id = p_id;
end;
$$;
revoke execute on function public.fn_estado_solicitud_compra(uuid, text) from public, anon;
grant execute on function public.fn_estado_solicitud_compra(uuid, text) to authenticated;

-- Disparadores: al congelar (o mover la fecha ya congelado) y al cambiar los platos.
create or replace function public.trg_evento_solicitud_compra()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.estado = 'congelado' and (old.estado is distinct from 'congelado' or old.fecha_evento is distinct from new.fecha_evento) then
    perform public.fn_asegurar_solicitud_compra(new.id);
  elsif new.estado = 'en_ejecucion' and old.fecha_evento is distinct from new.fecha_evento then
    perform public.fn_asegurar_solicitud_compra(new.id);
  elsif new.estado = 'cancelado' and old.estado is distinct from 'cancelado' then
    update public.solicitudes_compra set estado = 'cancelada', notas = 'Evento cancelado', updated_at = now()
    where evento_id = new.id and estado = 'pendiente';
  end if;
  return new;
end;
$$;
drop trigger if exists evento_solicitud_compra on public.eventos;
create trigger evento_solicitud_compra after update of estado, fecha_evento on public.eventos
  for each row execute function public.trg_evento_solicitud_compra();

create or replace function public.trg_platos_solicitud_compra()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_evento uuid := coalesce(new.evento_id, old.evento_id);
begin
  if exists (select 1 from public.eventos where id = v_evento and estado in ('congelado', 'en_ejecucion'))
     or exists (select 1 from public.solicitudes_compra where evento_id = v_evento and estado <> 'cancelada') then
    perform public.fn_asegurar_solicitud_compra(v_evento);
  end if;
  return null;
end;
$$;
drop trigger if exists platos_solicitud_compra on public.evento_requerimiento_platos;
create trigger platos_solicitud_compra after insert or update or delete on public.evento_requerimiento_platos
  for each row execute function public.trg_platos_solicitud_compra();

-- Lectura para el evento (y la bandeja de F2.2.4).
create or replace function public.fn_solicitudes_compra_evento(p_evento_id uuid)
returns table (id uuid, tipo text, estado text, fecha_requerida date, avisos text[], notas text, created_at timestamptz,
               items jsonb, total numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.tipo, s.estado, s.fecha_requerida, s.avisos, s.notas, s.created_at,
         coalesce((select jsonb_agg(jsonb_build_object('id', it.id, 'ingrediente_id', it.ingrediente_id, 'nombre', i.nombre, 'unidad', coalesce(it.unidad, i.unidad),
                                                       'cantidad', it.cantidad, 'costo_unitario', it.costo_unitario, 'proveedor', p.nombre) order by p.nombre nulls last, i.nombre)
                   from public.solicitud_compra_items it
                   join public.ingredientes_catalogo i on i.id = it.ingrediente_id
                   left join public.proveedores p on p.id = it.proveedor_id
                   where it.solicitud_id = s.id), '[]'::jsonb),
         (select coalesce(sum(it.cantidad * it.costo_unitario), 0) from public.solicitud_compra_items it where it.solicitud_id = s.id)
  from public.solicitudes_compra s
  where s.evento_id = p_evento_id
    and public.has_any_role('{admin,compras,produccion,comercial,finanzas,operaciones}'::public.user_role[])
  order by s.created_at;
$$;
revoke execute on function public.fn_solicitudes_compra_evento(uuid) from public, anon;
grant execute on function public.fn_solicitudes_compra_evento(uuid) to authenticated;

-- Eventos ya congelados o en ejecución: generar.
do $$ declare r record; begin
  for r in select id from public.eventos where estado in ('congelado', 'en_ejecucion') loop
    perform public.fn_asegurar_solicitud_compra(r.id);
  end loop;
end $$;

-- Estado de compras por evento para el checklist: "atendida" si todas las solicitudes vigentes
-- están atendidas; si no, el estado más atrasado (pendiente < en_compra).
create or replace function public.fn_estado_compras_eventos(p_eventos uuid[])
returns table (evento_id uuid, estado text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.evento_id,
         case when bool_and(s.estado = 'atendida') then 'atendida'
              when bool_or(s.estado = 'pendiente') then 'pendiente'
              else 'en_compra' end
  from public.solicitudes_compra s
  where s.evento_id = any(p_eventos) and s.estado <> 'cancelada' and auth.uid() is not null
  group by s.evento_id;
$$;
revoke execute on function public.fn_estado_compras_eventos(uuid[]) from public, anon;
grant execute on function public.fn_estado_compras_eventos(uuid[]) to authenticated;
