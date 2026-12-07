-- Recorrido por roles: la propuesta pública cobraba el lugar aunque el cliente lo paga directamente.
-- La propuesta necesita saberlo: fn_cotizacion_publica devuelve lugar_pagado_por_cliente.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_cotizacion_publica'::regproc);
  n := replace(d, $q$'aceptada_at', c.aceptada_at, 'aceptada_version_id', c.aceptada_version_id,$q$,
                  $q$'aceptada_at', c.aceptada_at, 'aceptada_version_id', c.aceptada_version_id, 'lugar_pagado_por_cliente', c.lugar_pagado_por_cliente,$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_cotizacion_publica'; end if;
  execute n;
end $$;
