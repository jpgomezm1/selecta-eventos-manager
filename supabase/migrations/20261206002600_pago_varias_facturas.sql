-- B1 (ola B) · Un pago que cubre varias facturas. El cliente hace una sola transferencia por varias
-- facturas; antes había que registrarla factura por factura con pago_grupo distinto y ese movimiento
-- del banco nunca conciliaba. Ahora se reparte en una sola operación con un único pago_grupo, que la
-- conciliación ya suma (fn_conciliacion_sugerencias agrupa por pago_grupo).
-- Solo lo que llegó al banco: las retenciones se registran factura por factura (no conciliaban igual).

create or replace function public.fn_registrar_pago_varias(p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_grupo uuid := gen_random_uuid(); v_fecha date := coalesce((p->>'fecha')::date, current_date);
        l jsonb; v_monto numeric; v_cli uuid; v_emp uuid; f record; n int := 0;
begin
  if not public.has_any_role('{admin,comercial,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso para registrar pagos.' using errcode = '42501';
  end if;
  if jsonb_typeof(p->'lineas') <> 'array' then
    raise exception 'Elige las facturas que cubre el pago.' using errcode = '22023';
  end if;
  for l in select * from jsonb_array_elements(p->'lineas') loop
    v_monto := coalesce(nullif(l->>'recibido', '')::numeric, 0);
    continue when v_monto <= 0;
    select id, cliente_id, empresa_emisora_id, numero, anulada into f from public.facturas_venta where id = (l->>'factura_id')::uuid;
    if not found or f.anulada then raise exception 'Una de las facturas no existe o está anulada.' using errcode = '22023'; end if;
    if v_cli is null then v_cli := f.cliente_id; v_emp := f.empresa_emisora_id;
    elsif f.cliente_id <> v_cli then raise exception 'Todas las facturas del pago deben ser del mismo cliente.' using errcode = '22023';
    elsif f.empresa_emisora_id <> v_emp then raise exception 'Las facturas son de empresas distintas: el pago llega a una sola cuenta. Regístralo por separado.' using errcode = '22023';
    end if;
    insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, tipo, pago_grupo, notas, registrado_por)
    values (f.id, v_fecha, v_monto, coalesce(nullif(p->>'metodo', ''), 'Transferencia'), nullif(trim(p->>'referencia'), ''),
            'pago', v_grupo, nullif(trim(p->>'notas'), ''), auth.uid());
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Escribe cuánto va a cada factura.' using errcode = '22023'; end if;
  return v_grupo;
end $$;
revoke execute on function public.fn_registrar_pago_varias(jsonb) from public, anon;
grant execute on function public.fn_registrar_pago_varias(jsonb) to authenticated;
