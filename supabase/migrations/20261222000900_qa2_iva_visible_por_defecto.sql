-- QA2 hallazgo 24 (JP delegó la decisión, 22-dic): la propuesta muestra el monto del IVA y el total
-- por defecto. Solo cambia el valor para cotizaciones nuevas de clientes sin modo de IVA guardado;
-- las existentes y la preferencia de cada cliente no se tocan.
create or replace function public.trg_cotizacion_modo_iva()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.modo_iva is null then
    new.modo_iva := coalesce((select modo_iva from public.clientes where id = new.cliente_id), 'sumado_visible');
  end if;
  return new;
end;
$$;
