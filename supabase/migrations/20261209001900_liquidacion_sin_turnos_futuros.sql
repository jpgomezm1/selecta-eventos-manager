-- Tour con la simulación (2026-12-09), rol personal: "Crear liquidación 01/12–15/12" el 9-dic metía
-- los turnos del 10 al 13 (eventos que no han pasado) con el horario cotizado: se pagaría a quien
-- quizá no llegue. Solo entran eventos de hoy hacia atrás; los demás entran al recalcular o en la
-- liquidación siguiente (cada turno se liquida una sola vez).
do $do$
declare v_def text; v_nuevo text;
begin
  v_def := pg_get_functiondef('public.fn_llenar_lineas'::regproc);
  v_nuevo := replace(v_def,
    'where e.fecha_evento between l.desde and l.hasta' || chr(10),
    'where e.fecha_evento between l.desde and l.hasta' || chr(10) ||
    '      and e.fecha_evento <= (now() at time zone ''America/Bogota'')::date' || chr(10));
  if v_nuevo = v_def then raise exception 'El reemplazo no aplicó en fn_llenar_lineas'; end if;
  execute v_nuevo;
end $do$;
