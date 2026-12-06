-- La etiqueta de la factura abierta no lleva el saldo con to_char (salía con comas): la pantalla muestra `valor`.
do $$
declare d text := pg_get_functiondef('public.fn_conciliacion_sugerencias(uuid, date, date)'::regprocedure); n text;
begin
  n := replace(d, $q$v.cliente_nombre || ' · ' || v.numero || ' · saldo ' || to_char(v.saldo, 'FM999G999G999')$q$, $q$v.cliente_nombre || ' · ' || v.numero$q$);
  if n = d then raise exception 'No se aplicó el reemplazo'; end if;
  execute n;
end $$;
