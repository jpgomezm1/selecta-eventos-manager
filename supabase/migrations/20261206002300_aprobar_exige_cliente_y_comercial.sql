-- A6 (diagnóstico 08): una cotización no se aprueba sin cliente enlazado ni comercial registrado.
-- Sin cliente, el evento llega a cartera sin a quién cobrarle; sin comercial, no hay a quién avisar
-- de pagos vencidos ni a quién liquidarle comisión. El diálogo de aprobar los pide si faltan.

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.ensure_event_from_version(uuid, uuid, text, date, text, text)'::regprocedure);
  n := replace(d,
$q$  if p_fecha_evento is null then$q$,
$q$  if exists (select 1 from public.cotizaciones where id = p_cotizacion_id and cliente_id is null) then
    raise exception 'Para aprobar, enlaza el cliente de la cotización.' using errcode = '22023';
  end if;
  if exists (select 1 from public.cotizaciones where id = p_cotizacion_id and comercial_id is null) then
    raise exception 'Para aprobar, elige el comercial encargado entre los usuarios registrados.' using errcode = '22023';
  end if;

  if p_fecha_evento is null then$q$);
  if n = d then raise exception 'No se aplicó el cambio en ensure_event_from_version'; end if;
  execute n;
end $$;
