-- Tour con la simulación (2026-12-09), decisión de JP: el NIT 890941786 es de Selecta.
-- Las cuentas por pagar que nacen de las facturas del correo salían "Sin empresa
-- asignada"; ahora toman la empresa por el NIT al que va dirigida la factura
-- (con o sin dígito de verificación). Solo llena si la cuenta no tiene empresa.
update public.empresas_emisoras set nit = '890941786' where id = '7f745cb2-f87a-446b-83de-fd8fc58cc885' and nit is null;

create or replace function public._fn_emisora_por_nit(p_nit text) returns uuid
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select e.id from public.empresas_emisoras e, lateral (select regexp_replace(coalesce(p_nit, ''), '\D', '', 'g') n) x
   where e.nit is not null and length(x.n) >= 6
     and (regexp_replace(e.nit, '\D', '', 'g') = x.n or regexp_replace(e.nit, '\D', '', 'g') = left(x.n, length(x.n) - 1))
   order by e.activo desc limit 1;
$function$;
revoke execute on function public._fn_emisora_por_nit(text) from public, anon, authenticated;

create or replace function public.trg_factura_compra_empresa() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if new.cuenta_por_pagar_id is not null then
    update public.cuentas_por_pagar set empresa_emisora_id = public._fn_emisora_por_nit(new.receptor_nit)
     where id = new.cuenta_por_pagar_id and empresa_emisora_id is null and public._fn_emisora_por_nit(new.receptor_nit) is not null;
  end if;
  return new;
end; $function$;
revoke execute on function public.trg_factura_compra_empresa() from public, anon;

drop trigger if exists factura_compra_empresa on public.facturas_compra;
create trigger factura_compra_empresa after insert or update of cuenta_por_pagar_id, receptor_nit on public.facturas_compra
  for each row execute function public.trg_factura_compra_empresa();

update public.cuentas_por_pagar c set empresa_emisora_id = public._fn_emisora_por_nit(f.receptor_nit)
  from public.facturas_compra f
 where f.cuenta_por_pagar_id = c.id and c.empresa_emisora_id is null and public._fn_emisora_por_nit(f.receptor_nit) is not null;
