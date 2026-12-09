-- Recorrido #111 · mientras el personal no tenga pago calculado, el margen lo estima con lo cotizado
-- (antes contaba $0 y el margen salía inflado). Misma regla en calcularRentabilidad (TS).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public._fn_rentabilidad_evento'::regproc);
  n := replace(d, 'v_faltan int := 0; v_n_platos int;', 'v_faltan int := 0; v_n_platos int; v_personal_estimado boolean;');
  n := replace(n, $a$  from public.evento_personal where evento_id = p_evento_id;
  select coalesce(sum(monto), 0)$a$, $b$  from public.evento_personal where evento_id = p_evento_id;
  v_personal_estimado := v_personal = 0 and v_personal_req > 0;
  if v_personal_estimado then v_personal := v_personal_req; end if;
  select coalesce(sum(monto), 0)$b$);
  n := replace(n, 'if (v_personal_req > 0 and v_personal = 0 and v_sin_liquidar = 0) or v_sin_liquidar > 0 then',
                  'if (v_personal_estimado and v_sin_liquidar = 0) or v_sin_liquidar > 0 then');
  n := replace(n, $a$'personal', round(v_personal), $a$, $b$'personal', round(v_personal), 'personal_estimado', v_personal_estimado, $b$);
  if (length(n) - length(replace(n, 'v_personal_estimado', ''))) / length('v_personal_estimado') <> 5 then
    raise exception '_fn_rentabilidad_evento: el reemplazo no aplicó completo';
  end if;
  execute n;
end $$;
