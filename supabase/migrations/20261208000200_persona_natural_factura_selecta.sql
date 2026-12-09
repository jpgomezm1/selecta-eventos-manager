-- Recorrido por roles #25 (supuesto aprobado por JP, 2026-12-08): a persona natural también la factura Selecta
-- (antes quedaba sin sugerencia y finanzas elegía a mano). Sigue mandando la emisora propia del cliente si la tiene.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.trg_cotizacion_emisora_sugerida()'::regprocedure);
  n := replace(d, $q$      case when v_cli.tipo = 'empresa' then (select id from public.empresas_emisoras where nombre = 'Selecta' limit 1) end$q$,
                  $q$      (select id from public.empresas_emisoras where nombre = 'Selecta' limit 1)$q$);
  if n = d then raise exception 'No se aplicó el cambio en trg_cotizacion_emisora_sugerida'; end if;
  execute n;
end $$;
