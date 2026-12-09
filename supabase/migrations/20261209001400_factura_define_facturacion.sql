-- Tour con la simulación (2026-12-09): un evento facturado y pagado seguía con
-- "Sigue: Facturación definida (Finanzas)" en el checklist. Si la factura del
-- evento ya existe, la facturación está definida: la emisora es la de la factura.
create or replace function public.trg_factura_define_facturacion() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if new.evento_id is null or coalesce(new.anulada, false) then return new; end if;
  perform set_config('app.facturacion_por_rpc', 'on', true);
  update public.eventos
     set empresa_emisora_id = coalesce(empresa_emisora_id, new.empresa_emisora_id),
         facturacion_definida_en = now(),
         facturacion_definida_por = coalesce(auth.uid(), facturacion_definida_por)
   where id = new.evento_id and facturacion_definida_en is null;
  perform set_config('app.facturacion_por_rpc', '', true);
  return new;
end; $function$;
revoke execute on function public.trg_factura_define_facturacion() from public, anon;

drop trigger if exists factura_define_facturacion on public.facturas_venta;
create trigger factura_define_facturacion after insert or update of evento_id, anulada on public.facturas_venta
  for each row execute function public.trg_factura_define_facturacion();

-- Eventos que ya tienen factura vigente
select set_config('app.facturacion_por_rpc', 'on', true);
update public.eventos e
   set empresa_emisora_id = coalesce(e.empresa_emisora_id, f.empresa_emisora_id),
       facturacion_definida_en = now()
  from (select distinct on (evento_id) evento_id, empresa_emisora_id from public.facturas_venta
         where evento_id is not null and not coalesce(anulada, false) order by evento_id, created_at) f
 where f.evento_id = e.id and e.facturacion_definida_en is null;
