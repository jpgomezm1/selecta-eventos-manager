-- Cómo se presenta el IVA (backlog F1.1.3/F1.1.4, ajustado con JP el 2026-11-30).
--   sumado_visible   → subtotal + IVA (monto) + total
--   sumado_indicado  → total + "+ IVA 19%" sin monto (por defecto)
--   incluido         → el precio ya trae el IVA
--   no_aplica        → "Este cliente no lleva IVA"
-- La tasa es el parámetro iva_pct (por emisora si tiene valor propio).

insert into public.parametros (clave, valor, valor_por_defecto, area, descripcion, unidad) values
  ('iva_pct', '19', '19', 'Impuestos', 'Tarifa de IVA (se puede dar un valor propio por empresa que factura)', '%')
on conflict do nothing;

alter table public.clientes add column if not exists modo_iva text;
alter table public.cotizaciones add column if not exists modo_iva text;
do $$ begin
  alter table public.clientes add constraint clientes_modo_iva_ok check (modo_iva is null or modo_iva in ('sumado_visible','sumado_indicado','incluido','no_aplica'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.cotizaciones add constraint cotizaciones_modo_iva_ok check (modo_iva is null or modo_iva in ('sumado_visible','sumado_indicado','incluido','no_aplica'));
exception when duplicate_object then null; end $$;

-- Por defecto, el modo del cliente; si no tiene, "solo indicado".
create or replace function public.trg_cotizacion_modo_iva()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.modo_iva is null then
    new.modo_iva := coalesce((select modo_iva from public.clientes where id = new.cliente_id), 'sumado_indicado');
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_cotizacion_modo_iva() from public, anon;
drop trigger if exists cotizacion_modo_iva on public.cotizaciones;
create trigger cotizacion_modo_iva
  before insert or update of cliente_id, modo_iva on public.cotizaciones
  for each row execute function public.trg_cotizacion_modo_iva();
update public.cotizaciones set modo_iva = 'sumado_indicado' where modo_iva is null;

-- La RPC de creación guarda el modo elegido.
do $mig$
declare
  v_def text;
  a1 text := E'    tipo_evento, alcance, lugar_pagado_por_cliente, empresa_emisora_id\n  )';
  b1 text := E'    tipo_evento, alcance, lugar_pagado_por_cliente, empresa_emisora_id, modo_iva\n  )';
  a2 text := E'    nullif(v_cab->>''empresa_emisora_id'', '''')::uuid\n  )';
  b2 text := E'    nullif(v_cab->>''empresa_emisora_id'', '''')::uuid,\n    nullif(v_cab->>''modo_iva'', '''')\n  )';
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'create_cotizacion_with_versions';
  if position('modo_iva' in v_def) > 0 then return; end if;
  if position(a1 in v_def) = 0 or position(a2 in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en create_cotizacion_with_versions';
  end if;
  execute replace(replace(v_def, a1, b1), a2, b2);
end
$mig$;

-- La propuesta pública recibe el modo y la tasa.
do $mig$
declare
  v_def text;
  v_ancla text := E'''estado'', c.estado, ''created_at'', c.created_at,';
begin
  select pg_get_functiondef('public.fn_cotizacion_publica(text)'::regprocedure) into v_def;
  if position('modo_iva' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_cotizacion_publica';
  end if;
  execute replace(v_def, v_ancla, v_ancla ||
    E'\n        ''modo_iva'', coalesce(c.modo_iva, ''sumado_indicado''),'
    || E'\n        ''iva_pct'', coalesce((public.get_parametro(''iva_pct'', jsonb_build_object(''emisora_id'', c.empresa_emisora_id)))::numeric, 19),');
end
$mig$;

-- La condición sobre impuestos dice lo que corresponde al modo.
do $mig$
declare
  v_def text;
  v_ancla text := E'    ''Los precios no incluyen IVA, que se suma según la empresa que factura. Los ítems con impoconsumo lo tienen incluido.'',';
  v_nuevo text := E'    case (select coalesce(modo_iva, ''sumado_indicado'') from public.cotizaciones where id = p_cotizacion_id)\n'
    || E'      when ''incluido'' then ''Los precios incluyen IVA.''\n'
    || E'      when ''no_aplica'' then ''Esta propuesta no lleva IVA.''\n'
    || E'      else ''Los precios no incluyen IVA, que se suma a la tarifa vigente. Los ítems con impoconsumo lo tienen incluido.'' end,';
begin
  select pg_get_functiondef('public.fn_condiciones_comerciales(uuid)'::regprocedure) into v_def;
  if position('Esta propuesta no lleva IVA' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_condiciones_comerciales';
  end if;
  execute replace(v_def, v_ancla, v_nuevo);
end
$mig$;
