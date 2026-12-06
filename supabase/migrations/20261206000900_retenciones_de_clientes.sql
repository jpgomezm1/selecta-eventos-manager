-- Retenciones que hacen los clientes (pedido de JP, 2026-12-06): saber qué retuvo cada cliente,
-- sobre qué base, y qué certificados faltan, para cruzarlo con ContaPyme y la declaración.
--  · Un pago se registra de una vez: lo que llegó al banco + ReteFuente + ReteICA + ReteIVA
--    (filas de factura_abonos con el mismo pago_grupo). Cada retención guarda su base y su tarifa.
--  · La factura guarda subtotal e IVA (de la factura electrónica del correo, o a mano) para calcular bases.
--  · Las tarifas se sugieren con lo que ese cliente retuvo la última vez (no hay tarifas fijas en código).
--  · Un certificado (bimestral o anual) se adjunta a varias retenciones a la vez.

alter table public.facturas_venta
  add column if not exists subtotal numeric check (subtotal is null or subtotal >= 0),
  add column if not exists iva numeric check (iva is null or iva >= 0);

-- Lo que ya llegó por correo con su XML trae base e impuestos.
update public.facturas_venta f
   set subtotal = (c.datos->>'base')::numeric, iva = (c.datos->>'impuestos')::numeric
  from public.facturas_correo c
 where c.factura_id = f.id and f.subtotal is null
   and c.datos ? 'base' and (c.datos->>'base') ~ '^[0-9.]+$' and (c.datos->>'impuestos') ~ '^[0-9.]+$';

alter table public.factura_abonos
  add column if not exists pago_grupo uuid,
  add column if not exists base numeric,
  add column if not exists tarifa numeric;
create index if not exists factura_abonos_grupo_idx on public.factura_abonos (pago_grupo);
create index if not exists factura_abonos_tipo_fecha_idx on public.factura_abonos (tipo, fecha);

-- Base de cada retención sobre una factura: ReteFuente y ReteICA sobre el subtotal, ReteIVA sobre el IVA.
-- Sin subtotal conocido no se inventa: base null.
create or replace function public._fn_base_retencion(p_factura uuid, p_tipo text)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case p_tipo when 'reteiva' then f.iva when 'pago' then null else f.subtotal end
  from public.facturas_venta f where f.id = p_factura;
$$;
revoke execute on function public._fn_base_retencion(uuid, text) from public, anon, authenticated;

-- p: { factura_id, fecha, recibido, metodo, referencia, retefuente, reteica, reteiva, certificado_path, notas }
create or replace function public.fn_registrar_pago_cliente(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_grupo uuid := gen_random_uuid(); v_fact uuid := (p->>'factura_id')::uuid; v_fecha date := coalesce((p->>'fecha')::date, current_date);
        v_saldo numeric; v_total numeric := 0; t text; v numeric; v_base numeric;
begin
  if not public.has_any_role('{admin,comercial,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso para registrar pagos.' using errcode = '42501';
  end if;
  select saldo into v_saldo from public.v_cartera_facturas where id = v_fact and not anulada;
  if v_saldo is null then raise exception 'La factura no existe o está anulada.'; end if;
  foreach t in array array['recibido', 'retefuente', 'reteica', 'reteiva'] loop
    v := coalesce(nullif(p->>t, '')::numeric, 0);
    if v < 0 then raise exception 'Los valores no pueden ser negativos.'; end if;
    v_total := v_total + v;
  end loop;
  if v_total <= 0 then raise exception 'Escribe lo que llegó o lo que retuvo el cliente.'; end if;
  if v_total > v_saldo + 0.5 then
    raise exception 'El pago (% con retenciones) supera el saldo de la factura (%).', round(v_total), round(v_saldo);
  end if;

  if coalesce(nullif(p->>'recibido', '')::numeric, 0) > 0 then
    insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, tipo, pago_grupo, notas, registrado_por)
    values (v_fact, v_fecha, (p->>'recibido')::numeric, coalesce(nullif(p->>'metodo', ''), 'Transferencia'),
            nullif(trim(p->>'referencia'), ''), 'pago', v_grupo, nullif(trim(p->>'notas'), ''), auth.uid());
  end if;
  foreach t in array array['retefuente', 'reteica', 'reteiva'] loop
    v := coalesce(nullif(p->>t, '')::numeric, 0);
    continue when v <= 0;
    v_base := public._fn_base_retencion(v_fact, t);
    insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, tipo, pago_grupo, base, tarifa, certificado_path, registrado_por)
    values (v_fact, v_fecha, v, 'Retención', nullif(trim(p->>'referencia'), ''), t, v_grupo, v_base,
            case when v_base > 0 then round(v / v_base * 100, 3) end, nullif(p->>'certificado_path', ''), auth.uid());
  end loop;
  return v_grupo;
end;
$$;
revoke execute on function public.fn_registrar_pago_cliente(jsonb) from public, anon;
grant execute on function public.fn_registrar_pago_cliente(jsonb) to authenticated;

-- Tarifas que este cliente retuvo la última vez (para sugerirlas). null = nunca ha retenido ese impuesto.
create or replace function public.fn_tarifas_retencion_cliente(p_cliente uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_object_agg(tipo, tarifa), '{}'::jsonb)
  from (
    select distinct on (a.tipo) a.tipo, a.tarifa
    from public.factura_abonos a join public.facturas_venta f on f.id = a.factura_id
    where f.cliente_id = p_cliente and a.tipo <> 'pago' and a.tarifa > 0
      and public.has_any_role('{admin,comercial,finanzas}'::public.user_role[])
    order by a.tipo, a.fecha desc, a.created_at desc
  ) x;
$$;
revoke execute on function public.fn_tarifas_retencion_cliente(uuid) from public, anon;
grant execute on function public.fn_tarifas_retencion_cliente(uuid) to authenticated;

-- Retenciones del período (por fecha del pago), para revisar, pedir certificados y cruzar con contabilidad.
create or replace function public.fn_retenciones_periodo(p_desde date, p_hasta date, p_empresa uuid default null)
returns table (id uuid, fecha date, tipo text, monto numeric, base numeric, tarifa numeric, certificado_path text,
               factura_id uuid, factura text, cliente_id uuid, cliente text, cliente_documento text, emisora text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.id, a.fecha, a.tipo, a.monto, a.base, a.tarifa, a.certificado_path,
         f.id, f.numero, c.id, c.nombre, coalesce(c.nit, c.cedula), e.nombre
  from public.factura_abonos a
  join public.facturas_venta f on f.id = a.factura_id
  join public.clientes c on c.id = f.cliente_id
  join public.empresas_emisoras e on e.id = f.empresa_emisora_id
  where a.tipo <> 'pago' and a.fecha between p_desde and p_hasta
    and (p_empresa is null or f.empresa_emisora_id = p_empresa)
    and public.has_any_role('{admin,finanzas}'::public.user_role[])
  order by c.nombre, a.fecha;
$$;
revoke execute on function public.fn_retenciones_periodo(date, date, uuid) from public, anon;
grant execute on function public.fn_retenciones_periodo(date, date, uuid) to authenticated;

create or replace function public.fn_adjuntar_certificado(p_abonos uuid[], p_path text)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n int;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas adjunta certificados.' using errcode = '42501';
  end if;
  if coalesce(trim(p_path), '') = '' then raise exception 'Falta el archivo del certificado.'; end if;
  update public.factura_abonos set certificado_path = p_path where id = any(p_abonos) and tipo <> 'pago';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.fn_adjuntar_certificado(uuid[], text) from public, anon;
grant execute on function public.fn_adjuntar_certificado(uuid[], text) to authenticated;
