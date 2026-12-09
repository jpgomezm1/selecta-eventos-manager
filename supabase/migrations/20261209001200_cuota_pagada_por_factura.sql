-- Una cuota ligada a una factura queda pagada cuando la factura llega a saldo 0,
-- aunque el pago se haya registrado a la factura y no a la cuota (lo normal en crédito).
-- Antes seguía "pendiente": el evento pagado mostraba "Registrar pago" y el cron
-- fn_revisar_cuotas la marcaba vencida y avisaba "Pago vencido". Encontrado con la simulación [SIM].
create or replace function public.trg_cuota_estado_por_abonos()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_cuota uuid := coalesce(new.cuota_id, old.cuota_id);
  v_fact uuid := coalesce(new.factura_id, old.factura_id);
begin
  update public.evento_cuotas q set estado = case
      when coalesce((select sum(monto) from public.factura_abonos a where a.cuota_id = q.id), 0) >= q.monto - 0.5 then 'pagada'
      when q.factura_id is not null and coalesce((select v.saldo from public.v_cartera_facturas v where v.id = q.factura_id and not v.anulada), 1) <= 0.5 then 'pagada'
      when q.fecha_limite < current_date then 'vencida'
      else 'pendiente' end
  where q.estado <> 'anulada'
    and (q.id = v_cuota or (v_fact is not null and q.factura_id = v_fact));
  return null;
end; $function$;

-- Las que ya estaban así
update public.evento_cuotas q set estado = 'pagada'
where q.estado in ('pendiente', 'vencida') and q.factura_id is not null
  and exists (select 1 from public.v_cartera_facturas v where v.id = q.factura_id and not v.anulada and v.saldo <= 0.5);
