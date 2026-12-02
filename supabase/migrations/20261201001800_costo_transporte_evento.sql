-- F3.1.6 · Costo real de transporte por evento. Cuando un camión atiende varios eventos en la misma ruta,
-- el costo de la ruta (incluidos los trayectos vacíos y el regreso) se reparte entre sus tramos según el
-- volumen que llevó cada uno y el tiempo que ocupó el camión (por defecto mitad y mitad). Se calcula al
-- aprobar el plan del día. El costo de transporte del evento = lo repartido de las rutas aprobadas, o el
-- estimado de sus tramos si todavía no hay plan; moto y mensajería entran con su costo.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'transporte_peso_volumen_prorrateo', '0.5'::jsonb, 'global', 'Transporte',
       'Peso del volumen al repartir el costo de una ruta entre eventos (el resto va por tiempo)', '0–1', '0.5'::jsonb
where not exists (select 1 from public.parametros where clave = 'transporte_peso_volumen_prorrateo' and alcance = 'global');

create table if not exists public.ruta_costo_eventos (
  ruta_id uuid not null references public.rutas(id) on delete cascade,
  tramo_id uuid not null references public.evento_tramos(id) on delete cascade,
  evento_id uuid not null references public.eventos(id) on delete cascade,
  m3 numeric not null default 0,
  minutos numeric not null default 0,
  peso numeric not null default 0,
  costo numeric not null default 0,
  primary key (ruta_id, tramo_id)
);
alter table public.ruta_costo_eventos enable row level security;
drop policy if exists leer on public.ruta_costo_eventos;
create policy leer on public.ruta_costo_eventos for select
  using (public.has_any_role('{admin,logistica,bodega,comercial,finanzas}'::public.user_role[]));

-- Reparte el costo de las rutas aprobadas de un día entre sus tramos.
create or replace function public._fn_prorratear_dia(p_fecha date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare w numeric := least(greatest(public.fn_param_num('transporte_peso_volumen_prorrateo', 0.5), 0), 1);
begin
  delete from public.ruta_costo_eventos rc using public.rutas ru where ru.id = rc.ruta_id and ru.fecha = p_fecha;

  with entregas as (
    -- Cada entrega o recogida, con la carga que la precede (el optimizador las emite en pares).
    select ru.id ruta_id, ru.costo ruta_costo, rp.tramo_id,
           extract(epoch from (rp.salida_estimada - coalesce(c.llegada_estimada, rp.llegada_estimada))) / 60.0 minutos
    from public.rutas ru
    join public.ruta_paradas rp on rp.ruta_id = ru.id and rp.tipo not in ('cargue', 'regreso') and rp.tramo_id is not null
    left join public.ruta_paradas c on c.ruta_id = ru.id and c.orden = rp.orden - 1 and c.tipo = 'cargue' and c.tramo_id = rp.tramo_id
    where ru.fecha = p_fecha and ru.estado = 'aprobada'
  ), por_tramo as (
    select e.ruta_id, e.ruta_costo, e.tramo_id, t.evento_id,
           count(*) * coalesce(t.volumen_m3, 0) / greatest(t.viajes, 1) m3,
           sum(greatest(e.minutos, 0)) minutos
    from entregas e join public.evento_tramos t on t.id = e.tramo_id
    group by e.ruta_id, e.ruta_costo, e.tramo_id, t.evento_id, t.volumen_m3, t.viajes
  ), pesos as (
    select p.*,
           case when sum(m3) over w_ruta > 0 then m3 / sum(m3) over w_ruta else 1.0 / count(*) over w_ruta end vol_share,
           case when sum(minutos) over w_ruta > 0 then minutos / sum(minutos) over w_ruta else 1.0 / count(*) over w_ruta end tiempo_share
    from por_tramo p
    window w_ruta as (partition by ruta_id)
  )
  insert into public.ruta_costo_eventos (ruta_id, tramo_id, evento_id, m3, minutos, peso, costo)
  select ruta_id, tramo_id, evento_id, round(m3, 2), round(minutos), round(w * vol_share + (1 - w) * tiempo_share, 4),
         round(ruta_costo * (w * vol_share + (1 - w) * tiempo_share))
  from pesos;
end; $$;
revoke execute on function public._fn_prorratear_dia(date) from public, anon, authenticated;

-- Al aprobar el plan del día, se reparte el costo.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_aprobar_plan_dia(date, jsonb)'::regprocedure);
  d := replace(d, $r$  where id = any(v_antes) and not (id = any(v_ahora)) and estado = 'programado';
  return v_n;$r$, $r$  where id = any(v_antes) and not (id = any(v_ahora)) and estado = 'programado';
  perform public._fn_prorratear_dia(p_fecha);
  return v_n;$r$);
  if position('_fn_prorratear_dia' in d) = 0 then raise exception 'No se pudo enganchar el reparto a fn_aprobar_plan_dia'; end if;
  execute d;
end $$;

-- Costo de transporte del evento: real (rutas aprobadas) o estimado (tramos).
create or replace function public.fn_costo_transporte_evento(p_evento_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  with reales as (
    select coalesce(sum(rc.costo), 0) costo, count(distinct rc.ruta_id) rutas, count(distinct rc.tramo_id) tramos
    from public.ruta_costo_eventos rc join public.rutas ru on ru.id = rc.ruta_id
    where rc.evento_id = p_evento_id and ru.estado <> 'cancelada'
  ), fuera_de_ruta as (
    -- Moto y mensajería no van en las rutas de los camiones: su costo es el del tramo.
    select coalesce(sum(costo), 0) costo from public.evento_tramos
    where evento_id = p_evento_id and estado <> 'cancelado' and tipo in ('moto', 'mensajeria')
  ), estimado as (
    select coalesce(sum(costo), 0) costo, count(*) filter (where costo is null and tipo not in ('montaje')) sin_costo
    from public.evento_tramos where evento_id = p_evento_id and estado <> 'cancelado'
  )
  select jsonb_build_object(
    'fuente', case when r.rutas > 0 then 'rutas' when e.costo > 0 then 'estimado' else 'sin_datos' end,
    'costo', case when r.rutas > 0 then r.costo + f.costo else e.costo end,
    'estimado', e.costo, 'real_rutas', r.costo, 'fuera_de_ruta', f.costo,
    'rutas', r.rutas, 'tramos_en_rutas', r.tramos, 'tramos_sin_costo', e.sin_costo)
  from reales r, fuera_de_ruta f, estimado e
  where public.has_any_role('{admin,logistica,bodega,comercial,finanzas}'::public.user_role[]);
$$;
revoke execute on function public.fn_costo_transporte_evento(uuid) from public, anon;
grant execute on function public.fn_costo_transporte_evento(uuid) to authenticated;
