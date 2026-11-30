-- Prefactura del evento (F1.5.1): sobre el subtotal del reporte de facturación
-- (cotizado − menaje no despachado + faltantes + consumos), el IVA según el
-- modo de la cotización y los anticipos ya abonados → saldo. Lista cuando el
-- evento queda cerrado; aviso a finanzas.

create or replace function public.fn_prefactura_calc(p_evento_id uuid, p_subtotal numeric)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_modo text;
  v_emisora uuid;
  v_pct numeric;
  v_iva numeric := 0;
  v_total numeric;
  v_anticipos numeric;
  v_estado text;
begin
  select coalesce(c.modo_iva, 'sumado_indicado'), coalesce(e.empresa_emisora_id, c.empresa_emisora_id), e.estado
    into v_modo, v_emisora, v_estado
  from public.eventos e
  left join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
  left join public.cotizaciones c on c.id = v.cotizacion_id
  where e.id = p_evento_id;

  v_pct := coalesce((public.get_parametro('iva_pct', jsonb_build_object('emisora_id', v_emisora)))::numeric, 19);
  if v_modo in ('sumado_visible', 'sumado_indicado') then
    v_iva := round(p_subtotal * v_pct / 100);
    v_total := p_subtotal + v_iva;
  elsif v_modo = 'incluido' then
    v_iva := round(p_subtotal - p_subtotal / (1 + v_pct / 100));
    v_total := p_subtotal;
  else
    v_total := p_subtotal;
  end if;

  select coalesce(sum(a.monto), 0) into v_anticipos
  from public.factura_abonos a
  where a.cuota_id in (select id from public.evento_cuotas where evento_id = p_evento_id)
     or a.factura_id in (select id from public.facturas_venta where evento_id = p_evento_id and not anulada);

  return jsonb_build_object(
    'modo_iva', v_modo,
    'iva_pct', v_pct,
    'subtotal', p_subtotal,
    'iva', v_iva,
    'total', v_total,
    'anticipos', v_anticipos,
    'saldo', v_total - v_anticipos,
    'lista', coalesce(v_estado, '') in ('cerrado_operativo', 'facturado', 'pagado'),
    'estado_evento', v_estado
  );
end;
$$;
revoke execute on function public.fn_prefactura_calc(uuid, numeric) from public, anon;
grant execute on function public.fn_prefactura_calc(uuid, numeric) to authenticated;

-- El reporte de facturación trae el bloque de prefactura.
do $mig$
declare
  v_def text;
  v_ancla text := E'    ''total_a_facturar'', v_cotizado - v_no_desp + v_perdido + v_extras,';
begin
  select pg_get_functiondef('public.fn_reporte_facturacion_evento(uuid)'::regprocedure) into v_def;
  if position('fn_prefactura_calc' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_reporte_facturacion_evento';
  end if;
  execute replace(v_def, v_ancla, v_ancla
    || E'\n    ''prefactura'', public.fn_prefactura_calc(p_evento_id, v_cotizado - v_no_desp + v_perdido + v_extras),');
end
$mig$;

-- Aviso a finanzas cuando el evento queda cerrado: la prefactura está lista.
create or replace function public.trg_evento_prefactura_lista()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.estado = 'cerrado_operativo' and old.estado is distinct from 'cerrado_operativo' then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Prefactura lista para facturar',
           format('%s (%s)', new.nombre_evento, to_char(new.fecha_evento, 'DD/MM')),
           '/eventos/' || new.id || '?tab=financiero'
    from public.user_roles ur where ur.role in ('finanzas', 'admin');
  end if;
  return new;
end;
$$;
drop trigger if exists evento_prefactura_lista on public.eventos;
create trigger evento_prefactura_lista after update of estado on public.eventos
  for each row execute function public.trg_evento_prefactura_lista();
