-- QA2 hallazgo 18 (JP delegó la decisión, 22-dic): un cambio que sube el precio y se da como
-- cortesía va a aprobación aunque el evento no esté congelado (Selecta deja de cobrar esa plata).
-- "No se devuelve" (retener en una baja) sigue sin aprobación: favorece a Selecta.
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.fn_solicitar_cambio_evento(uuid, jsonb, text)'::regprocedure);
  v_new := replace(v_def,
    '  if e.estado in (''tentativo'', ''confirmado'') then
    perform public.fn_aplicar_cambio_evento(p_evento_id, p_cambio, p_motivo);',
    '  if e.estado in (''tentativo'', ''confirmado'')
     and not ((v_imp->>''delta_precio'')::numeric > 0 and p_cambio->>''destino_diferencia'' = ''cortesia'') then
    perform public.fn_aplicar_cambio_evento(p_evento_id, p_cambio, p_motivo);');
  v_new := replace(v_new,
    '  elsif e.estado = ''congelado'' then',
    '  elsif e.estado in (''tentativo'', ''confirmado'', ''congelado'') then');
  if position('destino_diferencia'' = ''cortesia''' in v_new) = 0
     or position('elsif e.estado in (''tentativo'', ''confirmado'', ''congelado'')' in v_new) = 0 then
    raise exception 'fn_solicitar_cambio_evento: no aplicó';
  end if;
  execute v_new;
end $$;
