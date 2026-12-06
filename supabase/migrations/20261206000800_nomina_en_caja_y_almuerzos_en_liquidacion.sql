-- Ajustes de finanzas (pedido de JP, 2026-12-06):
--  1. Los almuerzos del equipo (consumos_internos por descontar) de quien está en el personal rotativo se
--     descuentan solos en su liquidación quincenal; al pagarla quedan "descontados".
--  2. El flujo de caja incluye la nómina: liquidaciones sin pagar, turnos trabajados o programados aún sin
--     liquidar (estimados con la misma regla de la liquidación) y la nómina fija mensual (parámetro).

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'nomina_fija_mensual', '0'::jsonb, 'global', 'Finanzas',
       'Nómina fija mensual (empleados de planta, con prestaciones), para el flujo de caja: se paga en dos quincenas', 'COP', '0'::jsonb
where not exists (select 1 from public.parametros where clave = 'nomina_fija_mensual' and alcance = 'global');
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'nomina_dias_pago', '3'::jsonb, 'global', 'Finanzas',
       'Días después del cierre de la quincena en que se paga al personal de eventos (flujo de caja)', 'días', '3'::jsonb
where not exists (select 1 from public.parametros where clave = 'nomina_dias_pago' and alcance = 'global');

-- ── 1. Almuerzos en la liquidación ─────────────────────────────────────────
create table if not exists public.liquidacion_descuentos (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null references public.liquidaciones(id) on delete cascade,
  consumo_id uuid not null unique references public.consumos_internos(id) on delete cascade,
  personal_id uuid not null,
  fecha date not null,
  concepto text not null,
  monto numeric not null check (monto >= 0)
);
create index if not exists liquidacion_descuentos_liq_idx on public.liquidacion_descuentos (liquidacion_id);
alter table public.liquidacion_descuentos enable row level security;
create policy leer on public.liquidacion_descuentos for select using (public.has_any_role('{admin,personal,finanzas}'::public.user_role[]));

-- Almuerzos por descontar (hasta el cierre de la quincena) de las personas que tienen turnos en ella.
create or replace function public._fn_llenar_descuentos(p_liquidacion_id uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare l record; v_n int;
begin
  select * into l from public.liquidaciones where id = p_liquidacion_id;
  delete from public.liquidacion_descuentos where liquidacion_id = l.id;
  insert into public.liquidacion_descuentos (liquidacion_id, consumo_id, personal_id, fecha, concepto, monto)
  select l.id, c.id, c.personal_id, c.fecha,
         'Almuerzo ' || to_char(c.fecha, 'DD/MM') || coalesce(' · ' || p.nombre, coalesce(' · ' || i.nombre, '')),
         round(coalesce(c.costo, 0))
  from public.consumos_internos c
  left join public.platos_catalogo p on p.id = c.receta_id
  left join public.ingredientes_catalogo i on i.id = c.ingrediente_id
  where c.estado = 'por_descontar' and c.personal_id is not null and c.fecha <= l.hasta
    and c.personal_id in (select personal_id from public.liquidacion_lineas where liquidacion_id = l.id)
    and not exists (select 1 from public.liquidacion_descuentos d where d.consumo_id = c.id);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public._fn_llenar_descuentos(uuid) from public, anon, authenticated;

-- Crear y recalcular la liquidación (los dos pasan por fn_llenar_lineas) también traen los almuerzos.
do $$
declare d text := pg_get_functiondef('public.fn_llenar_lineas'::regproc); n text;
begin
  n := replace(d, E'    v_n := v_n + 1;\n  end loop;\n  return v_n;', E'    v_n := v_n + 1;\n  end loop;\n  perform public._fn_llenar_descuentos(l.id);\n  return v_n;');
  if n = d then raise exception 'fn_llenar_lineas: no se aplicó el cambio'; end if;
  execute n;
end $$;

-- Pagar: el comprobante de cada persona es lo trabajado menos sus almuerzos; los almuerzos quedan descontados.
do $$
declare d text := pg_get_functiondef('public.fn_pagar_liquidacion'::regproc); n text;
begin
  n := replace(d,
    E'  perform set_config(''selecta.liquidando'', ''on'', true);\n',
    E'  perform public._fn_llenar_descuentos(p_id);\n'
    || E'  if exists (select 1 from (select personal_id, sum(total) t from public.liquidacion_lineas where liquidacion_id = p_id group by 1) x\n'
    || E'             join (select personal_id, sum(monto) m from public.liquidacion_descuentos where liquidacion_id = p_id group by 1) y using (personal_id)\n'
    || E'             where y.m > x.t) then\n'
    || E'    raise exception ''Los almuerzos de alguien superan lo que trabajó en la quincena: revisa los descuentos.'';\n'
    || E'  end if;\n'
    || E'  perform set_config(''selecta.liquidando'', ''on'', true);\n');
  n := replace(n,
    E'  for r in select personal_id, sum(total) total, count(*) n from public.liquidacion_lineas where liquidacion_id = p_id group by personal_id loop',
    E'  for r in select x.personal_id, x.total - coalesce(y.m, 0) total, x.n, coalesce(y.m, 0) descuento\n'
    || E'           from (select personal_id, sum(total) total, count(*) n from public.liquidacion_lineas where liquidacion_id = p_id group by personal_id) x\n'
    || E'           left join (select personal_id, sum(monto) m from public.liquidacion_descuentos where liquidacion_id = p_id group by 1) y using (personal_id) loop');
  n := replace(n,
    E'|| r.n || '' turno(s)'' ||',
    E'|| r.n || '' turno(s)'' || case when r.descuento > 0 then '' · almuerzos −$'' || to_char(r.descuento, ''FM999G999G999'') else '''' end ||');
  n := replace(n,
    E'  update public.liquidaciones set estado = ''pagada''',
    E'  update public.consumos_internos c set estado = ''descontado'', descontado_at = now(), descontado_por = auth.uid()\n'
    || E'  from public.liquidacion_descuentos d where d.liquidacion_id = p_id and d.consumo_id = c.id and c.estado = ''por_descontar'';\n\n'
    || E'  update public.liquidaciones set estado = ''pagada''');
  if n = d or position('_fn_llenar_descuentos' in n) = 0 or position('r.descuento' in n) = 0 or position('consumos_internos' in n) = 0 then
    raise exception 'fn_pagar_liquidacion: no se aplicó el cambio';
  end if;
  execute n;
end $$;

-- Lista: el total es lo que se paga (neto de almuerzos).
do $$
declare d text := pg_get_functiondef('public.fn_listar_liquidaciones'::regproc); n text;
begin
  n := replace(d,
    E'(select coalesce(sum(total), 0) from public.liquidacion_lineas where liquidacion_id = l.id)',
    E'(select coalesce(sum(total), 0) from public.liquidacion_lineas where liquidacion_id = l.id)\n'
    || E'           - (select coalesce(sum(monto), 0) from public.liquidacion_descuentos where liquidacion_id = l.id)');
  if n = d then raise exception 'fn_listar_liquidaciones: no se aplicó el cambio'; end if;
  execute n;
end $$;

create or replace function public.fn_descuentos_liquidacion(p_id uuid)
returns table (id uuid, consumo_id uuid, personal_id uuid, fecha date, concepto text, monto numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select d.id, d.consumo_id, d.personal_id, d.fecha, d.concepto, d.monto
  from public.liquidacion_descuentos d
  where d.liquidacion_id = p_id and public.has_any_role('{admin,personal,finanzas}'::public.user_role[])
  order by d.personal_id, d.fecha;
$$;
revoke execute on function public.fn_descuentos_liquidacion(uuid) from public, anon;
grant execute on function public.fn_descuentos_liquidacion(uuid) to authenticated;

-- Un almuerzo que va en una liquidación pagada no se marca ni se borra a mano (ya lo cubre el estado
-- 'descontado'); uno en una liquidación en borrador, si finanzas lo marca a mano, sale al recalcular.

-- ── 2. Nómina en el flujo de caja ──────────────────────────────────────────
-- Fecha de pago de una quincena que cierra el 15 o el último día del mes.
create or replace function public._fn_cierre_quincena(p_fecha date)
returns date
language sql
immutable
as $$
  select case when extract(day from p_fecha) <= 15 then date_trunc('month', p_fecha)::date + 14
              else (date_trunc('month', p_fecha) + interval '1 month - 1 day')::date end;
$$;
revoke execute on function public._fn_cierre_quincena(date) from public, anon, authenticated;

do $$
declare d text := pg_get_functiondef('public.fn_flujo_caja'::regproc); n text;
begin
  n := replace(d,
    E'  ), todos as (\n    select * from cuotas where monto > 0 union all select * from cartera union all select * from pagos\n  )',
    E'  ), nomina_liq as (\n'
    || E'    -- Liquidaciones armadas y sin pagar: lo que se va a pagar (neto de almuerzos).\n'
    || E'    select ''pago'' tipo, ''nomina'' fuente,\n'
    || E'           greatest(l.hasta + public.fn_param_num(''nomina_dias_pago'', 3)::int, v_hoy) fecha, l.hasta + public.fn_param_num(''nomina_dias_pago'', 3)::int vence,\n'
    || E'           (select coalesce(sum(total), 0) from public.liquidacion_lineas where liquidacion_id = l.id)\n'
    || E'             - (select coalesce(sum(monto), 0) from public.liquidacion_descuentos where liquidacion_id = l.id) monto,\n'
    || E'           ''Liquidación '' || to_char(l.desde, ''DD/MM'') || ''–'' || to_char(l.hasta, ''DD/MM'') descripcion, null::uuid empresa_id\n'
    || E'    from public.liquidaciones l where l.estado = ''borrador''\n'
    || E'  ), nomina_turnos as (\n'
    || E'    -- Turnos trabajados o programados que aún no están en una liquidación (estimado con la regla de la liquidación).\n'
    || E'    select ''pago'' tipo, ''nomina'' fuente, greatest(q + public.fn_param_num(''nomina_dias_pago'', 3)::int, v_hoy) fecha,\n'
    || E'           q + public.fn_param_num(''nomina_dias_pago'', 3)::int vence, sum(m) monto,\n'
    || E'           ''Personal de eventos · quincena al '' || to_char(q, ''DD/MM'') || '' (estimado)'' descripcion, null::uuid empresa_id\n'
    || E'    from (\n'
    || E'      select public._fn_cierre_quincena(e.fecha_evento) q,\n'
    || E'             (select (j->>''base'')::numeric + (j->>''pago_extra'')::numeric + (j->>''recargos'')::numeric\n'
    || E'              from (select public.fn_calcular_linea_liquidacion(x.id) j) z) m\n'
    || E'      from public.evento_personal x join public.eventos e on e.id = x.evento_id\n'
    || E'      where coalesce(e.estado, '''') <> ''cancelado'' and not x.ausente and coalesce(x.estado_pago, ''pendiente'') <> ''pagado''\n'
    || E'        and e.fecha_evento <= v_hoy + 70\n'
    || E'        and not exists (select 1 from public.liquidacion_lineas o where o.evento_personal_id = x.id)\n'
    || E'    ) t group by q having sum(m) > 0\n'
    || E'  ), nomina_fija as (\n'
    || E'    select ''pago'' tipo, ''nomina_fija'' fuente, q fecha, q vence, round(public.fn_param_num(''nomina_fija_mensual'', 0) / 2) monto,\n'
    || E'           ''Nómina fija · quincena al '' || to_char(q, ''DD/MM'') descripcion, null::uuid empresa_id\n'
    || E'    from (select distinct public._fn_cierre_quincena(g::date) q from generate_series(v_hoy, v_hoy + 70, interval ''1 day'') g) s\n'
    || E'    where public.fn_param_num(''nomina_fija_mensual'', 0) > 0\n'
    || E'  ), todos as (\n'
    || E'    select * from cuotas where monto > 0 union all select * from cartera union all select * from pagos\n'
    || E'    union all select * from nomina_liq where monto > 0 union all select * from nomina_turnos union all select * from nomina_fija\n'
    || E'  )');
  if n = d then raise exception 'fn_flujo_caja: no se aplicó el cambio'; end if;
  execute n;
end $$;
