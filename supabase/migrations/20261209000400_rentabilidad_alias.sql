-- Recorrido etapa 13 · la ficha y el tablero de gerencia fallaban para todos los eventos desde el 2026-12-06:
-- en _fn_rentabilidad_evento el alias "c" de cotizaciones chocaba con la variable record "c" de la función
-- ("record c is not assigned yet"). Se renombra el alias.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public._fn_rentabilidad_evento'::regproc);
  n := replace(d, 'join public.cotizaciones c on c.id = l.cotizacion_id', 'join public.cotizaciones cz on cz.id = l.cotizacion_id');
  n := replace(n, 'not coalesce(c.lugar_pagado_por_cliente, false)', 'not coalesce(cz.lugar_pagado_por_cliente, false)');
  if n = d or position('cz.lugar_pagado_por_cliente' in n) = 0 then raise exception '_fn_rentabilidad_evento: el reemplazo no aplicó'; end if;
  execute n;
end $$;
