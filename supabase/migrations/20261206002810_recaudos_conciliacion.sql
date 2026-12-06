-- B1 · Ajustes de la conciliación por los recaudos (20261206002800): desconciliar limpia los recaudos y
-- la conciliación automática concilia por pago_grupo cuando el candidato lo trae (pago + saldo a favor).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_desconciliar_movimiento'::regproc);
  n := replace(d, $q$registro_pago_ids = '{}', notas = null$q$, $q$registro_pago_ids = '{}', recaudo_ids = '{}', notas = null$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_desconciliar_movimiento'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliar_automatico'::regproc);
  n := replace(d,
$q$        case c->0->>'tipo' when 'pago' then 'abono_ids' when 'cxp' then 'cxp_ids' when 'registro' then 'registro_pago_ids' else 'x' end, c->0->'ids',$q$,
$q$        case when c->0->>'tipo' = 'pago' and c->0->>'pago_grupo' is not null then 'pago_grupo'
             else case c->0->>'tipo' when 'pago' then 'abono_ids' when 'cxp' then 'cxp_ids' when 'registro' then 'registro_pago_ids' else 'x' end end,
        case when c->0->>'tipo' = 'pago' and c->0->>'pago_grupo' is not null then c->0->'pago_grupo' else c->0->'ids' end,$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_conciliar_automatico'; end if;
  execute n;
end $$;
