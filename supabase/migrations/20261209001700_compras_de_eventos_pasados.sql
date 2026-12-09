-- Tour con la simulación (2026-12-09): al cerrar el pedido parcial de Verduras
-- Plaza y "volver a pedir lo que falta", el arándano volvió a la bandeja también
-- para el Desayuno del 1-dic (ya pagado), con "Pedir hoy". Y un evento pagado
-- seguía con "Compras realizadas · hay solicitudes por comprar".
-- 1) La bandeja no pide para eventos cuya fecha ya pasó.
-- 2) Al cerrar un evento (cerrado, facturado o pagado) sus solicitudes abiertas se
--    dan por atendidas: lo que no se compró ya no se va a comprar.
do $do$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public.fn_bandeja_compras'::regproc);
  v_nuevo := replace(v_def,
    'where it.pedido_id is null and s.estado in (''pendiente'', ''en_compra'')' || chr(10),
    'where it.pedido_id is null and s.estado in (''pendiente'', ''en_compra'') and (e.id is null or e.fecha_evento >= (now() at time zone ''America/Bogota'')::date)' || chr(10));
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en fn_bandeja_compras'; end if;
  execute v_nuevo;
end $do$;

create or replace function public.trg_evento_cierra_compras() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if new.estado in ('cerrado_operativo', 'facturado', 'pagado') and old.estado is distinct from new.estado then
    update public.solicitudes_compra set estado = 'atendida'
     where evento_id = new.id and estado in ('pendiente', 'en_compra');
  end if;
  return new;
end; $function$;
revoke execute on function public.trg_evento_cierra_compras() from public, anon;

drop trigger if exists evento_cierra_compras on public.eventos;
create trigger evento_cierra_compras after update of estado on public.eventos
  for each row execute function public.trg_evento_cierra_compras();

update public.solicitudes_compra s set estado = 'atendida'
  from public.eventos e
 where e.id = s.evento_id and s.estado in ('pendiente', 'en_compra') and e.estado in ('cerrado_operativo', 'facturado', 'pagado');
