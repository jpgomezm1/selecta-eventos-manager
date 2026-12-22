-- QA2 hallazgos 3 y 26.
-- 26) El comercial registraba un pago a una cuota y salía "La cuota no existe":
--     la validación hace SELECT ... FOR UPDATE y la política de evento_cuotas
--     solo le deja leer, no bloquear. La validación corre como dueña.
-- 3)  Un evento pasaba a "Pagado" con un cobro de cierre sin facturar ni pagar.

alter function public.trg_factura_abonos_validar() security definer;

do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_cambiar_estado_evento'::regproc);
  n := replace(d, '  if p_nuevo = ''cancelado'' and coalesce(trim(p_motivo), '''') = '''' then',
'  if p_nuevo = ''pagado'' and exists (
       select 1 from public.evento_cuotas q
       where q.evento_id = p_evento_id and q.factura_id is null and q.estado in (''pendiente'', ''vencida'')
         and q.monto - coalesce((select sum(monto) from public.factura_abonos a where a.cuota_id = q.id), 0) > 0.5) then
    raise exception ''Falta por cobrar %: hay cuotas del plan de pagos sin facturar ni pagar (por ejemplo el cobro de cierre). Factúralas o regístralas antes de marcar el evento pagado.'',
      (select ''$'' || replace(to_char(sum(q.monto - coalesce((select sum(monto) from public.factura_abonos a where a.cuota_id = q.id), 0)), ''FM999,999,999,990''), '','', ''.'')
       from public.evento_cuotas q where q.evento_id = p_evento_id and q.factura_id is null and q.estado in (''pendiente'', ''vencida''))
      using errcode = ''22023'';
  end if;
  if p_nuevo = ''cancelado'' and coalesce(trim(p_motivo), '''') = '''' then');
  if n = d then raise exception 'fn_cambiar_estado_evento: no se aplicó el reemplazo'; end if;
  execute n;
end $mig$;
