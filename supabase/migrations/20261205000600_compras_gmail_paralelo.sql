-- Ingreso de facturas de compra en paralelo (la edge function procesa 4 correos a la vez):
--   · candado por NIT del proveedor (no crea el proveedor dos veces),
--   · si otra corrida registró la misma factura al mismo tiempo, queda "duplicada" y no "error".
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_ingresar_factura_compra(text,jsonb,text,text,timestamptz,text,text)'::regprocedure);
  if position('pg_advisory_xact_lock' in d) = 0 then
    d := replace(d, $a$  select id into v_fact from public.facturas_compra
  where (cufe is not null and cufe = d->>'cufe')$a$, $a$  -- Facturas del mismo proveedor se ingresan de a una (procesamiento en paralelo).
  perform pg_advisory_xact_lock(hashtext('factura_compra:' || v_nit));
  select id into v_fact from public.facturas_compra
  where (cufe is not null and cufe = d->>'cufe')$a$);
  end if;
  if position('when unique_violation' in d) = 0 then
    d := replace(d, $a$  insert into public.facturas_compra (proveedor_id, tipo, numero, cufe,$a$, $a$  begin
  insert into public.facturas_compra (proveedor_id, tipo, numero, cufe,$a$);
    d := replace(d, $a$    p_remitente, p_asunto, p_recibido_at)
  returning id into v_fact;$a$, $a$    p_remitente, p_asunto, p_recibido_at)
  returning id into v_fact;
  exception when unique_violation then
    -- Otro correo con la misma factura entró al mismo tiempo.
    insert into public.gmail_mensajes (message_id, recibido_at, remitente, asunto, estado, motivo)
    values (p_message_id, p_recibido_at, p_remitente, p_asunto, 'duplicada', 'La factura ya estaba registrada')
    on conflict (message_id) do nothing;
    return 'duplicada';
  end;$a$);
  end if;
  if position('pg_advisory_xact_lock' in d) = 0 or position('when unique_violation' in d) = 0 then
    raise exception 'el reemplazo no aplicó';
  end if;
  execute d;
end $$;
