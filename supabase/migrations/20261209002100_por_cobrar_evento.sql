-- Decisión de JP (2026-12-09, tour): en gerencia "Por cobrar" de cada evento es lo vendido que falta
-- cobrar, no solo lo facturado. Lo que falta de las cuotas vigentes (pendiente/vencida, menos sus
-- abonos; misma cuenta que fn_validar_despacho) o el saldo de sus facturas, el mayor.
do $do$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public._fn_senales_evento'::regproc);
  v_nuevo := replace(v_def, '''mora_max'',',
    '''por_cobrar'', greatest(
        (select coalesce(sum(q.monto - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), 0)), 0)
           from public.evento_cuotas q where q.evento_id = p_evento and q.estado in (''pendiente'', ''vencida'')),
        (select coalesce(sum(saldo), 0) from public.v_cartera_facturas where evento_id = p_evento and not anulada)),
      ''mora_max'',');
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en _fn_senales_evento'; end if;
  execute v_nuevo;
end $do$;
