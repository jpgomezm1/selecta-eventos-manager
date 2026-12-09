-- Recorrido #20: con un evento cercano, el anticipo (hoy + 5 días, tope el día del evento) quedaba después del saldo
-- (evento − 3 días). El anticipo nunca vence después del saldo: si se cruzan, vence el mismo día que el saldo.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_generar_cuotas_evento'::regproc);
  n := replace(d,
    $a$  v_f_saldo := greatest(ev.fecha_evento - coalesce(cl.dias_limite_saldo, (public.get_parametro('saldo_dias_antes'))::int, 3), current_date);
$a$,
    $b$  v_f_saldo := greatest(ev.fecha_evento - coalesce(cl.dias_limite_saldo, (public.get_parametro('saldo_dias_antes'))::int, 3), current_date);
  v_f_anticipo := least(v_f_anticipo, v_f_saldo);
$b$);
  if n = d then raise exception 'fn_generar_cuotas_evento: el reemplazo no aplicó'; end if;
  execute n;
end $$;
