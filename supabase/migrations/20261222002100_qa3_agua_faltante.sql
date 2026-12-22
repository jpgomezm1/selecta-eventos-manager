-- QA3 Bloque 4 · agua de la llave (insumo que no se inventaría) y faltante visible en inventario (#16).

-- 1) Insumos que no se compran ni se cuentan (agua de la llave): cuestan en la receta, pero el stock
--    queda siempre en 0, no se reservan y no entran a las solicitudes de compra.
alter table public.ingredientes_catalogo add column if not exists sin_inventario boolean not null default false;

create or replace function public.tg_insumo_sin_inventario()
returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if new.sin_inventario then new.stock_actual := 0; end if;
  return new;
end;
$$;
revoke execute on function public.tg_insumo_sin_inventario() from public, anon;
drop trigger if exists trg_insumo_sin_inventario on public.ingredientes_catalogo;
create trigger trg_insumo_sin_inventario before insert or update of stock_actual, sin_inventario
  on public.ingredientes_catalogo for each row execute function public.tg_insumo_sin_inventario();

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_asegurar_solicitud_compra'::regproc);
  n := replace(d,
    'create temp table _nec on commit drop as select * from public.fn_necesidades_evento(p_evento_id);',
    'create temp table _nec on commit drop as select * from public.fn_necesidades_evento(p_evento_id) x
    where not exists (select 1 from public.ingredientes_catalogo ic where ic.id = x.ingrediente_id and ic.sin_inventario);');
  if n = d then raise exception 'fn_asegurar_solicitud_compra: el reemplazo no aplicó'; end if;
  execute n;
end $$;

-- Agua de la llave para cocinar. Supuesto: tarifa EPM Medellín 2026 acueducto + alcantarillado
-- ≈ $7.000 por m³ → $0,007 por ml. El insumo "Agua" (embotellada, $2/ml) queda para el servicio.
insert into public.ingredientes_catalogo (nombre, unidad, costo_por_unidad, proveedor, sin_inventario)
select 'Agua de la llave', 'ml', 0.007, 'Acueducto (supuesto: ~$7.000/m³ EPM 2026)', true
where not exists (select 1 from public.ingredientes_catalogo where nombre = 'Agua de la llave');

-- Las 35 recetas de cocina que usaban el agua embotellada pasan al agua de la llave.
update public.plato_ingredientes pi
set ingrediente_id = (select id from public.ingredientes_catalogo where nombre = 'Agua de la llave')
where pi.ingrediente_id = '81514dbd-8c86-47b7-8410-2f5efda19dfa'
  and not exists (
    select 1 from public.plato_ingredientes o
    where o.plato_id = pi.plato_id
      and o.ingrediente_id = (select id from public.ingredientes_catalogo where nombre = 'Agua de la llave'));

-- 2) #16 · lo que falta pedir por insumo (renglones de solicitudes sin pedido, de eventos que no han pasado;
--    lo ya pedido sale en "Por llegar").
drop function if exists public.fn_stock_insumos();
create function public.fn_stock_insumos()
returns table(ingrediente_id uuid, stock numeric, comprometido numeric, libre numeric, reservas jsonb, por_comprar numeric, sin_inventario boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  with pc as (
    select it.ingrediente_id, sum(it.cantidad) as cant
    from public.solicitud_compra_items it
    join public.solicitudes_compra s on s.id = it.solicitud_id
    left join public.eventos e on e.id = s.evento_id
    where s.estado in ('pendiente', 'en_compra') and it.pedido_id is null
      and coalesce(e.fecha_evento, s.fecha_requerida, current_date) >= current_date
    group by it.ingrediente_id
  )
  select i.id, coalesce(i.stock_actual, 0), coalesce(sum(r.cantidad), 0),
         coalesce(i.stock_actual, 0) - coalesce(sum(r.cantidad), 0),
         coalesce(jsonb_agg(jsonb_build_object('evento_id', e.id, 'evento', e.nombre_evento, 'fecha', e.fecha_evento, 'cantidad', r.cantidad)
                            order by e.fecha_evento) filter (where r.evento_id is not null), '[]'::jsonb),
         coalesce(max(pc.cant), 0), i.sin_inventario
  from public.ingredientes_catalogo i
  left join public.insumo_reservas r on r.ingrediente_id = i.id
  left join public.eventos e on e.id = r.evento_id
  left join pc on pc.ingrediente_id = i.id
  where auth.uid() is not null
  group by i.id, i.stock_actual, i.sin_inventario;
$function$;
revoke execute on function public.fn_stock_insumos() from public, anon;
grant execute on function public.fn_stock_insumos() to authenticated;
