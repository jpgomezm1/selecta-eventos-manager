-- Recorrido 2026-12-02: la lista de "Revisa lo que llevas" del conductor salía con lo reservado (80 copas)
-- aunque bodega despachó 75. Si ya hay remisión, la entrega usa lo que de verdad salió, igual que la recogida.
do $do$
declare d text;
begin
  d := pg_get_functiondef('public._fn_carga_evento(uuid,boolean)'::regprocedure);
  d := replace(d, $r$where p_recogida and r.evento_id = p_evento_id group by ri.menaje_id$r$,
                  $r$where r.evento_id = p_evento_id group by ri.menaje_id$r$);
  if position($r$where p_recogida and r.evento_id$r$ in d) > 0 then
    raise exception 'No se pudo ajustar _fn_carga_evento';
  end if;
  execute d;
end $do$;
