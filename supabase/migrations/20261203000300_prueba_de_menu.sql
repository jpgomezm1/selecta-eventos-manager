-- Prueba de menú (2026-12-03, pedido del dueño). Opcional: no todos los clientes la tienen.
-- Cuelga de la cotización y de la opción que se prueba; si la cotización ya tiene evento, se ve también ahí.
-- Al programarla se escalan las recetas (1 porción por persona y por plato), se compara contra el
-- stock de Insumos y lo que falta entra a la bandeja de Compras como solicitud de tipo 'prueba_menu'.
-- En la prueba se anotan sabor, presentación y ajustes por plato; los ajustes van a la cotización.

create table if not exists public.pruebas_menu (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references public.cotizaciones(id) on delete cascade,
  cotizacion_version_id uuid not null references public.cotizacion_versiones(id) on delete cascade,
  fecha date not null,
  hora time,
  lugar text,
  personas int not null check (personas > 0),
  estado text not null default 'programada' check (estado in ('programada', 'realizada', 'cancelada')),
  notas text,
  avisos text[] not null default '{}',
  realizada_en timestamptz,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pruebas_menu_cotizacion_idx on public.pruebas_menu (cotizacion_id);
create index if not exists pruebas_menu_fecha_idx on public.pruebas_menu (fecha) where estado <> 'cancelada';

create table if not exists public.prueba_menu_platos (
  id uuid primary key default gen_random_uuid(),
  prueba_id uuid not null references public.pruebas_menu(id) on delete cascade,
  plato_id uuid not null references public.platos_catalogo(id) on delete restrict,
  nombre text not null,
  porciones numeric not null check (porciones > 0),
  notas_sabor text,
  notas_presentacion text,
  ajuste text,
  unique (prueba_id, plato_id)
);

alter table public.pruebas_menu enable row level security;
alter table public.prueba_menu_platos enable row level security;
drop policy if exists "leer pruebas" on public.pruebas_menu;
create policy "leer pruebas" on public.pruebas_menu for select
  using (public.has_any_role('{admin,comercial,produccion,compras,finanzas}'::public.user_role[]));
drop policy if exists "leer platos de prueba" on public.prueba_menu_platos;
create policy "leer platos de prueba" on public.prueba_menu_platos for select
  using (public.has_any_role('{admin,comercial,produccion,compras,finanzas}'::public.user_role[]));
-- Se escribe solo por las funciones de abajo.

-- Solicitudes de compra: pueden venir de una prueba de menú (sin evento todavía).
alter table public.solicitudes_compra alter column evento_id drop not null;
alter table public.solicitudes_compra add column if not exists prueba_menu_id uuid references public.pruebas_menu(id) on delete cascade;
alter table public.solicitudes_compra drop constraint if exists solicitudes_compra_tipo_check;
alter table public.solicitudes_compra add constraint solicitudes_compra_tipo_check check (tipo in ('evento', 'complemento', 'prueba_menu'));
alter table public.solicitudes_compra drop constraint if exists solicitudes_compra_origen_check;
alter table public.solicitudes_compra add constraint solicitudes_compra_origen_check check (evento_id is not null or prueba_menu_id is not null);

-- La bandeja de Compras muestra la prueba como "Prueba de menú · <cotización>" junto a los eventos.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_bandeja_compras()'::regprocedure);
  n := replace(d,
    $a$jsonb_agg(distinct jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento)) as eventos$a$,
    $b$jsonb_agg(distinct case when e.id is not null
                   then jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento)
                   else jsonb_build_object('evento_id', null, 'prueba_menu_id', pm.id, 'cotizacion_id', pm.cotizacion_id,
                                           'evento', 'Prueba de menú · ' || coalesce(co.nombre_cotizacion, ''), 'fecha', pm.fecha) end) as eventos$b$);
  n := replace(n,
    $a$join public.eventos e on e.id = s.evento_id$a$,
    $b$left join public.eventos e on e.id = s.evento_id
    left join public.pruebas_menu pm on pm.id = s.prueba_menu_id
    left join public.cotizaciones co on co.id = pm.cotizacion_id$b$);
  if n = d or position('pruebas_menu' in n) = 0 or position('Prueba de menú' in n) = 0 then
    raise exception 'fn_bandeja_compras: el reemplazo no aplicó';
  end if;
  execute n;
end $$;

-- Núcleo: compara lo que pide la prueba contra el stock libre y deja la solicitud a Compras.
create or replace function public._fn_solicitud_prueba_menu(p_prueba_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  pm record; v_sol record; v_avisos text[] := '{}'; v_sin int; v_stock int; v_falta int;
begin
  select * into pm from public.pruebas_menu where id = p_prueba_id;
  if not found then return null; end if;
  select * into v_sol from public.solicitudes_compra
   where prueba_menu_id = p_prueba_id and estado <> 'cancelada' order by created_at limit 1;

  if pm.estado <> 'programada' then
    if v_sol.id is not null and v_sol.estado = 'pendiente' then
      update public.solicitudes_compra set estado = 'cancelada', notas = 'Prueba de menú cancelada', updated_at = now() where id = v_sol.id;
    end if;
    return null;
  end if;
  -- Si Compras ya empezó a pedir, no se toca lo pedido.
  if v_sol.id is not null and v_sol.estado <> 'pendiente' then
    return v_sol.id;
  end if;

  drop table if exists _nec_prueba;
  create temp table _nec_prueba on commit drop as
  select i.id as ingrediente_id, i.unidad, coalesce(i.costo_por_unidad, 0) as costo_unitario,
         (select ip.proveedor_id from public.ingrediente_proveedores ip where ip.ingrediente_id = i.id and ip.proveedor_id is not null
          order by ip.es_principal desc, ip.created_at limit 1) as proveedor_id,
         round(sum(x.cantidad), 3) as cantidad,
         bool_or(x.sin_porciones) as sin_porciones
  from public.prueba_menu_platos pp
  cross join lateral public.fn_explotar_plato(pp.plato_id, pp.porciones) x
  join public.ingredientes_catalogo i on i.id = x.ingrediente_id
  where pp.prueba_id = p_prueba_id
  group by i.id, i.unidad, i.costo_por_unidad
  having sum(x.cantidad) > 0;

  alter table _nec_prueba add column falta numeric;
  update _nec_prueba set falta = round(greatest(cantidad - public.fn_stock_libre(ingrediente_id), 0), 3);

  select count(*) filter (where sin_porciones), count(*) filter (where falta < cantidad), count(*) filter (where falta > 0)
    into v_sin, v_stock, v_falta from _nec_prueba;
  if not exists (select 1 from _nec_prueba) then
    v_avisos := array_append(v_avisos, 'Los platos de la prueba no tienen receta con insumos'::text);
  end if;
  if v_sin > 0 then
    v_avisos := array_append(v_avisos, format('%s insumo(s) de platos sin porciones por receta: se asume que la receta rinde 1', v_sin));
  end if;
  if v_stock > 0 then
    v_avisos := array_append(v_avisos, format('%s insumo(s) salen total o parcialmente del inventario de cocina', v_stock));
  end if;
  update public.pruebas_menu set avisos = v_avisos, updated_at = now() where id = p_prueba_id;

  if v_falta = 0 then
    if v_sol.id is not null then
      update public.solicitudes_compra set estado = 'cancelada', notas = 'Ya no hace falta: lo cubre el inventario', updated_at = now() where id = v_sol.id;
    end if;
    return null;
  end if;

  if v_sol.id is null then
    insert into public.solicitudes_compra (evento_id, prueba_menu_id, tipo, fecha_requerida, avisos, notas)
    values (null, p_prueba_id, 'prueba_menu', pm.fecha - 1, v_avisos, 'Prueba de menú')
    returning * into v_sol;
  else
    delete from public.solicitud_compra_items where solicitud_id = v_sol.id;
    update public.solicitudes_compra set fecha_requerida = pm.fecha - 1, avisos = v_avisos, updated_at = now() where id = v_sol.id;
  end if;
  insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
  select v_sol.id, ingrediente_id, falta, unidad, costo_unitario, proveedor_id from _nec_prueba where falta > 0;
  return v_sol.id;
end;
$$;
revoke execute on function public._fn_solicitud_prueba_menu(uuid) from public, anon, authenticated;

create or replace function public.fn_programar_prueba_menu(
  p_cotizacion_id uuid, p_version_id uuid, p_fecha date, p_hora time, p_personas int, p_lugar text default null
) returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_id uuid; v_nombre text; v_sol uuid;
begin
  if not public.has_any_role('{admin,comercial,produccion}'::public.user_role[]) then
    raise exception 'Solo Comercial o Producción programan la prueba de menú.' using errcode = '42501';
  end if;
  if coalesce(p_personas, 0) <= 0 then
    raise exception 'Indica cuántas personas van a probar.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.cotizacion_versiones where id = p_version_id and cotizacion_id = p_cotizacion_id) then
    raise exception 'Esa opción no es de esta cotización.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.cotizacion_platos where cotizacion_version_id = p_version_id) then
    raise exception 'La opción no tiene platos para probar.' using errcode = '22023';
  end if;

  insert into public.pruebas_menu (cotizacion_id, cotizacion_version_id, fecha, hora, lugar, personas)
  values (p_cotizacion_id, p_version_id, p_fecha, p_hora, nullif(trim(p_lugar), ''), p_personas)
  returning id into v_id;
  insert into public.prueba_menu_platos (prueba_id, plato_id, nombre, porciones)
  select v_id, cp.plato_id, pc.nombre, p_personas
  from (select distinct plato_id from public.cotizacion_platos where cotizacion_version_id = p_version_id) cp
  join public.platos_catalogo pc on pc.id = cp.plato_id;

  v_sol := public._fn_solicitud_prueba_menu(v_id);

  select nombre_cotizacion into v_nombre from public.cotizaciones where id = p_cotizacion_id;
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, 'Prueba de menú programada',
         format('%s · %s%s · %s personas', v_nombre, to_char(p_fecha, 'DD/MM'), coalesce(' ' || to_char(p_hora, 'HH24:MI'), ''), p_personas),
         '/cotizaciones/' || p_cotizacion_id
  from public.user_roles ur where ur.role = 'produccion' and ur.user_id is distinct from auth.uid();
  if v_sol is not null then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Compra para prueba de menú',
           format('%s · se necesita para el %s', v_nombre, to_char(p_fecha - 1, 'DD/MM')),
           '/compras'
    from public.user_roles ur where ur.role = 'compras';
  end if;
  return v_id;
end;
$$;
revoke execute on function public.fn_programar_prueba_menu(uuid, uuid, date, time, int, text) from public, anon;
grant execute on function public.fn_programar_prueba_menu(uuid, uuid, date, time, int, text) to authenticated;

create or replace function public.fn_actualizar_prueba_menu(
  p_id uuid, p_fecha date, p_hora time, p_personas int, p_lugar text default null
) returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.has_any_role('{admin,comercial,produccion}'::public.user_role[]) then
    raise exception 'Solo Comercial o Producción cambian la prueba de menú.' using errcode = '42501';
  end if;
  if coalesce(p_personas, 0) <= 0 then
    raise exception 'Indica cuántas personas van a probar.' using errcode = '22023';
  end if;
  update public.pruebas_menu set fecha = p_fecha, hora = p_hora, personas = p_personas,
         lugar = nullif(trim(p_lugar), ''), updated_at = now()
   where id = p_id and estado = 'programada';
  if not found then
    raise exception 'Solo se cambia una prueba programada.' using errcode = '22023';
  end if;
  update public.prueba_menu_platos set porciones = p_personas where prueba_id = p_id;
  perform public._fn_solicitud_prueba_menu(p_id);
end;
$$;
revoke execute on function public.fn_actualizar_prueba_menu(uuid, date, time, int, text) from public, anon;
grant execute on function public.fn_actualizar_prueba_menu(uuid, date, time, int, text) to authenticated;

create or replace function public.fn_cancelar_prueba_menu(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.has_any_role('{admin,comercial,produccion}'::public.user_role[]) then
    raise exception 'Solo Comercial o Producción cancelan la prueba de menú.' using errcode = '42501';
  end if;
  update public.pruebas_menu set estado = 'cancelada', updated_at = now() where id = p_id and estado = 'programada';
  if not found then
    raise exception 'Solo se cancela una prueba programada.' using errcode = '22023';
  end if;
  perform public._fn_solicitud_prueba_menu(p_id);
end;
$$;
revoke execute on function public.fn_cancelar_prueba_menu(uuid) from public, anon;
grant execute on function public.fn_cancelar_prueba_menu(uuid) to authenticated;

-- Apuntes de la prueba: generales y por plato (sabor, presentación, ajuste). p_realizada la da por hecha.
create or replace function public.fn_guardar_apuntes_prueba_menu(p_id uuid, p_notas text, p_platos jsonb, p_realizada boolean)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare r jsonb; v_estado text;
begin
  if not public.has_any_role('{admin,comercial,produccion}'::public.user_role[]) then
    raise exception 'Solo Comercial o Producción anotan la prueba de menú.' using errcode = '42501';
  end if;
  select estado into v_estado from public.pruebas_menu where id = p_id for update;
  if v_estado is null then raise exception 'Prueba no encontrada.' using errcode = 'P0002'; end if;
  if v_estado = 'cancelada' then raise exception 'La prueba está cancelada.' using errcode = '22023'; end if;

  update public.pruebas_menu
     set notas = nullif(trim(p_notas), ''),
         estado = case when p_realizada then 'realizada' else estado end,
         realizada_en = case when p_realizada and realizada_en is null then now() else realizada_en end,
         updated_at = now()
   where id = p_id;
  for r in select * from jsonb_array_elements(coalesce(p_platos, '[]'::jsonb)) loop
    update public.prueba_menu_platos
       set notas_sabor = nullif(trim(r->>'notas_sabor'), ''),
           notas_presentacion = nullif(trim(r->>'notas_presentacion'), ''),
           ajuste = nullif(trim(r->>'ajuste'), '')
     where id = (r->>'id')::uuid and prueba_id = p_id;
  end loop;
end;
$$;
revoke execute on function public.fn_guardar_apuntes_prueba_menu(uuid, text, jsonb, boolean) from public, anon;
grant execute on function public.fn_guardar_apuntes_prueba_menu(uuid, text, jsonb, boolean) to authenticated;

-- Lectura: por cotización o por rango de fechas (Producción). Trae platos, evento y lo que se pidió a Compras.
create or replace function public.fn_pruebas_menu(p_cotizacion_id uuid default null, p_desde date default null, p_hasta date default null)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_agg(x order by x->>'fecha', x->>'hora'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', pm.id, 'cotizacion_id', pm.cotizacion_id, 'cotizacion', co.nombre_cotizacion,
      'version_id', pm.cotizacion_version_id, 'opcion', v.nombre_opcion, 'opcion_definitiva', coalesce(v.is_definitiva, false),
      'evento_id', (select e.id from public.eventos e join public.cotizacion_versiones v2 on v2.id = e.cotizacion_version_id
                    where v2.cotizacion_id = pm.cotizacion_id and e.estado <> 'cancelado' limit 1),
      'fecha', pm.fecha, 'hora', to_char(pm.hora, 'HH24:MI'), 'lugar', pm.lugar, 'personas', pm.personas,
      'estado', pm.estado, 'notas', pm.notas, 'avisos', to_jsonb(pm.avisos), 'realizada_en', pm.realizada_en,
      'platos', (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', pp.id, 'plato_id', pp.plato_id, 'nombre', pp.nombre, 'porciones', pp.porciones,
                    'notas_sabor', pp.notas_sabor, 'notas_presentacion', pp.notas_presentacion, 'ajuste', pp.ajuste) order by pp.nombre), '[]'::jsonb)
                 from public.prueba_menu_platos pp where pp.prueba_id = pm.id),
      'compra', (select jsonb_build_object('id', s.id, 'estado', s.estado, 'fecha_requerida', s.fecha_requerida,
                    'items', (select coalesce(jsonb_agg(jsonb_build_object('insumo', i.nombre, 'cantidad', it.cantidad, 'unidad', it.unidad) order by i.nombre), '[]'::jsonb)
                              from public.solicitud_compra_items it join public.ingredientes_catalogo i on i.id = it.ingrediente_id
                              where it.solicitud_id = s.id))
                 from public.solicitudes_compra s where s.prueba_menu_id = pm.id and s.estado <> 'cancelada'
                 order by s.created_at limit 1)
    ) as x
    from public.pruebas_menu pm
    join public.cotizaciones co on co.id = pm.cotizacion_id
    left join public.cotizacion_versiones v on v.id = pm.cotizacion_version_id
    where public.has_any_role('{admin,comercial,produccion,compras,finanzas}'::public.user_role[])
      and (p_cotizacion_id is null or pm.cotizacion_id = p_cotizacion_id)
      and (p_desde is null or pm.fecha >= p_desde)
      and (p_hasta is null or pm.fecha <= p_hasta)
      and (p_cotizacion_id is not null or pm.estado <> 'cancelada')
  ) t;
$$;
revoke execute on function public.fn_pruebas_menu(uuid, date, date) from public, anon;
grant execute on function public.fn_pruebas_menu(uuid, date, date) to authenticated;
