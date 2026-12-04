-- El cliente no pide cambios sobre el servicio (personal) ni la logística (transporte)
-- desde la propuesta: los define Selecta (decisión de JP, 2026-12-04).
-- fn_pedido_cliente_crear deja de aceptar item_tipo 'personal' y 'transporte' para
-- pedidos nuevos. Los pedidos ya guardados se conservan (la tabla no cambia).
-- Idempotente.

do $mig$
declare
  v_def text;
  v_viejo text := $t$p_item_tipo not in ('plato', 'personal', 'transporte', 'menaje', 'lugar', 'general')$t$;
  v_nuevo text := $t$p_item_tipo not in ('plato', 'menaje', 'lugar', 'general')$t$;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'fn_pedido_cliente_crear';
  if v_def is null then
    raise exception 'No existe fn_pedido_cliente_crear';
  end if;
  if position(v_nuevo in v_def) = 0 then
    if position(v_viejo in v_def) = 0 then
      raise exception 'No se encontró la validación de item_tipo en fn_pedido_cliente_crear';
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
  end if;
end
$mig$;
