-- La nota del comprobante mostraba el descuento con coma de miles ("7,747"): en Colombia va con punto.
do $$
declare d text := pg_get_functiondef('public.fn_pagar_liquidacion'::regproc); n text;
begin
  n := replace(d, E'to_char(r.descuento, ''FM999G999G999'')', E'replace(to_char(r.descuento, ''FM999,999,999''), '','', ''.'')');
  if n = d then raise exception 'fn_pagar_liquidacion: no se aplicó el cambio'; end if;
  execute n;
end $$;
