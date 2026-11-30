-- Tramo "1-30" de cartera (backlog F0.2.16).
--
-- Los tramos se miden sobre la EDAD de la factura, como en la planilla del
-- cliente (ver 20260823001000_cartera.sql). Con plazo de 30 días eso cuadra:
-- una factura vencida siempre tiene más de 30 días de edad. Pero con plazo
-- menor (contado, 8, 15 días) una factura vencida de 5 días caía en "31-60".
-- Ahora una factura vencida con edad ≤ 30 va al tramo "1-30".
-- En el resumen por cliente se suma a la columna t31_60 ("hasta 60 días")
-- para no cambiar la forma de la matriz.

create or replace function public.fn_cartera_tramo(p_edad_dias integer, p_dias_credito integer default 30)
returns text
language sql
immutable
set search_path = public, pg_temp
as $function$
  select case
    when p_edad_dias is null                        then 'corriente'
    when p_edad_dias < coalesce(p_dias_credito, 30) then 'corriente'
    when p_edad_dias <=  30 then '1-30'
    when p_edad_dias <=  60 then '31-60'
    when p_edad_dias <=  90 then '61-90'
    when p_edad_dias <= 120 then '91-120'
    when p_edad_dias <= 150 then '121-150'
    else '>150'
  end;
$function$;

create or replace function public.fn_cartera_resumen(p_fecha_corte date default current_date, p_empresa_id uuid default null)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $function$
declare
  v_out jsonb;
begin
  p_fecha_corte := coalesce(p_fecha_corte, current_date);
  with base as (
    select
      f.id, f.cliente_id, f.numero, f.fecha_emision, f.valor_total, f.dias_credito,
      c.nombre as cliente_nombre,
      coalesce(c.nit, c.cedula) as cliente_documento,
      e.nombre as emisora,
      f.valor_total - coalesce((
        select sum(a.monto) from public.factura_abonos a
        where a.factura_id = f.id and a.fecha <= p_fecha_corte
      ), 0) as saldo,
      (p_fecha_corte - f.fecha_emision) as edad
    from public.facturas_venta f
    join public.clientes c          on c.id = f.cliente_id
    join public.empresas_emisoras e on e.id = f.empresa_emisora_id
    where not f.anulada
      and f.fecha_emision <= p_fecha_corte
      and (p_empresa_id is null or f.empresa_emisora_id = p_empresa_id)
  ),
  viva as (
    select *, public.fn_cartera_tramo(edad, dias_credito) as tramo
    from base where saldo > 0.005
  ),
  por_cliente as (
    select
      cliente_id, cliente_nombre, cliente_documento, emisora,
      sum(saldo)                                                     as total,
      sum(saldo) filter (where tramo = 'corriente')                  as corriente,
      sum(saldo) filter (where tramo in ('1-30','31-60'))            as t31_60,
      sum(saldo) filter (where tramo = '61-90')                      as t61_90,
      sum(saldo) filter (where tramo in ('91-120','121-150','>150')) as t_mas_90,
      sum(saldo) filter (where tramo <> 'corriente')                 as vencido,
      sum(saldo) filter (where tramo in ('61-90','91-120','121-150','>150')) as critico
    from viva
    group by cliente_id, cliente_nombre, cliente_documento, emisora
  ),
  con_riesgo as (
    select *,
      case
        when coalesce(critico, 0) > 0 then 'CRITICO'
        when coalesce(vencido, 0) > 0 then 'VIGILANCIA'
        else 'SANO'
      end as estado_riesgo,
      case when total > 0 then coalesce(vencido, 0) / total else 0 end as pct_vencido
    from por_cliente
  ),
  totales as (
    select
      coalesce(sum(saldo), 0)                                     as cartera_total,
      coalesce(sum(saldo) filter (where tramo = 'corriente'), 0)  as corriente,
      coalesce(sum(saldo) filter (where tramo <> 'corriente'), 0) as vencida,
      coalesce(sum(saldo) filter (where tramo in ('61-90','91-120','121-150','>150')), 0) as critica,
      count(*)                                                     as facturas
    from viva
  )
  select jsonb_build_object(
    'fecha_corte', p_fecha_corte,
    'totales', (
      select jsonb_build_object(
        'cartera_total', t.cartera_total,
        'corriente',     t.corriente,
        'vencida',       t.vencida,
        'critica',       t.critica,
        'facturas',      t.facturas,
        'clientes',      (select count(*) from con_riesgo),
        'clientes_criticos', (select count(*) from con_riesgo where estado_riesgo = 'CRITICO'),
        'pct_corriente', case when t.cartera_total > 0 then t.corriente / t.cartera_total else 0 end,
        'pct_vencida',   case when t.cartera_total > 0 then t.vencida   / t.cartera_total else 0 end,
        'pct_critica',   case when t.cartera_total > 0 then t.critica   / t.cartera_total else 0 end
      ) from totales t
    ),
    'composicion', (
      select coalesce(jsonb_agg(jsonb_build_object('tramo', tramo, 'valor', valor) order by orden), '[]'::jsonb)
      from (
        select tramo, sum(saldo) as valor,
               case tramo when 'corriente' then 1 when '1-30' then 2 when '31-60' then 3
                          when '61-90' then 4 when '91-120' then 5 when '121-150' then 6 else 7 end as orden
        from viva group by tramo
      ) x
    ),
    'por_cliente', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'cliente_id', cliente_id, 'nombre', cliente_nombre, 'documento', cliente_documento,
        'emisora', emisora, 'total', total,
        'corriente', coalesce(corriente, 0), 't31_60', coalesce(t31_60, 0),
        't61_90', coalesce(t61_90, 0), 't_mas_90', coalesce(t_mas_90, 0),
        'vencido', coalesce(vencido, 0), 'critico', coalesce(critico, 0),
        'pct_vencido', pct_vencido, 'estado_riesgo', estado_riesgo
      ) order by total desc), '[]'::jsonb)
      from con_riesgo
    )
  ) into v_out;
  return v_out;
end;
$function$;

revoke execute on function public.fn_cartera_resumen(date, uuid) from public, anon;
grant execute on function public.fn_cartera_resumen(date, uuid) to authenticated;
