-- trg_evento_desde_cotizacion (20261130001300 / 001800) hacía `select … into
-- new.*` también sin cotización: sin filas, plpgsql pone null en los destinos,
-- y lugar_pagado_por_cliente (not null) rompía la creación manual de eventos
-- (EventoForm). Ahora solo copia cuando encuentra la cotización.
create or replace function public.trg_evento_desde_cotizacion()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c record;
begin
  if new.cotizacion_version_id is null then
    new.lugar_pagado_por_cliente := coalesce(new.lugar_pagado_por_cliente, false);
    return new;
  end if;
  select co.hora_inicio, co.hora_fin, co.hora_montaje_inicio,
         coalesce(co.empresa_emisora_id, cl.empresa_emisora_id) as emisora,
         co.tipo_evento, co.alcance, co.lugar_pagado_por_cliente, co.numero_invitados
    into c
  from public.cotizacion_versiones v
  join public.cotizaciones co on co.id = v.cotizacion_id
  left join public.clientes cl on cl.id = co.cliente_id
  where v.id = new.cotizacion_version_id;
  if found then
    new.hora_inicio := coalesce(new.hora_inicio, c.hora_inicio);
    new.hora_fin := coalesce(new.hora_fin, c.hora_fin);
    new.hora_montaje_inicio := coalesce(new.hora_montaje_inicio, c.hora_montaje_inicio);
    new.empresa_emisora_id := coalesce(new.empresa_emisora_id, c.emisora);
    new.tipo_evento := coalesce(new.tipo_evento, c.tipo_evento);
    new.alcance := coalesce(new.alcance, c.alcance);
    new.lugar_pagado_por_cliente := coalesce(new.lugar_pagado_por_cliente, false) or coalesce(c.lugar_pagado_por_cliente, false);
    new.numero_invitados := coalesce(new.numero_invitados, c.numero_invitados);
  end if;
  new.lugar_pagado_por_cliente := coalesce(new.lugar_pagado_por_cliente, false);
  return new;
end;
$$;
