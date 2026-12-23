-- QA4 #4 · producción para nevera en el plan: una preparación (g/ml) va en "Preparaciones primero"
-- y el renglón dice "para la nevera — <nota>" (antes "para Para nevera" y la nota no se veía).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_plan_produccion(date, date)'::regprocedure);
  if position('la nevera' in d) = 0 then
    d := replace(d, $r$select 'stock', m.id, 'Para nevera', m.fecha, m.fecha, m.receta_id, m.cantidad, 0,$r$,
                    $r$select 'stock', m.id, 'la nevera' || coalesce(' — ' || nullif(trim(m.notas), ''), ''), m.fecha, m.fecha, m.receta_id, m.cantidad,
           case when m.unidad = 'porciones' then 0 else 1 end,$r$);
    if position('la nevera' in d) = 0 then raise exception 'fn_plan_produccion no tiene la forma esperada'; end if;
    execute d;
  end if;
end $$;
