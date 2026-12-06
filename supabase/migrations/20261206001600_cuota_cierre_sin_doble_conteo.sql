-- Diagnóstico 08 · E3: la cuota de cierre se contaba dos veces en el flujo de caja.
--
-- _fn_cuota_cierre crea (o ajusta) la cuota "cierre" con los cargos posteriores cuando el evento ya
-- tiene factura; solo el trigger de facturas_venta liga cuotas a la factura, así que esa cuota quedaba
-- sin factura_id. Si la factura ya incluía esos cargos, fn_flujo_caja sumaba el saldo de la factura y
-- además la cuota.
--
-- 1. Trigger en evento_cuotas: una cuota sin factura de un evento cuyas facturas (no anuladas) ya
--    cubren todas sus cuotas queda ligada a la factura más reciente. Si las facturas no la cubren, la
--    cuota sigue suelta: falta facturarla y el flujo la cuenta como cuota.
-- 2. fn_flujo_caja: de las cuotas sueltas se descuenta lo facturado que no está ligado a ninguna cuota
--    (de la más antigua a la más nueva), así no hay doble conteo aunque falte el enlace.

create or replace function public.trg_cuota_toma_factura()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_fact numeric; v_cuotas numeric; v_fid uuid;
begin
  if new.factura_id is not null or new.estado = 'anulada' then return new; end if;
  select coalesce(sum(valor_total), 0) into v_fact from public.facturas_venta where evento_id = new.evento_id and not anulada;
  if v_fact <= 0 then return new; end if;
  select coalesce(sum(monto), 0) into v_cuotas from public.evento_cuotas
  where evento_id = new.evento_id and estado <> 'anulada' and id <> new.id;
  if v_fact + 1 >= v_cuotas + new.monto then
    select id into v_fid from public.facturas_venta
    where evento_id = new.evento_id and not anulada order by fecha_emision desc nulls last, created_at desc limit 1;
    new.factura_id := v_fid;
  end if;
  return new;
end;
$function$;
revoke execute on function public.trg_cuota_toma_factura() from public, anon;

drop trigger if exists cuota_toma_factura on public.evento_cuotas;
create trigger cuota_toma_factura before insert or update of monto, estado on public.evento_cuotas
for each row execute function public.trg_cuota_toma_factura();

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_flujo_caja()'::regprocedure);
  n := replace(d,
$q$  with cuotas as (
    select 'cobro' tipo, 'cuota' fuente, q.fecha_limite fecha, q.fecha_limite vence,
           q.monto - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), 0) monto,$q$,
$q$  with sueltas as (
    -- Cuotas sin factura; lo facturado que no está ligado a ninguna cuota las va cubriendo (E3).
    select q.*,
           greatest(coalesce((select sum(f.valor_total) from public.facturas_venta f where f.evento_id = q.evento_id and not f.anulada), 0)
                    - coalesce((select sum(q2.monto) from public.evento_cuotas q2
                                where q2.evento_id = q.evento_id and q2.factura_id is not null and q2.estado <> 'anulada'), 0), 0) exceso,
           sum(q.monto) over (partition by q.evento_id order by q.fecha_limite, q.created_at) acumulado
    from public.evento_cuotas q
    where q.factura_id is null and q.estado <> 'anulada'
  ), cuotas as (
    select 'cobro' tipo, 'cuota' fuente, q.fecha_limite fecha, q.fecha_limite vence,
           greatest(q.monto - least(q.monto, greatest(q.exceso - (q.acumulado - q.monto), 0))
                    - coalesce((select sum(a.monto) from public.factura_abonos a where a.cuota_id = q.id), 0), 0) monto,$q$);
  n := replace(n,
$q$    from public.evento_cuotas q join public.eventos e on e.id = q.evento_id$q$,
$q$    from sueltas q join public.eventos e on e.id = q.evento_id$q$);
  if n = d or position('from sueltas q' in n) = 0 or position('with sueltas as' in n) = 0 then
    raise exception 'No se aplicó el cambio en fn_flujo_caja';
  end if;
  execute n;
end $$;

-- Ligar las cuotas sueltas que ya están cubiertas (dispara el trigger).
update public.evento_cuotas set estado = estado where factura_id is null and estado <> 'anulada';
