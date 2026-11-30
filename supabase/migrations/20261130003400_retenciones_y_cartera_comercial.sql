-- Retenciones como forma de abono (F1.5.5) y cartera por comercial (F1.5.6).
-- La retención cuenta como abono (cierra el saldo de quien retiene) pero se
-- distingue del pago y guarda el certificado.

alter table public.factura_abonos
  add column if not exists tipo text not null default 'pago',
  add column if not exists certificado_path text;
alter table public.factura_abonos drop constraint if exists factura_abonos_tipo_check;
alter table public.factura_abonos add constraint factura_abonos_tipo_check
  check (tipo in ('pago', 'retefuente', 'reteica', 'reteiva'));

-- Vista de cartera: + lo retenido y el comercial (del evento → cotización).
create or replace view public.v_cartera_facturas with (security_invoker = true) as
 select f.id,
    f.empresa_emisora_id,
    e.nombre as emisora,
    f.cliente_id,
    c.nombre as cliente_nombre,
    coalesce(c.nit, c.cedula) as cliente_documento,
    f.evento_id,
    f.numero,
    f.fecha_emision,
    f.dias_credito,
    (f.fecha_emision + f.dias_credito) as fecha_vencimiento,
    f.valor_total,
    coalesce(ab.abonado, 0::numeric) as abonado,
    (f.valor_total - coalesce(ab.abonado, 0::numeric)) as saldo,
    (current_date - f.fecha_emision) as edad_dias,
    greatest(0, ((current_date - f.fecha_emision) - f.dias_credito)) as dias_mora,
    fn_cartera_tramo((current_date - f.fecha_emision), f.dias_credito) as tramo,
    f.anulada,
    f.notas,
    f.created_at,
    coalesce(ab.retenido, 0::numeric) as retenido,
    co.comercial_id,
    p.nombre as comercial_nombre
   from facturas_venta f
     join empresas_emisoras e on e.id = f.empresa_emisora_id
     join clientes c on c.id = f.cliente_id
     left join lateral ( select sum(a.monto) as abonado,
                                sum(a.monto) filter (where a.tipo <> 'pago') as retenido
           from factura_abonos a
          where a.factura_id = f.id) ab on true
     left join eventos ev on ev.id = f.evento_id
     left join cotizacion_versiones cv on cv.id = ev.cotizacion_version_id
     left join cotizaciones co on co.id = cv.cotizacion_id
     left join perfiles p on p.user_id = co.comercial_id;
