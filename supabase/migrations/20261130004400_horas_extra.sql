-- F2.1.7 · Horas extra: si la salida real supera la hora cotizada, consumo "hora extra"
-- por cargo al cliente (precio de lista) y pago extra a la persona.
-- Se aplica con un botón (previa primero), es idempotente por cupo y se bloquea si el
-- evento ya está facturado (lo valida el mismo flujo de consumos).

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select * from (values
  ('hora_extra_tolerancia_min', '15'::jsonb, 'global', 'Eventos', 'Minutos después de la hora cotizada que no cuentan como hora extra', 'minutos', '15'::jsonb),
  ('hora_extra_fraccion_min', '30'::jsonb, 'global', 'Eventos', 'Las horas extra se cuentan en bloques de estos minutos, redondeando hacia arriba', 'minutos', '30'::jsonb)
) v(clave, valor, alcance, area, descripcion, unidad, def)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

alter table public.evento_personal
  add column if not exists horas_extra numeric not null default 0,
  add column if not exists pago_extra numeric not null default 0;

-- Consumo generado desde un cupo (sin FK a propósito: evita embeds ambiguos).
alter table public.evento_cargos_adicionales add column if not exists cupo_id uuid;
create unique index if not exists evento_cargos_hora_extra_cupo_uk
  on public.evento_cargos_adicionales (cupo_id) where cupo_id is not null;

-- Valor de la hora extra que se le paga a la persona.
create or replace function public.fn_pago_hora_extra_persona(p_personal_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(tarifa_hora_extra, case modalidad_cobro
           when 'por_hora' then tarifa
           when 'jornada_9h' then round(tarifa / 9)
           when 'jornada_10h' then round(tarifa / 10)
           when 'jornada_hasta_10h' then round(tarifa / 10)
           when 'jornada_nocturna' then round(tarifa / 9)
           else null end)
  from public.personal where id = p_personal_id;
$$;
revoke execute on function public.fn_pago_hora_extra_persona(uuid) from public, anon, authenticated;

create or replace function public.fn_puede_horas_extra(p_evento_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_any_role('{admin,comercial,operaciones}'::public.user_role[]) or public.es_encargado_evento(p_evento_id);
$$;
revoke execute on function public.fn_puede_horas_extra(uuid) from public, anon;
grant execute on function public.fn_puede_horas_extra(uuid) to authenticated;

-- Previa por persona.
create or replace function public.fn_previa_horas_extra(p_evento_id uuid)
returns table (
  evento_personal_id uuid, nombre text, cargo text, cupo_id uuid, personal_costo_id uuid,
  fin_cotizado timestamptz, salida timestamptz, minutos_extra int, horas_extra numeric,
  precio_hora_cliente numeric, pago_hora numeric, pago_extra numeric
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_tol int := coalesce((public.get_parametro('hora_extra_tolerancia_min', '{}'::jsonb))::int, 15);
  v_frac int := greatest(coalesce((public.get_parametro('hora_extra_fraccion_min', '{}'::jsonb))::int, 30), 1);
  v_cli uuid := public.fn_cliente_de_evento(p_evento_id);
begin
  if not public.fn_puede_horas_extra(p_evento_id) then
    raise exception 'Solo el encargado, comercial u operaciones calculan las horas extra.' using errcode = '42501';
  end if;
  return query
  with base as (
    select ep.id, p.id as personal_id, p.nombre_completo, coalesce(c.cargo, p.rol) as cargo, c.id as cupo_id, c.personal_costo_id,
           e.fecha_evento, ep.hora_inicio, ep.hora_fin,
           coalesce((select marcado_at from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'salida' and m.origen = 'capitan'),
                    (select marcado_at from public.evento_personal_marcas m where m.evento_personal_id = ep.id and m.tipo = 'salida' and m.origen = 'link')) as salida
    from public.evento_personal ep
    join public.personal p on p.id = ep.personal_id
    join public.eventos e on e.id = ep.evento_id
    left join public.evento_cupos_personal c on c.id = ep.cupo_id
    where ep.evento_id = p_evento_id and not ep.ausente
  ), fin as (
    select b.*,
           case when b.hora_fin is null then null
                else ((b.fecha_evento + case when b.hora_inicio is not null and b.hora_fin <= b.hora_inicio then 1 else 0 end) + b.hora_fin) at time zone 'America/Bogota'
           end as fin_cot
    from base b
  ), calc as (
    select f.*, case when f.salida is null or f.fin_cot is null then 0
                     else greatest(0, floor(extract(epoch from f.salida - f.fin_cot) / 60))::int end as min_extra
    from fin f
  ), horas as (
    select c.*, case when c.min_extra <= v_tol then 0::numeric
                     else (ceil(c.min_extra::numeric / v_frac) * v_frac / 60.0)::numeric(6,2) end as h_extra
    from calc c
  )
  select h.id, h.nombre_completo, h.cargo, h.cupo_id, h.personal_costo_id, h.fin_cot, h.salida, h.min_extra, h.h_extra,
         case when h.personal_costo_id is null then null
              else public.fn_precio_para_cliente(v_cli, 'personal', h.personal_costo_id, public.fn_precio_hora_extra(h.personal_costo_id)) end,
         public.fn_pago_hora_extra_persona(h.personal_id),
         round(h.h_extra * coalesce(public.fn_pago_hora_extra_persona(h.personal_id), 0))
  from horas h
  order by h.h_extra desc, h.cargo, h.nombre_completo;
end;
$$;
revoke execute on function public.fn_previa_horas_extra(uuid) from public, anon;
grant execute on function public.fn_previa_horas_extra(uuid) to authenticated;

-- Aplicar: guarda horas y pago extra por persona y deja un consumo por cupo (cargo).
create or replace function public.fn_aplicar_horas_extra(p_evento_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r record; v_cargos int := 0; v_total numeric := 0; v_sin_precio text[] := '{}'; v_id uuid;
begin
  if not public.fn_puede_horas_extra(p_evento_id) then
    raise exception 'Solo el encargado, comercial u operaciones aplican las horas extra.' using errcode = '42501';
  end if;
  if exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada) then
    raise exception 'El evento ya está facturado.' using errcode = '22023';
  end if;

  drop table if exists _hx;
  create temp table _hx on commit drop as select * from public.fn_previa_horas_extra(p_evento_id);

  update public.evento_personal ep
     set horas_extra = h.horas_extra, pago_extra = coalesce(h.pago_extra, 0)
    from _hx h where h.evento_personal_id = ep.id;
  update public.evento_personal set horas_extra = 0, pago_extra = 0 where evento_id = p_evento_id and ausente;

  for r in
    select cupo_id, personal_costo_id, max(cargo) cargo, sum(horas_extra) horas, max(precio_hora_cliente) precio
    from _hx where cupo_id is not null group by cupo_id, personal_costo_id
  loop
    if r.horas <= 0 then
      delete from public.evento_cargos_adicionales where cupo_id = r.cupo_id;
    elsif r.precio is null then
      v_sin_precio := v_sin_precio || r.cargo;
      delete from public.evento_cargos_adicionales where cupo_id = r.cupo_id;
    else
      select id into v_id from public.evento_cargos_adicionales where cupo_id = r.cupo_id;
      if v_id is null then
        insert into public.evento_cargos_adicionales (evento_id, tipo, item_id, cupo_id, concepto, cantidad, precio_unitario, notas)
        values (p_evento_id, 'hora_extra', r.personal_costo_id, r.cupo_id, 'Hora extra · ' || r.cargo, r.horas, r.precio,
                'Calculado con la salida real del personal');
      else
        update public.evento_cargos_adicionales set cantidad = r.horas, precio_unitario = r.precio where id = v_id;
      end if;
      v_cargos := v_cargos + 1;
      v_total := v_total + r.horas * r.precio;
    end if;
  end loop;

  return jsonb_build_object(
    'cargos', v_cargos,
    'cobro_cliente', v_total,
    'horas', (select coalesce(sum(horas_extra), 0) from _hx),
    'pago_personal', (select coalesce(sum(pago_extra), 0) from _hx),
    'sin_precio', to_jsonb(v_sin_precio),
    'sin_cargo_cotizado', (select count(*) from _hx where cupo_id is null and horas_extra > 0)
  );
end;
$$;
revoke execute on function public.fn_aplicar_horas_extra(uuid) from public, anon;
grant execute on function public.fn_aplicar_horas_extra(uuid) to authenticated;
