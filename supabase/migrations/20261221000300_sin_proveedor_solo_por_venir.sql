-- QA 21-dic, hallazgo 25: "Sin proveedor" en Insumos sumaba lo pedido para eventos que ya pasaron
-- (p. ej. 1.260 aguas de eventos del 9 al 18 de diciembre). Solo cuenta lo que está por venir.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_insumos_sin_proveedor'::regproc);
  n := replace(d, '    where it.pedido_id is null and it.proveedor_id is null
  ) q on q.ingrediente_id = i.id',
'    where it.pedido_id is null and it.proveedor_id is null
      and coalesce(e.fecha_evento, s.fecha_requerida) >= ((now() at time zone ''America/Bogota'') - interval ''5 hours'')::date
      and coalesce(e.estado::text, '''') <> ''cancelado''
  ) q on q.ingrediente_id = i.id');
  if n = d then raise exception 'El reemplazo no aplicó en fn_insumos_sin_proveedor'; end if;
  execute n;
end $$;
