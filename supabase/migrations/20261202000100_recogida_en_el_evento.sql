-- Corrección (QA visual 2026-12-02): en una recogida, el plan genera dos paradas: la de carga en el lugar
-- del evento (ahí se recoge el menaje) y la de llegada a bodega. La foto o firma y la lista de lo
-- recogido van en la del evento; la de bodega es solo "descargar" (el conteo se hace en bodega).

do $do$
declare d text;
begin
  -- La hoja de ruta informa el tipo del tramo y muestra la carga también en la parada del evento.
  d := pg_get_functiondef('public.fn_hoja_ruta(date)'::regprocedure);
  d := replace(d, $r$'viajes', t.viajes$r$, $r$'tramo_tipo', t.tipo, 'viajes', t.viajes$r$);
  d := replace(d,
    $r$when rp.tipo in ('entrega_bodega', 'recogida') and t.evento_id is not null then public._fn_carga_evento(t.evento_id, rp.tipo = 'recogida')$r$,
    $r$when (rp.tipo = 'entrega_bodega' or t.tipo = 'recogida') and t.evento_id is not null then public._fn_carga_evento(t.evento_id, t.tipo = 'recogida')$r$);
  if position('tramo_tipo' in d) = 0 or position($r$t.tipo = 'recogida') and t.evento_id$r$ in d) = 0 then
    raise exception 'No se pudo ajustar fn_hoja_ruta';
  end if;
  execute d;

  -- La evidencia se pide al recoger en el evento, no al descargar en bodega.
  d := pg_get_functiondef('public.fn_marcar_parada(uuid,text,double precision,double precision,text,text,text,text)'::regprocedure);
  d := replace(d,
    $r$if p_estado = 'hecha' and pa.tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'urgente')$r$,
    $r$if p_estado = 'hecha' and (pa.tipo in ('entrega_bodega', 'entrega_cocina', 'urgente')
       or (pa.tipo = 'cargue' and exists (select 1 from public.evento_tramos x where x.id = pa.tramo_id and x.tipo = 'recogida')))$r$);
  if position($r$x.tipo = 'recogida'$r$ in d) = 0 then raise exception 'No se pudo ajustar fn_marcar_parada'; end if;
  execute d;
end $do$;
