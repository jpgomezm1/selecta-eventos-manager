-- Recorrido #22: el pago de un cliente no decía a qué cuenta bancaria entró ni (en el plan de pagos) la fecha real.
-- El abono guarda la cuenta; la conciliación no propone un pago registrado en otra cuenta.
alter table public.factura_abonos add column if not exists cuenta_bancaria_id uuid references public.cuentas_bancarias(id);

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_registrar_pago_cliente'::regproc);
  n := replace(d,
    $a$insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, tipo, pago_grupo, notas, registrado_por)
    values (v_fact, v_fecha, (p->>'recibido')::numeric, coalesce(nullif(p->>'metodo', ''), 'Transferencia'),
            nullif(trim(p->>'referencia'), ''), 'pago', v_grupo, nullif(trim(p->>'notas'), ''), auth.uid());$a$,
    $b$insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, tipo, pago_grupo, notas, registrado_por, cuenta_bancaria_id)
    values (v_fact, v_fecha, (p->>'recibido')::numeric, coalesce(nullif(p->>'metodo', ''), 'Transferencia'),
            nullif(trim(p->>'referencia'), ''), 'pago', v_grupo, nullif(trim(p->>'notas'), ''), auth.uid(),
            nullif(p->>'cuenta_bancaria_id', '')::uuid);$b$);
  if n = d then raise exception 'fn_registrar_pago_cliente: el reemplazo no aplicó'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliacion_sugerencias'::regproc);
  n := replace(d,
    $a$where a.tipo = 'pago' and a.recaudo_id is null and f.empresa_emisora_id = v_emp and a.fecha between m.fecha - 7 and m.fecha + 7$a$,
    $b$where a.tipo = 'pago' and a.recaudo_id is null and f.empresa_emisora_id = v_emp and a.fecha between m.fecha - 7 and m.fecha + 7
              and (a.cuenta_bancaria_id is null or a.cuenta_bancaria_id = m.cuenta_id)$b$);
  if n = d then raise exception 'fn_conciliacion_sugerencias: el reemplazo no aplicó'; end if;
  execute n;
end $$;
