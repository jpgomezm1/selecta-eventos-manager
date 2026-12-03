-- Condiciones comerciales en la vista previa de una cotización que todavía no se guarda.
-- El texto sale de un solo núcleo: la propuesta real y la vista previa dicen lo mismo.

create or replace function public._fn_condiciones_texto(p_cliente_id uuid, p_emisora_id uuid, p_modo_iva text)
returns text[]
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  c record;
  ctx jsonb;
  v_pct int; v_dias_ant int; v_saldo int; v_cong int;
begin
  select cl.modalidad_pago, cl.pct_anticipo, cl.dias_limite_anticipo, cl.dias_limite_saldo
    into c from public.clientes cl where cl.id = p_cliente_id;
  ctx := jsonb_build_object('emisora_id', p_emisora_id, 'cliente_id', p_cliente_id);
  v_pct      := coalesce(c.pct_anticipo, (public.get_parametro('anticipo_pct', ctx))::numeric, 30);
  v_dias_ant := coalesce(c.dias_limite_anticipo, (public.get_parametro('anticipo_dias_limite', ctx))::int, 5);
  v_saldo    := coalesce(c.dias_limite_saldo, (public.get_parametro('saldo_dias_antes', ctx))::int, 3);
  v_cong     := coalesce((public.get_parametro('congelamiento_dias', ctx))::int, 8);
  return array[
    case coalesce(c.modalidad_pago, 'anticipo')
      when 'credito' then 'Pago a crédito según las condiciones acordadas con el cliente.'
      when 'anticipo' then format('Para confirmar la fecha: anticipo del %s%% dentro de los %s días siguientes a la aceptación; el saldo, a más tardar %s días antes del evento.', v_pct, v_dias_ant, v_saldo)
      else format('El evento se confirma con el pago total, dentro de los %s días siguientes a la aceptación.', v_dias_ant)
    end,
    format('Los cambios de invitados o menú se reciben hasta %s días antes del evento; después de esa fecha están sujetos a disponibilidad y pueden tener costo adicional.', v_cong),
    'El menaje faltante o dañado y las horas extra del personal se facturan al cliente al cierre del evento.',
    case coalesce(p_modo_iva, 'sumado_indicado')
      when 'incluido' then 'Los precios incluyen IVA.'
      when 'no_aplica' then 'Esta propuesta no lleva IVA.'
      else 'Los precios no incluyen IVA, que se suma a la tarifa vigente. Los ítems con impoconsumo lo tienen incluido.' end,
    'Envía los comprobantes de pago a info@selectaeventos.com indicando el nombre del evento.'
  ];
end;
$$;
revoke execute on function public._fn_condiciones_texto(uuid, uuid, text) from public, anon, authenticated;

-- Misma firma y mismos permisos de antes; ahora delega en el núcleo.
create or replace function public.fn_condiciones_comerciales(p_cotizacion_id uuid)
returns text[]
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare c record;
begin
  select cliente_id, empresa_emisora_id, modo_iva into c from public.cotizaciones where id = p_cotizacion_id;
  return public._fn_condiciones_texto(c.cliente_id, c.empresa_emisora_id, c.modo_iva::text);
end;
$$;

create or replace function public.fn_condiciones_borrador(p_cliente_id uuid, p_emisora_id uuid, p_modo_iva text)
returns text[]
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'No tienes permiso para ver las condiciones comerciales' using errcode = '42501';
  end if;
  return public._fn_condiciones_texto(p_cliente_id, p_emisora_id, p_modo_iva);
end;
$$;
revoke execute on function public.fn_condiciones_borrador(uuid, uuid, text) from public, anon;
grant execute on function public.fn_condiciones_borrador(uuid, uuid, text) to authenticated;
