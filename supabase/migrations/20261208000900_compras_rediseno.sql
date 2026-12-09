-- Recorrido por roles · rediseño de Compras (R4: #28, #30, #31, #32, #33, #43).
--
-- #28 Ventana: la bandeja ya no junta en un pedido lo que se necesita en semanas distintas. Un renglón está "para pedir
--     ahora" si su fecha requerida cae dentro de compras_horizonte_dias (7) más los días de entrega del proveedor;
--     lo demás sale como "más adelante" y no entra al pedido salvo que compras lo pida a propósito.
-- #30 Sin proveedor: la pantalla de Compras ya no los muestra (van a Insumos → Sin proveedor). La función los sigue
--     devolviendo para esa sección.
-- #31 Varios proveedores: cada renglón trae los proveedores alternos del insumo y se cambia con fn_cambiar_proveedor_linea.
-- #32 Merma: compras no la escribe. Tenor inicial por tipo de insumo (supuesto de JP: ajustarlos con datos reales);
--     merma_origen dice si es tenor, medida o puesta a mano.
-- #33 Origen: fn_origen_insumo_compra dice para qué evento(s) y qué receta(s) se pide un insumo.
-- #43 Compra general (reposición, insumos generales): solicitud tipo 'general' sin evento.
-- Además: fn_registrar_recepcion fallaba con renglones sin evento (prueba de menú, y ahora compra general) porque
-- compra_costo_eventos.evento_id es obligatorio: esos renglones quedan en inventario sin costo de evento.

-- ── Parámetro del horizonte ───────────────────────────────────────────────────────────────────────────────────────
insert into public.parametros (clave, valor, valor_por_defecto, area, unidad, descripcion)
select 'compras_horizonte_dias', '7'::jsonb, '7'::jsonb, 'compras', 'días', 'Compras: se pide ahora lo que se necesita dentro de estos días más la entrega del proveedor'
where not exists (select 1 from public.parametros where clave = 'compras_horizonte_dias');

-- ── #32 Tenores de merma ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.ingredientes_catalogo add column if not exists merma_origen text not null default 'tenor';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ingredientes_merma_origen_check') then
    alter table public.ingredientes_catalogo add constraint ingredientes_merma_origen_check check (merma_origen in ('tenor', 'medida', 'manual'));
  end if;
end $$;

create or replace function public._fn_tenor_merma(p_nombre text)
returns numeric language sql immutable set search_path = public, pg_temp as $$
  -- Supuesto (2026-12-08): pérdida típica al limpiar/pelar/porcionar en cocina; se ajusta con lo que mida producción.
  -- Lo procesado (pulpas, polvos, caldos, salsas, embutidos, congelados, pelados) no lleva tenor.
  select case
    when n ~ '(pulpa|polvo|aceite|caldo|condimento|chip|croqueta|pasta de|escama|crocante|carameliz|base |pastelito|jam[oó]n|vino|zumo|deshidratad|bocadillo|salsa|leche de|arroz de|seco|preparaci|francesa|r[uú]stica|ripio|hamburguesa|molid|pulled|chorizo|tocino|limonaria|trestela|pelad|filete|baby|cherry|at[uú]n)' then 0
    when n ~ '\m(piña|pina|mel[oó]n|sand[ií]a|papaya|patilla)\M' then 40
    when n ~ '\m(aguacate|mango|maracuy[aá]|granadilla|coco)\M' then 30
    when n ~ '\m(camarones|camar[oó]n|langostinos?|pulpo|calamar)' then 20
    when n ~ '\m(lechuga|cilantro|perejil|albahaca|espinaca|r[uú]gula|arugula|hierbabuena|menta|ceboll[ií]n|apio|kale|romero|tomillo|eneldo)' then 20
    when n ~ '\m(papa|yuca|pl[aá]tano|ahuyama|zanahoria|remolacha|cebolla|ajo|jengibre|batata|zucchini|calabac[ií]n|berenjena|br[oó]coli|coliflor|piment[oó]n|pepino|champi[nñ]ones|repollo|tomate)\M' then 15
    when n ~ '\m(pollo|gallina|pavo|pato)\M' then 15
    when n ~ '\m(res|lomo|cerdo|costilla|punta de anca|cordero|pierna|solomito|solomo|posta|cañ[oó]n)\M' then 10
    when n ~ '\m(pescado|salm[oó]n|tilapia|robalo|corvina|trucha)\M' then 8
    when n ~ '\m(fresas?|mora|uvas?|banano|manzana|pera|naranja|lim[oó]n|mandarina|kiwi|frambuesas?|ar[aá]ndanos?|lulo|guayaba|durazno|uchuva)\M' then 10
    else 0 end
  from (select lower(coalesce(p_nombre, '')) as n) x;
$$;
revoke execute on function public._fn_tenor_merma(text) from public, anon;

update public.ingredientes_catalogo
   set merma_pct = public._fn_tenor_merma(nombre), merma_origen = 'tenor'
 where coalesce(merma_pct, 0) = 0 and receta_id is null and public._fn_tenor_merma(nombre) > 0;

-- Quien ajuste la merma a mano la deja marcada como manual (no la pisa un tenor futuro).
create or replace function public.tg_merma_manual()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.merma_pct is distinct from old.merma_pct and new.merma_origen is not distinct from old.merma_origen then
    new.merma_origen := 'manual';
  end if;
  return new;
end $$;
drop trigger if exists tg_merma_manual on public.ingredientes_catalogo;
create trigger tg_merma_manual before update of merma_pct on public.ingredientes_catalogo
  for each row execute function public.tg_merma_manual();

-- ── #43 Compra general ────────────────────────────────────────────────────────────────────────────────────────────
alter table public.solicitudes_compra drop constraint if exists solicitudes_compra_tipo_check;
alter table public.solicitudes_compra add constraint solicitudes_compra_tipo_check
  check (tipo in ('evento', 'complemento', 'prueba_menu', 'general'));
alter table public.solicitudes_compra drop constraint if exists solicitudes_compra_origen_check;
alter table public.solicitudes_compra add constraint solicitudes_compra_origen_check
  check (evento_id is not null or prueba_menu_id is not null or tipo = 'general');

create or replace function public.fn_crear_compra_general(p_items jsonb, p_fecha date, p_notas text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; n int;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras registra compras generales.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un insumo.' using errcode = '22023';
  end if;
  insert into public.solicitudes_compra (tipo, estado, fecha_requerida, notas)
  values ('general', 'pendiente', coalesce(p_fecha, (now() at time zone 'America/Bogota')::date), nullif(trim(p_notas), ''))
  returning id into v_id;
  insert into public.solicitud_compra_items (solicitud_id, ingrediente_id, cantidad, unidad, costo_unitario, proveedor_id)
  select v_id, i.id, sum(x.cantidad), i.unidad, coalesce(i.costo_por_unidad, 0),
         (select ip.proveedor_id from public.ingrediente_proveedores ip where ip.ingrediente_id = i.id
          order by ip.es_principal desc, ip.created_at desc limit 1)
  from jsonb_to_recordset(p_items) as x(ingrediente_id uuid, cantidad numeric)
  join public.ingredientes_catalogo i on i.id = x.ingrediente_id
  where x.cantidad > 0
  group by i.id, i.unidad, i.costo_por_unidad;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Las cantidades deben ser mayores que cero.' using errcode = '22023'; end if;
  return v_id;
end $$;
revoke execute on function public.fn_crear_compra_general(jsonb, date, text) from public, anon;
grant execute on function public.fn_crear_compra_general(jsonb, date, text) to authenticated;

-- ── #28 Ventana ───────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public._fn_compra_es_ahora(p_fecha date, p_dias_entrega int)
returns boolean language sql stable set search_path = public, pg_temp as $$
  select p_fecha <= (now() at time zone 'America/Bogota')::date
                    + coalesce((public.get_parametro('compras_horizonte_dias'))::int, 7) + coalesce(p_dias_entrega, 0);
$$;
revoke execute on function public._fn_compra_es_ahora(date, int) from public, anon;

-- ── Bandeja ───────────────────────────────────────────────────────────────────────────────────────────────────────
drop function if exists public.fn_bandeja_compras();
create function public.fn_bandeja_compras()
 returns table(proveedor_id uuid, proveedor text, canal_pedido text, dias_entrega integer, ingrediente_id uuid, insumo text,
               unidad text, necesidad numeric, merma_pct numeric, cantidad numeric, presentacion_cantidad numeric,
               presentacion_unidad text, factor numeric, paquetes numeric, cantidad_pedida numeric, precio_presentacion numeric,
               costo_estimado numeric, fecha_requerida date, eventos jsonb, ventana text, merma_origen text, alternos jsonb)
 language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  with lin as (
    select it.ingrediente_id, it.proveedor_id, it.cantidad, s.fecha_requerida,
           case when public._fn_compra_es_ahora(s.fecha_requerida, pr.dias_entrega) then 'ahora' else 'despues' end as ventana,
           case when e.id is not null
                then jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento)
                when s.tipo = 'general'
                then jsonb_build_object('evento_id', null, 'solicitud_id', s.id, 'evento', 'Compra general' || coalesce(' · ' || s.notas, ''), 'fecha', s.fecha_requerida)
                else jsonb_build_object('evento_id', null, 'prueba_menu_id', pm.id, 'cotizacion_id', pm.cotizacion_id,
                                        'evento', 'Prueba de menú · ' || coalesce(co.nombre_cotizacion, ''), 'fecha', pm.fecha) end as origen
    from public.solicitud_compra_items it
    join public.solicitudes_compra s on s.id = it.solicitud_id
    left join public.proveedores pr on pr.id = it.proveedor_id
    left join public.eventos e on e.id = s.evento_id
    left join public.pruebas_menu pm on pm.id = s.prueba_menu_id
    left join public.cotizaciones co on co.id = pm.cotizacion_id
    where it.pedido_id is null and s.estado in ('pendiente', 'en_compra')
  ), pend as (
    select ingrediente_id, proveedor_id, ventana, sum(cantidad) as necesidad, min(fecha_requerida) as fecha_requerida,
           jsonb_agg(distinct origen) as eventos
    from lin group by ingrediente_id, proveedor_id, ventana
  ), base as (
    select p.*, i.nombre, i.unidad, i.merma_pct, i.merma_origen, i.costo_por_unidad,
           round(p.necesidad / (1 - i.merma_pct / 100), 3) as cantidad,
           (select ip from public.ingrediente_proveedores ip
            where ip.ingrediente_id = p.ingrediente_id and ip.proveedor_id is not distinct from p.proveedor_id and ip.presentacion_cantidad > 0
            order by ip.es_principal desc, ip.created_at desc limit 1) as pres
    from pend p join public.ingredientes_catalogo i on i.id = p.ingrediente_id
  ), calc as (
    select b.*, (b.pres).presentacion_cantidad as pc, (b.pres).presentacion_unidad as pu, (b.pres).precio_presentacion as pp,
           public.fn_factor_unidad((b.pres).presentacion_unidad, b.unidad) as f
    from base b
  )
  select c.proveedor_id, pr.nombre, pr.canal_pedido, pr.dias_entrega,
         c.ingrediente_id, c.nombre, c.unidad, c.necesidad, c.merma_pct, c.cantidad,
         c.pc, c.pu, c.f,
         case when c.pc is not null then ceil(c.cantidad / (c.pc * c.f)) end,
         case when c.pc is not null then ceil(c.cantidad / (c.pc * c.f)) * c.pc * c.f else c.cantidad end,
         c.pp,
         round(case when c.pc is not null then ceil(c.cantidad / (c.pc * c.f)) * coalesce(c.pp, 0) else c.cantidad * coalesce(c.costo_por_unidad, 0) end),
         c.fecha_requerida, c.eventos, c.ventana, c.merma_origen,
         coalesce((select jsonb_agg(jsonb_build_object('proveedor_id', ip.proveedor_id, 'proveedor', p2.nombre,
                                                       'precio_presentacion', ip.precio_presentacion,
                                                       'presentacion_cantidad', ip.presentacion_cantidad,
                                                       'presentacion_unidad', ip.presentacion_unidad,
                                                       'es_principal', ip.es_principal)
                            order by ip.es_principal desc, p2.nombre)
                   from public.ingrediente_proveedores ip join public.proveedores p2 on p2.id = ip.proveedor_id
                   where ip.ingrediente_id = c.ingrediente_id and p2.activo), '[]'::jsonb)
  from calc c left join public.proveedores pr on pr.id = c.proveedor_id
  where public.has_any_role_ver('{admin,compras,produccion,finanzas}'::public.user_role[])
  order by pr.nombre nulls first, c.ventana, c.nombre;
$function$;
revoke execute on function public.fn_bandeja_compras() from public, anon;
grant execute on function public.fn_bandeja_compras() to authenticated;

drop function if exists public.fn_generar_pedidos_compra(uuid[]);
create function public.fn_generar_pedidos_compra(p_proveedores uuid[], p_incluir_despues boolean default false)
 returns integer language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare r record; v_pedido uuid; v_n int := 0;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras genera pedidos.' using errcode = '42501';
  end if;
  drop table if exists _bandeja;
  create temp table _bandeja on commit drop as
  select * from public.fn_bandeja_compras() b
  where b.proveedor_id is not null and (p_proveedores is null or b.proveedor_id = any(p_proveedores))
    and (p_incluir_despues or b.ventana = 'ahora');
  -- Un mismo insumo puede venir en dos renglones (ahora y más adelante) si se piden juntos: se suman.
  for r in select proveedor_id, min(fecha_requerida) fecha from _bandeja group by proveedor_id loop
    insert into public.pedidos_compra (proveedor_id, fecha_requerida) values (r.proveedor_id, r.fecha) returning id into v_pedido;
    insert into public.pedido_compra_items (pedido_id, ingrediente_id, cantidad_necesaria, presentacion_cantidad, presentacion_unidad, factor,
                                            paquetes, cantidad_pedida, precio_presentacion, costo_estimado)
    select v_pedido, ingrediente_id, sum(cantidad), max(presentacion_cantidad), max(presentacion_unidad), max(factor),
           case when max(presentacion_cantidad) is not null then ceil(sum(cantidad) / (max(presentacion_cantidad) * max(factor))) end,
           case when max(presentacion_cantidad) is not null then ceil(sum(cantidad) / (max(presentacion_cantidad) * max(factor))) * max(presentacion_cantidad) * max(factor) else sum(cantidad) end,
           max(precio_presentacion), sum(costo_estimado)
    from _bandeja where proveedor_id = r.proveedor_id
    group by ingrediente_id;
    update public.solicitud_compra_items it set pedido_id = v_pedido
    from public.solicitudes_compra s, public.proveedores pr
    where s.id = it.solicitud_id and pr.id = it.proveedor_id and it.pedido_id is null and it.proveedor_id = r.proveedor_id
      and s.estado in ('pendiente', 'en_compra')
      and (p_incluir_despues or public._fn_compra_es_ahora(s.fecha_requerida, pr.dias_entrega))
      and it.ingrediente_id in (select ingrediente_id from _bandeja where proveedor_id = r.proveedor_id);
    v_n := v_n + 1;
  end loop;

  update public.solicitudes_compra s set estado = 'en_compra', updated_at = now()
  where s.estado = 'pendiente' and exists (select 1 from public.solicitud_compra_items it where it.solicitud_id = s.id and it.pedido_id is not null);
  return v_n;
end;
$function$;
revoke execute on function public.fn_generar_pedidos_compra(uuid[], boolean) from public, anon;
grant execute on function public.fn_generar_pedidos_compra(uuid[], boolean) to authenticated;

-- ── #31 Cambiar el proveedor de un renglón ────────────────────────────────────────────────────────────────────────
create or replace function public.fn_cambiar_proveedor_linea(p_ingrediente_id uuid, p_de uuid, p_a uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n int;
begin
  if not public.has_any_role('{admin,compras}'::public.user_role[]) then
    raise exception 'Solo compras cambia proveedores.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ingrediente_proveedores ip join public.proveedores pr on pr.id = ip.proveedor_id
                 where ip.ingrediente_id = p_ingrediente_id and ip.proveedor_id = p_a and pr.activo) then
    raise exception 'Ese proveedor no vende este insumo: agrégalo primero en Insumos.' using errcode = '22023';
  end if;
  update public.solicitud_compra_items it set proveedor_id = p_a
  from public.solicitudes_compra s
  where s.id = it.solicitud_id and it.ingrediente_id = p_ingrediente_id and it.pedido_id is null
    and it.proveedor_id is not distinct from p_de and s.estado in ('pendiente', 'en_compra');
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.fn_cambiar_proveedor_linea(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_cambiar_proveedor_linea(uuid, uuid, uuid) to authenticated;

-- ── #33 Para qué evento y qué receta ──────────────────────────────────────────────────────────────────────────────
create or replace function public.fn_origen_insumo_compra(p_ingrediente_id uuid, p_proveedor_id uuid, p_pedido_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(o order by o->>'fecha'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'solicitud_id', s.id,
      'tipo', s.tipo,
      'evento_id', e.id,
      'evento', coalesce(e.nombre_evento, case when s.tipo = 'general' then 'Compra general' else 'Prueba de menú · ' || coalesce(co.nombre_cotizacion, '') end),
      'fecha', coalesce(e.fecha_evento, pm.fecha, s.fecha_requerida),
      'invitados', e.numero_invitados,
      'notas', s.notas,
      'cantidad', it.cantidad,
      'unidad', it.unidad,
      'recetas', coalesce((
        select jsonb_agg(jsonb_build_object('plato', pc.nombre, 'porciones', rp.cantidad, 'cantidad', round(x.cantidad, 3)) order by x.cantidad desc)
        from public.evento_requerimiento_platos rp
        join public.platos_catalogo pc on pc.id = rp.plato_id
        cross join lateral public.fn_explotar_plato(rp.plato_id, rp.cantidad, true) x
        where rp.evento_id = e.id and x.ingrediente_id = p_ingrediente_id and x.cantidad > 0
      ), '[]'::jsonb)
    ) as o
    from public.solicitud_compra_items it
    join public.solicitudes_compra s on s.id = it.solicitud_id
    left join public.eventos e on e.id = s.evento_id
    left join public.pruebas_menu pm on pm.id = s.prueba_menu_id
    left join public.cotizaciones co on co.id = pm.cotizacion_id
    where it.ingrediente_id = p_ingrediente_id and s.estado <> 'cancelada'
      and case when p_pedido_id is not null then it.pedido_id = p_pedido_id
               else it.pedido_id is null and it.proveedor_id is not distinct from p_proveedor_id and s.estado in ('pendiente', 'en_compra') end
      and public.has_any_role_ver('{admin,compras,produccion,finanzas,bodega_alimentos}'::public.user_role[])
  ) q;
$$;
revoke execute on function public.fn_origen_insumo_compra(uuid, uuid, uuid) from public, anon;
grant execute on function public.fn_origen_insumo_compra(uuid, uuid, uuid) to authenticated;

-- ── #30 Insumos sin proveedor (para Insumos → Sin proveedor) ──────────────────────────────────────────────────────
create or replace function public.fn_insumos_sin_proveedor()
returns table(ingrediente_id uuid, insumo text, unidad text, pedido_en_eventos numeric, eventos jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, i.nombre, i.unidad,
         coalesce(sum(q.cantidad), 0),
         coalesce(jsonb_agg(distinct jsonb_build_object('evento', q.evento, 'fecha', q.fecha)) filter (where q.ingrediente_id is not null), '[]'::jsonb)
  from public.ingredientes_catalogo i
  left join (
    select it.ingrediente_id, it.cantidad,
           coalesce(e.nombre_evento, case when s.tipo = 'general' then 'Compra general' else 'Prueba de menú' end) as evento,
           coalesce(e.fecha_evento, s.fecha_requerida) as fecha
    from public.solicitud_compra_items it
    join public.solicitudes_compra s on s.id = it.solicitud_id and s.estado in ('pendiente', 'en_compra')
    left join public.eventos e on e.id = s.evento_id
    where it.pedido_id is null and it.proveedor_id is null
  ) q on q.ingrediente_id = i.id
  where i.receta_id is null
    and not exists (select 1 from public.ingrediente_proveedores ip where ip.ingrediente_id = i.id)
    and public.has_any_role_ver('{admin,compras,produccion}'::public.user_role[])
  group by i.id, i.nombre, i.unidad
  order by coalesce(sum(q.cantidad), 0) > 0 desc, i.nombre;
$$;
revoke execute on function public.fn_insumos_sin_proveedor() from public, anon;
grant execute on function public.fn_insumos_sin_proveedor() to authenticated;

-- ── Recepción y seguimiento con renglones sin evento ──────────────────────────────────────────────────────────────
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_registrar_recepcion'::regproc);
  n := replace(d, $a$where sci.pedido_id = p_pedido_id and sci.ingrediente_id = pi.ingrediente_id
        group by so.evento_id$a$, $b$where sci.pedido_id = p_pedido_id and sci.ingrediente_id = pi.ingrediente_id and so.evento_id is not null
        group by so.evento_id$b$);
  if n = d then raise exception 'fn_registrar_recepcion: el reemplazo no aplicó'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_seguimiento_compras'::regproc);
  n := replace(d, $a$'nombre', coalesce(e.nombre_evento, 'Prueba de menú'),
                    'fecha', coalesce(e.fecha_evento, pm.fecha)))$a$,
    $b$'nombre', coalesce(e.nombre_evento, case when s.tipo = 'general' then 'Compra general' else 'Prueba de menú' end),
                    'fecha', coalesce(e.fecha_evento, pm.fecha, s.fecha_requerida)))$b$);
  if n = d then raise exception 'fn_seguimiento_compras: el reemplazo no aplicó'; end if;
  execute n;
end $$;
