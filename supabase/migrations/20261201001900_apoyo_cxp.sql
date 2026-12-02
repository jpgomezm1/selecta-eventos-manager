-- F3.1.7 · Vehículo de apoyo → cuenta por pagar. Cuando logística contrata el camión de apoyo de una ruta
-- aprobada, registra proveedor y costo: se crea la cuenta por pagar (origen "vehiculo_apoyo"), el costo
-- real reemplaza al estimado en la ruta y se vuelve a repartir entre los eventos que atiende (F3.1.6).

alter table public.rutas
  add column if not exists apoyo_proveedor_id uuid,          -- sin FK: evita otro camino rutas↔proveedores
  add column if not exists apoyo_costo numeric,
  add column if not exists apoyo_cxp_id uuid,
  add column if not exists costo_estimado numeric;

create or replace function public.fn_registrar_apoyo(
  p_ruta_id uuid, p_proveedor_id uuid, p_costo numeric, p_numero_factura text default null,
  p_fecha date default null, p_notas text default null
)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare ru record; pr record; v_cxp uuid; v_eventos uuid[]; v_nombres text; v_estado text;
begin
  if not public.has_any_role('{admin,logistica,finanzas}'::public.user_role[]) then
    raise exception 'Solo administración, logística o finanzas registran el vehículo de apoyo.' using errcode = '42501';
  end if;
  select * into ru from public.rutas where id = p_ruta_id for update;
  if not found then raise exception 'La ruta no existe.' using errcode = '22023'; end if;
  if not ru.es_apoyo then raise exception 'Esta ruta es de un camión propio, no de apoyo.' using errcode = '22023'; end if;
  if coalesce(p_costo, 0) <= 0 then raise exception 'El costo tiene que ser mayor que cero.' using errcode = '22023'; end if;
  select * into pr from public.proveedores where id = p_proveedor_id;
  if not found then raise exception 'Proveedor no encontrado.' using errcode = '22023'; end if;

  select array_agg(distinct t.evento_id), string_agg(distinct e.nombre_evento, ', ')
    into v_eventos, v_nombres
  from public.ruta_paradas rp join public.evento_tramos t on t.id = rp.tramo_id join public.eventos e on e.id = t.evento_id
  where rp.ruta_id = p_ruta_id;

  if ru.apoyo_cxp_id is not null then
    select estado into v_estado from public.cuentas_por_pagar where id = ru.apoyo_cxp_id;
    if v_estado is not null and v_estado <> 'pendiente' then
      raise exception 'La cuenta por pagar de este apoyo ya está %: no se puede cambiar.', v_estado using errcode = '22023';
    end if;
    update public.cuentas_por_pagar
       set proveedor_id = p_proveedor_id, monto = p_costo, numero_factura = nullif(trim(p_numero_factura), ''),
           fecha_factura = coalesce(p_fecha, fecha_factura),
           vencimiento = coalesce(p_fecha, fecha_factura) + case when pr.condicion_pago = 'credito' then pr.dias_credito else 0 end,
           notas = nullif(trim(concat_ws(' · ', format('Vehículo de apoyo del %s', to_char(ru.fecha, 'DD/MM')), v_nombres, p_notas)), ''),
           updated_at = now()
     where id = ru.apoyo_cxp_id;
    v_cxp := ru.apoyo_cxp_id;
  end if;
  if v_cxp is null then
    insert into public.cuentas_por_pagar (proveedor_id, origen, evento_id, numero_factura, fecha_factura, monto, vencimiento, notas, creada_por)
    values (p_proveedor_id, 'vehiculo_apoyo', case when cardinality(v_eventos) = 1 then v_eventos[1] end,
            nullif(trim(p_numero_factura), ''), coalesce(p_fecha, ru.fecha), p_costo,
            coalesce(p_fecha, ru.fecha) + case when pr.condicion_pago = 'credito' then pr.dias_credito else 0 end,
            nullif(trim(concat_ws(' · ', format('Vehículo de apoyo del %s', to_char(ru.fecha, 'DD/MM')), v_nombres, p_notas)), ''),
            auth.uid())
    returning id into v_cxp;
  end if;

  update public.rutas
     set apoyo_proveedor_id = p_proveedor_id, apoyo_costo = p_costo, apoyo_cxp_id = v_cxp,
         costo_estimado = coalesce(costo_estimado, costo), costo = p_costo   -- el nombre no cambia: el plan aprobado sigue igual
   where id = p_ruta_id;

  perform public._fn_prorratear_dia(ru.fecha);   -- el costo real se reparte entre los eventos
  return v_cxp;
end;
$$;
revoke execute on function public.fn_registrar_apoyo(uuid, uuid, numeric, text, date, text) from public, anon;
grant execute on function public.fn_registrar_apoyo(uuid, uuid, numeric, text, date, text) to authenticated;

-- Las rutas aprobadas informan la contratación del apoyo.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_rutas_aprobadas(date, date)'::regprocedure);
  d := replace(d, $r$'requiere_revision', ru.requiere_revision, 'motivo_revision', ru.motivo_revision,$r$,
                  $r$'requiere_revision', ru.requiere_revision, 'motivo_revision', ru.motivo_revision,
           'apoyo_costo', ru.apoyo_costo, 'costo_estimado', ru.costo_estimado, 'apoyo_proveedor_id', ru.apoyo_proveedor_id,
           'apoyo_proveedor', (select nombre from public.proveedores pv where pv.id = ru.apoyo_proveedor_id),
           'apoyo_cxp_estado', (select estado from public.cuentas_por_pagar cx where cx.id = ru.apoyo_cxp_id),$r$);
  if position('apoyo_cxp_estado' in d) = 0 then raise exception 'No se pudo ajustar fn_rutas_aprobadas'; end if;
  execute d;
end $$;
