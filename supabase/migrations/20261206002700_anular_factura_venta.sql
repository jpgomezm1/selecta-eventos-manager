-- B1 (ola B) · Anular y reemitir una factura de venta. `anulada` existía pero ninguna pantalla la
-- usaba y los pagos se quedaban en la factura anulada. Ahora:
--   · con factura que la reemplaza: los pagos y retenciones pasan a la nueva (mismo cliente y empresa;
--     el trigger de abonos valida que quepan) y las cuotas del evento también;
--   · sin reemplazo: los pagos que vinieron de una cuota vuelven a su cuota (la próxima factura del
--     evento los toma sola); si hay pagos sueltos, hay que elegir la factura que la reemplaza.
-- Las notas crédito se quedan en la anulada: corresponden a ese documento.
-- En la DIAN la factura electrónica se "anula" con una nota crédito; esto refleja ese hecho en la cartera.

create or replace function public.fn_anular_factura_venta(p_factura uuid, p_motivo text, p_reemplazo uuid default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare f record; r record; v_sueltos int; v_num text;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas anula facturas.' using errcode = '42501';
  end if;
  if nullif(trim(p_motivo), '') is null then raise exception 'Escribe por qué se anula la factura.' using errcode = '22023'; end if;
  select * into f from public.facturas_venta where id = p_factura for update;
  if not found then raise exception 'La factura no existe.' using errcode = '22023'; end if;
  if f.anulada then raise exception 'La factura % ya está anulada.', f.numero using errcode = '22023'; end if;

  if p_reemplazo is not null then
    select * into r from public.facturas_venta where id = p_reemplazo for update;
    if not found or r.anulada or r.id = f.id then
      raise exception 'La factura que la reemplaza no existe o está anulada.' using errcode = '22023';
    end if;
    if r.cliente_id <> f.cliente_id or r.empresa_emisora_id <> f.empresa_emisora_id then
      raise exception 'La factura que la reemplaza debe ser del mismo cliente y la misma empresa.' using errcode = '22023';
    end if;
    v_num := r.numero;
    update public.factura_abonos set factura_id = r.id
    where factura_id = f.id and tipo <> 'nota_credito';
    update public.evento_cuotas set factura_id = case when r.evento_id is not distinct from evento_id then r.id end
    where factura_id = f.id;
  else
    select count(*) into v_sueltos from public.factura_abonos
    where factura_id = f.id and tipo <> 'nota_credito' and cuota_id is null;
    if v_sueltos > 0 then
      raise exception 'La factura tiene pagos registrados: elige la factura que la reemplaza para pasárselos.' using errcode = '22023';
    end if;
    update public.factura_abonos set factura_id = null where factura_id = f.id and tipo <> 'nota_credito';
    update public.evento_cuotas set factura_id = null where factura_id = f.id;
  end if;

  update public.facturas_venta
  set anulada = true,
      notas = trim(both from coalesce(notas || E'\n', '') || 'Anulada el ' || to_char(current_date, 'DD/MM/YYYY') || ': ' || trim(p_motivo)
                  || coalesce(' · la reemplaza ' || v_num, ''))
  where id = f.id;
end $$;
revoke execute on function public.fn_anular_factura_venta(uuid, text, uuid) from public, anon;
grant execute on function public.fn_anular_factura_venta(uuid, text, uuid) to authenticated;
