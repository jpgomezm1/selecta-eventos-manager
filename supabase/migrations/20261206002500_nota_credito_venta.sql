-- B1 (ola B) · Nota crédito de venta. Antes no existía: la cartera quedaba inflada cuando una factura
-- se corregía con nota crédito. Se registra como un abono de tipo 'nota_credito' sobre la factura:
-- baja el saldo con las mismas reglas de los pagos (no puede pasar el saldo, la factura anulada no la
-- recibe), pero NO es plata que entró (no concilia con el banco, no paga comisión) ni es retención.

alter table public.factura_abonos drop constraint factura_abonos_tipo_check;
alter table public.factura_abonos add constraint factura_abonos_tipo_check
  check (tipo = any (array['pago', 'retefuente', 'reteica', 'reteiva', 'nota_credito']));

-- Lo que antes decía "todo lo que no es pago es retención" ahora nombra las retenciones.
do $$
declare f text; d text; n text;
begin
  foreach f in array array['fn_stats_gerencia', 'fn_tarifas_retencion_cliente', 'fn_adjuntar_certificado', 'fn_retenciones_periodo'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f;
    n := replace(d, $q$tipo <> 'pago'$q$, $q$tipo in ('retefuente', 'reteica', 'reteiva')$q$);
    if n = d then raise exception 'No se aplicó el cambio en %', f; end if;
    execute n;
  end loop;

  -- La comisión se paga sobre lo cobrado: la nota crédito no es cobro.
  d := pg_get_functiondef('public.fn_comisiones_detalle'::regproc);
  n := replace(d,
$q$  join public.factura_abonos a on a.fecha >= p.desde and a.fecha < p.hasta$q$,
$q$  join public.factura_abonos a on a.fecha >= p.desde and a.fecha < p.hasta and coalesce(a.tipo, 'pago') <> 'nota_credito'$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_comisiones_detalle'; end if;
  execute n;
end $$;

create or replace view public.v_cartera_facturas as
 SELECT f.id,
    f.empresa_emisora_id,
    e.nombre AS emisora,
    f.cliente_id,
    c.nombre AS cliente_nombre,
    COALESCE(c.nit, c.cedula) AS cliente_documento,
    f.evento_id,
    f.numero,
    f.fecha_emision,
    f.dias_credito,
    (f.fecha_emision + f.dias_credito) AS fecha_vencimiento,
    f.valor_total,
    COALESCE(ab.abonado, (0)::numeric) AS abonado,
    (f.valor_total - COALESCE(ab.abonado, (0)::numeric)) AS saldo,
    (CURRENT_DATE - f.fecha_emision) AS edad_dias,
    GREATEST(0, ((CURRENT_DATE - f.fecha_emision) - f.dias_credito)) AS dias_mora,
    fn_cartera_tramo((CURRENT_DATE - f.fecha_emision), f.dias_credito) AS tramo,
    f.anulada,
    f.notas,
    f.created_at,
    COALESCE(ab.retenido, (0)::numeric) AS retenido,
    co.comercial_id,
    p.nombre AS comercial_nombre,
    COALESCE(ab.nota_credito, (0)::numeric) AS nota_credito
   FROM (((((((facturas_venta f
     JOIN empresas_emisoras e ON ((e.id = f.empresa_emisora_id)))
     JOIN clientes c ON ((c.id = f.cliente_id)))
     LEFT JOIN LATERAL ( SELECT sum(a.monto) AS abonado,
            sum(a.monto) FILTER (WHERE (a.tipo = ANY (ARRAY['retefuente'::text, 'reteica'::text, 'reteiva'::text]))) AS retenido,
            sum(a.monto) FILTER (WHERE (a.tipo = 'nota_credito'::text)) AS nota_credito
           FROM factura_abonos a
          WHERE (a.factura_id = f.id)) ab ON (true))
     LEFT JOIN eventos ev ON ((ev.id = f.evento_id)))
     LEFT JOIN cotizacion_versiones cv ON ((cv.id = ev.cotizacion_version_id)))
     LEFT JOIN cotizaciones co ON ((co.id = cv.cotizacion_id)))
     LEFT JOIN perfiles p ON ((p.user_id = co.comercial_id)));

-- Registrar la nota crédito (admin y finanzas). El número es el de la nota en la DIAN.
create or replace function public.fn_registrar_nota_credito_venta(p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_fact uuid := (p->>'factura_id')::uuid; v_valor numeric := nullif(p->>'valor', '')::numeric;
        v_numero text := nullif(trim(p->>'numero'), ''); v_motivo text := nullif(trim(p->>'motivo'), '');
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas registra notas crédito.' using errcode = '42501';
  end if;
  if v_numero is null then raise exception 'Escribe el número de la nota crédito.' using errcode = '22023'; end if;
  if coalesce(v_valor, 0) <= 0 then raise exception 'El valor de la nota crédito tiene que ser mayor que cero.' using errcode = '22023'; end if;
  if v_motivo is null then raise exception 'Escribe el motivo de la nota crédito.' using errcode = '22023'; end if;
  if exists (select 1 from public.factura_abonos a join public.facturas_venta f on f.id = a.factura_id
             where a.tipo = 'nota_credito' and public.fn_mismo_numero_factura(a.referencia, v_numero)
               and f.empresa_emisora_id = (select empresa_emisora_id from public.facturas_venta where id = v_fact)) then
    raise exception 'La nota crédito % ya está registrada.', v_numero using errcode = '22023';
  end if;
  insert into public.factura_abonos (factura_id, fecha, monto, metodo, referencia, tipo, notas, registrado_por)
  values (v_fact, coalesce((p->>'fecha')::date, current_date), v_valor, 'Nota crédito', v_numero, 'nota_credito', v_motivo, auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.fn_registrar_nota_credito_venta(jsonb) from public, anon;
grant execute on function public.fn_registrar_nota_credito_venta(jsonb) to authenticated;
