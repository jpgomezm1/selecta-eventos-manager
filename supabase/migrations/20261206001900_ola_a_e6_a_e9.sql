-- Diagnóstico 08 · E6–E9.
--
-- E6 · Una parada saltada no es una entrega hecha: si todas las paradas de un tramo quedan omitidas, el
--      tramo vuelve a pendiente (para reprogramarlo) y se avisa a logística, en vez de quedar "realizado".
-- E7 · Los ausentes no tienen pago: no cuentan como "costo de personal sin liquidar" en el margen.
-- E8 · Factura parcial: la factura toma las cuotas enteras que cubre (en orden) y, hasta su valor, los
--      pagos de las cuotas que no alcanza a cubrir; el último pago se parte en dos (mismo pago_grupo). Antes
--      pasaba todos los pagos a la primera factura y la validación la rechazaba si el anticipo era mayor.
--      fn_flujo_caja: de una cuota sin factura solo se restan los pagos que no están en una factura.
-- E9 · Permisos sobre la plata: solo administración y finanzas editan o borran pagos de clientes (comercial
--      los registra); los comprobantes de nómina solo se escriben por fn_pagar_liquidacion; una factura no
--      puede quedar por debajo de lo que ya tiene abonado.

do $$
declare d text; n text;
begin
  -- E6
  d := pg_get_functiondef('public.fn_marcar_parada(uuid, text, double precision, double precision, text, text, text, text)'::regprocedure);
  n := replace(d,
$q$    if v_pendientes = 0 then
      update public.evento_tramos set estado = 'realizado', updated_at = now()
      where id = pa.tramo_id and estado in ('pendiente', 'programado');
    end if;$q$,
$q$    if v_pendientes = 0 then
      if exists (select 1 from public.ruta_paradas where tramo_id = pa.tramo_id and tipo <> 'cargue' and estado = 'hecha') then
        update public.evento_tramos set estado = 'realizado', updated_at = now()
        where id = pa.tramo_id and estado in ('pendiente', 'programado');
      else
        -- Todas las paradas del tramo se saltaron: no se hizo. Vuelve a pendiente y se avisa (E6).
        update public.evento_tramos set estado = 'pendiente', updated_at = now()
        where id = pa.tramo_id and estado in ('pendiente', 'programado');
        if found then
          perform public._fn_avisar_roles(array['logistica', 'admin'], 'Tramo sin hacer',
            format('%s: se saltó la parada (%s). El tramo quedó pendiente para reprogramarlo.',
                   coalesce((select e.nombre_evento from public.evento_tramos t join public.eventos e on e.id = t.evento_id
                             where t.id = pa.tramo_id), 'Evento'), trim(p_nota)),
            '/logistica');
        end if;
      end if;
    end if;$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_marcar_parada'; end if;
  execute n;

  -- E7
  d := pg_get_functiondef('public._fn_rentabilidad_evento(uuid)'::regprocedure);
  n := replace(d, 'count(*) filter (where pago_calculado is null) into v_personal, v_sin_liquidar',
                  'count(*) filter (where pago_calculado is null and not ausente) into v_personal, v_sin_liquidar');
  if n = d then raise exception 'No se aplicó el cambio en _fn_rentabilidad_evento'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_datos_resultados(date, date)'::regprocedure);
  n := replace(d, $q$from public.evento_personal ep where ep.evento_id = e.id),$q$,
                  $q$from public.evento_personal ep where ep.evento_id = e.id and not ep.ausente),$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_datos_resultados'; end if;
  execute n;

  -- E8 · flujo de caja
  d := pg_get_functiondef('public.fn_flujo_caja()'::regprocedure);
  n := replace(d,
$q$                    - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), 0), 0) monto,$q$,
$q$                    - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id and a.factura_id is null), 0), 0) monto,$q$);
  if length(n) - length(d) <> length(' and a.factura_id is null') then
    raise exception 'No se aplicó el cambio en fn_flujo_caja (o se aplicó más de una vez)';
  end if;
  execute n;
end $$;

-- E8 · la factura toma lo que cubre
create or replace function public.trg_factura_toma_abonos_de_cuotas()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_cap numeric; cu record; ab record; v_grupo uuid;
begin
  if new.evento_id is null or new.anulada then return null; end if;

  -- Cuotas enteras que la factura cubre, de la que vence primero en adelante.
  v_cap := new.valor_total - coalesce((select sum(monto) from public.evento_cuotas
                                       where factura_id = new.id and estado <> 'anulada'), 0);
  for cu in select id, monto from public.evento_cuotas
           where evento_id = new.evento_id and factura_id is null and estado <> 'anulada'
           order by fecha_limite nulls last, created_at loop
    exit when cu.monto > v_cap + 1;
    update public.evento_cuotas set factura_id = new.id where id = cu.id;
    v_cap := v_cap - cu.monto;
  end loop;

  -- Los pagos de esas cuotas pasan a la factura (caben: cada cuota tiene a lo sumo su monto pagado).
  update public.factura_abonos a set factura_id = new.id
  from public.evento_cuotas q
  where a.cuota_id = q.id and q.factura_id = new.id and a.factura_id is null;

  -- Hasta el valor de la factura, también los pagos de las cuotas que no alcanzó a cubrir (p. ej. un
  -- anticipo mayor que una factura parcial). El pago que no cabe entero se parte en dos.
  v_cap := new.valor_total - coalesce((select sum(monto) from public.factura_abonos where factura_id = new.id), 0);
  for ab in select x.* from public.factura_abonos x join public.evento_cuotas q on q.id = x.cuota_id
           where q.evento_id = new.evento_id and x.factura_id is null
           order by q.fecha_limite nulls last, q.created_at, x.fecha, x.created_at loop
    exit when v_cap < 1;
    if ab.monto <= v_cap + 0.5 then
      update public.factura_abonos set factura_id = new.id where id = ab.id;
      v_cap := v_cap - ab.monto;
    else
      v_grupo := coalesce(ab.pago_grupo, gen_random_uuid());
      update public.factura_abonos set monto = v_cap, factura_id = new.id, pago_grupo = v_grupo where id = ab.id;
      insert into public.factura_abonos (cuota_id, fecha, monto, metodo, referencia, soporte_url, registrado_por, notas,
                                         tipo, certificado_path, pago_grupo, base, tarifa)
      values (ab.cuota_id, ab.fecha, ab.monto - v_cap, ab.metodo, ab.referencia, ab.soporte_url, ab.registrado_por,
              trim(coalesce(ab.notas, '') || ' (parte del pago que no cupo en la factura)'),
              ab.tipo, ab.certificado_path, v_grupo, ab.base, ab.tarifa);
      v_cap := 0;
    end if;
  end loop;
  return null;
end;
$function$;

-- E9 · pagos de clientes: comercial registra; solo administración y finanzas editan o borran.
drop policy if exists editar on public.factura_abonos;
drop policy if exists borrar on public.factura_abonos;
create policy editar on public.factura_abonos for update to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]))
  with check (public.has_any_role('{admin,finanzas}'::public.user_role[]));
create policy borrar on public.factura_abonos for delete to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]));

-- E9 · comprobantes de nómina: los escribe fn_pagar_liquidacion (security definer); la pantalla solo lee.
drop policy if exists crear on public.registro_pagos;
drop policy if exists editar on public.registro_pagos;
drop policy if exists borrar on public.registro_pagos;
drop policy if exists crear on public.registro_pago_eventos;
drop policy if exists editar on public.registro_pago_eventos;
drop policy if exists borrar on public.registro_pago_eventos;

-- E9 · una factura no puede quedar por debajo de lo abonado.
create or replace function public.trg_factura_valor_no_bajo_abonado()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_abonado numeric;
begin
  select coalesce(sum(monto), 0) into v_abonado from public.factura_abonos where factura_id = new.id;
  if new.valor_total < v_abonado - 0.5 then
    raise exception 'La factura ya tiene % abonado: su valor no puede quedar por debajo.',
      '$' || replace(to_char(v_abonado, 'FM999,999,999,990'), ',', '.') using errcode = '22023';
  end if;
  return new;
end;
$function$;
revoke execute on function public.trg_factura_valor_no_bajo_abonado() from public, anon, authenticated;
drop trigger if exists factura_valor_no_bajo_abonado on public.facturas_venta;
create trigger factura_valor_no_bajo_abonado before update of valor_total on public.facturas_venta
for each row execute function public.trg_factura_valor_no_bajo_abonado();
