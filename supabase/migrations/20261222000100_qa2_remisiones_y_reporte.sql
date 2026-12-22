-- QA2 (informe del 2026-12-22), hallazgos 1, 2, 3 y 14.
-- 1) fn_mis_eventos: un evento con envío urgente tiene dos remisiones y la
--    subconsulta escalar fallaba ("more than one row returned"). Se toma la
--    remisión principal (la primera que no es envío urgente).
-- 2) fn_reporte_facturacion_evento corría con los permisos de quien la llama:
--    Finanzas y Comercial no leen menaje_movimientos, así que veían "sin
--    despacho" y $0 de menaje roto; Gerencia sí lo veía. Por eso la factura no
--    cobró las copas, el cobro de cierre y Gerencia daban otros números. Pasa a
--    SECURITY DEFINER con chequeo de rol: todos ven lo mismo.

do $mig$
declare d text; n text;
begin
  -- 1
  d := pg_get_functiondef('public.fn_mis_eventos'::regproc);
  n := replace(d, 'from public.bodega_remisiones r where r.evento_id = e.id)',
                  'from public.bodega_remisiones r where r.evento_id = e.id
                   order by (r.envio_urgente_id is not null), r.created_at, r.id limit 1)');
  if n = d then raise exception 'fn_mis_eventos: no se aplicó el reemplazo'; end if;
  execute n;

  -- 2
  d := pg_get_functiondef('public.fn_reporte_facturacion_evento'::regproc);
  n := replace(d, 'begin
  if not exists (select 1 from public.eventos where id = p_evento_id) then',
                  'begin
  if not (public.has_any_role_ver(''{admin,comercial,operaciones,cocina,finanzas,compras,produccion,bodega,logistica,personal,bodega_alimentos,gerencia}''::public.user_role[])
          or (auth.uid() is null and session_user <> ''authenticator'')) then
    raise exception ''No tienes permiso para ver la facturación del evento.'' using errcode = ''42501'';
  end if;
  if not exists (select 1 from public.eventos where id = p_evento_id) then');
  if n = d then raise exception 'fn_reporte_facturacion_evento: no se aplicó el reemplazo'; end if;
  execute n;
end $mig$;

alter function public.fn_reporte_facturacion_evento(uuid) security definer;
revoke execute on function public.fn_reporte_facturacion_evento(uuid) from public, anon;
grant execute on function public.fn_reporte_facturacion_evento(uuid) to authenticated;
