-- Conciliación bancaria (pedido de JP, 2026-12-06). Se sube el extracto del banco (hoy Bancolombia CSV:
-- cuenta, oficina, -, AAAAMMDD, -, valor, código, descripción, -) y cada movimiento se explica:
--  · entrada  → un pago de cliente ya registrado (factura_abonos tipo 'pago', por pago_grupo),
--               o se registra el pago ahí mismo y queda conciliado;
--  · salida   → cuentas por pagar pagadas, una liquidación de nómina o pagos de nómina sueltos;
--  · cargos del banco (4x1000, intereses, comisiones) se reconocen solos al importar;
--  · lo demás se explica a mano (traslado entre cuentas, otro) con nota.
-- Y al revés: lo registrado en la app que no aparece en el banco.
-- Importar es idempotente: la huella incluye el orden entre filas idénticas del mismo día.

create table if not exists public.cuentas_bancarias (
  id uuid primary key default gen_random_uuid(),
  empresa_emisora_id uuid not null references public.empresas_emisoras(id),
  banco text not null default 'Bancolombia',
  numero text not null unique,
  nombre text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.cuentas_bancarias enable row level security;
drop policy if exists finanzas_todo on public.cuentas_bancarias;
create policy finanzas_todo on public.cuentas_bancarias for all to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]))
  with check (public.has_any_role('{admin,finanzas}'::public.user_role[]));

create table if not exists public.banco_movimientos (
  id uuid primary key default gen_random_uuid(),
  cuenta_id uuid not null references public.cuentas_bancarias(id) on delete cascade,
  fecha date not null,
  valor numeric not null,
  codigo text,
  descripcion text not null default '',
  oficina text,
  huella text not null unique,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'conciliado')),
  clase text check (clase in ('cobro', 'pago_proveedor', 'nomina', 'gmf', 'intereses', 'comision', 'traslado', 'otro')),
  abono_ids uuid[] not null default '{}',
  cxp_ids uuid[] not null default '{}',
  liquidacion_id uuid references public.liquidaciones(id) on delete set null,
  registro_pago_ids uuid[] not null default '{}',
  notas text,
  conciliado_por uuid,
  conciliado_at timestamptz,
  importado_por uuid,
  created_at timestamptz not null default now()
);
create index if not exists banco_mov_cuenta_fecha_idx on public.banco_movimientos (cuenta_id, fecha);
create index if not exists banco_mov_abonos_idx on public.banco_movimientos using gin (abono_ids);
create index if not exists banco_mov_cxp_idx on public.banco_movimientos using gin (cxp_ids);
alter table public.banco_movimientos enable row level security;
drop policy if exists finanzas_leer on public.banco_movimientos;
create policy finanzas_leer on public.banco_movimientos for select to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]));

create or replace function public._fn_exigir_finanzas()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas concilia el banco.' using errcode = '42501';
  end if;
end $$;
revoke execute on function public._fn_exigir_finanzas() from public, anon;
grant execute on function public._fn_exigir_finanzas() to authenticated;

-- Cargos y abonos propios del banco: se explican solos.
create or replace function public._fn_clase_banco(p_codigo text, p_desc text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_desc ilike '%4X1000%' or p_desc ilike '%GRAVAMEN%' then 'gmf'
    when p_desc ilike '%INTERES%' then 'intereses'
    when p_desc ilike '%COMISION%' or p_desc ilike '%CUOTA MANEJO%' or p_desc ilike '%IVA COBRO%' or p_desc ilike '%COBRO SERVICIO%' then 'comision'
  end;
$$;
revoke execute on function public._fn_clase_banco(text, text) from public, anon;

-- p_filas: [{fecha:'2026-12-04', valor: 9447300, codigo:'5376', descripcion:'PAGO DE PROV ...', oficina:'625'}]
create or replace function public.fn_importar_extracto(p_cuenta uuid, p_filas jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_total int; v_nuevos int; v_auto int;
begin
  perform public._fn_exigir_finanzas();
  if not exists (select 1 from public.cuentas_bancarias where id = p_cuenta) then
    raise exception 'La cuenta bancaria no existe.';
  end if;
  with filas as (
    select (x->>'fecha')::date as fecha, (x->>'valor')::numeric as valor, nullif(trim(x->>'codigo'), '') as codigo,
           coalesce(trim(regexp_replace(x->>'descripcion', '\s+', ' ', 'g')), '') as descripcion, nullif(trim(x->>'oficina'), '') as oficina
    from jsonb_array_elements(p_filas) x
  ), numeradas as (
    select f.*, row_number() over (partition by fecha, valor, codigo, descripcion order by fecha) as n from filas f
  ), ins as (
    insert into public.banco_movimientos (cuenta_id, fecha, valor, codigo, descripcion, oficina, huella, estado, clase, notas, conciliado_at, importado_por)
    select p_cuenta, fecha, valor, codigo, descripcion, oficina,
           md5(p_cuenta::text || '|' || fecha || '|' || valor || '|' || coalesce(codigo, '') || '|' || descripcion || '|' || n),
           case when public._fn_clase_banco(codigo, descripcion) is not null then 'conciliado' else 'pendiente' end,
           public._fn_clase_banco(codigo, descripcion),
           case when public._fn_clase_banco(codigo, descripcion) is not null then 'Cargo o abono del banco (automático)' end,
           case when public._fn_clase_banco(codigo, descripcion) is not null then now() end,
           auth.uid()
    from numeradas
    on conflict (huella) do nothing
    returning estado
  )
  select (select count(*) from filas), count(*), count(*) filter (where estado = 'conciliado') into v_total, v_nuevos, v_auto from ins;
  return jsonb_build_object('filas', v_total, 'nuevos', v_nuevos, 'repetidos', v_total - v_nuevos, 'cargos_banco', v_auto);
end $$;
revoke execute on function public.fn_importar_extracto(uuid, jsonb) from public, anon;
grant execute on function public.fn_importar_extracto(uuid, jsonb) to authenticated;

-- Texto del extracto sin el prefijo del banco, para comparar con el nombre del tercero.
create or replace function public._fn_texto_tercero(p_desc text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select upper(trim(regexp_replace(coalesce(p_desc, ''),
    '^(PAGO DE PROV|PAGO A PROV|PAGO PROV|PAGO DE NOMI|PAGO NOMINA|TRANSFERENCIA (DE|A|CTA)( SUC VIRTUAL)?|TRANSF(\.|ERENCIA)?|CONSIGNACION( NAL)?|ABONO|PAGO)\s+', '', 'i')));
$$;
revoke execute on function public._fn_texto_tercero(text) from public, anon;

create or replace function public._fn_parecido(p_nombre text, p_texto text)
returns numeric language sql immutable set search_path = public, extensions, pg_temp as $$
  select case when coalesce(p_texto, '') = '' or coalesce(p_nombre, '') = '' then 0
    else round(greatest(
      extensions.similarity(left(upper(p_nombre), greatest(length(p_texto), 6)), p_texto),
      extensions.word_similarity(p_texto, upper(p_nombre)))::numeric, 2) end;
$$;
revoke execute on function public._fn_parecido(text, text) from public, anon;

-- Abonos, cuentas por pagar y pagos de nómina que ya están en un movimiento conciliado.
create or replace function public._fn_ya_conciliado(p_tipo text, p_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.banco_movimientos m
    where m.estado = 'conciliado' and case p_tipo
      when 'abono' then p_id = any(m.abono_ids)
      when 'cxp' then p_id = any(m.cxp_ids)
      when 'liquidacion' then m.liquidacion_id = p_id
      when 'registro' then p_id = any(m.registro_pago_ids) end);
$$;
revoke execute on function public._fn_ya_conciliado(text, uuid) from public, anon;

-- Candidatos para cada movimiento pendiente del rango, de mejor a peor (máx. 4).
-- tipo: 'pago' (pago de cliente registrado), 'factura' (factura abierta del cliente: registrar el pago),
--       'cxp', 'liquidacion', 'registro' (pago de nómina suelto).
create or replace function public.fn_conciliacion_sugerencias(p_cuenta uuid, p_desde date, p_hasta date)
returns table (movimiento_id uuid, candidatos jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m record; v_emp uuid; v_txt text; c jsonb;
begin
  perform public._fn_exigir_finanzas();
  select empresa_emisora_id into v_emp from public.cuentas_bancarias where id = p_cuenta;
  for m in select * from public.banco_movimientos where cuenta_id = p_cuenta and estado = 'pendiente' and fecha between p_desde and p_hasta loop
    v_txt := public._fn_texto_tercero(m.descripcion);
    if m.valor > 0 then
      select coalesce(jsonb_agg(x order by (x->>'puntaje')::numeric desc), '[]') into c from (
        select jsonb_build_object('tipo', 'pago', 'ids', to_jsonb(g.ids), 'fecha', g.fecha, 'valor', g.recibido,
                 'etiqueta', g.cliente || ' · ' || g.facturas, 'exacto', true,
                 'puntaje', 100 - abs(g.fecha - m.fecha) * 4 + public._fn_parecido(g.cliente, v_txt) * 40) as x
        from (
          select coalesce(a.pago_grupo, a.id) as k, array_agg(a.id) as ids, min(a.fecha) as fecha, sum(a.monto) as recibido,
                 min(c.nombre) as cliente, string_agg(distinct f.numero, ', ') as facturas
          from public.factura_abonos a
          join public.facturas_venta f on f.id = a.factura_id
          join public.clientes c on c.id = f.cliente_id
          where a.tipo = 'pago' and f.empresa_emisora_id = v_emp and a.fecha between m.fecha - 7 and m.fecha + 7
            and not public._fn_ya_conciliado('abono', a.id)
          group by 1
        ) g
        where abs(g.recibido - m.valor) <= 1
        union all
        select jsonb_build_object('tipo', 'factura', 'ids', jsonb_build_array(v.id), 'fecha', v.fecha_emision, 'valor', v.saldo,
                 'etiqueta', v.cliente_nombre || ' · ' || v.numero || ' · saldo ' || to_char(v.saldo, 'FM999G999G999'),
                 'exacto', abs(v.saldo - m.valor) <= 1,
                 'puntaje', public._fn_parecido(v.cliente_nombre, v_txt) * 60
                   + case when abs(v.saldo - m.valor) <= 1 then 30 when m.valor between v.saldo * 0.85 and v.saldo then 20 else 0 end)
        from public.v_cartera_facturas v
        where v.empresa_emisora_id = v_emp and not v.anulada and v.saldo > 0.5 and m.valor <= v.saldo + 1
          and (public._fn_parecido(v.cliente_nombre, v_txt) >= 0.35 or abs(v.saldo - m.valor) <= 1)
      ) s(x);
    else
      select coalesce(jsonb_agg(x order by (x->>'puntaje')::numeric desc), '[]') into c from (
        select jsonb_build_object('tipo', 'cxp', 'ids', jsonb_build_array(p.id), 'fecha', p.pagado_at, 'valor', p.monto,
                 'etiqueta', coalesce(pr.nombre, 'Sin proveedor') || coalesce(' · ' || p.numero_factura, ''), 'exacto', true,
                 'puntaje', 90 - abs(p.pagado_at - m.fecha) * 4 + public._fn_parecido(pr.nombre, v_txt) * 40) as x
        from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
        where p.estado = 'pagada' and p.pagado_at between m.fecha - 7 and m.fecha + 7
          and (p.empresa_emisora_id is null or p.empresa_emisora_id = v_emp)
          and abs(p.monto + m.valor) <= 1 and not public._fn_ya_conciliado('cxp', p.id)
        union all
        select jsonb_build_object('tipo', 'liquidacion', 'ids', jsonb_build_array(l.id), 'fecha', l.fecha_pago, 'valor', t.total,
                 'etiqueta', 'Nómina ' || to_char(l.desde, 'DD/MM') || '–' || to_char(l.hasta, 'DD/MM'), 'exacto', true,
                 'puntaje', 95 - abs(l.fecha_pago - m.fecha) * 4) as x
        from public.liquidaciones l
        join lateral (select sum(r.monto_total) as total from public.registro_pagos r where r.liquidacion_id = l.id) t on true
        where l.estado = 'pagada' and l.fecha_pago between m.fecha - 7 and m.fecha + 7
          and abs(t.total + m.valor) <= 1 and not public._fn_ya_conciliado('liquidacion', l.id)
        union all
        select jsonb_build_object('tipo', 'registro', 'ids', jsonb_build_array(r.id), 'fecha', r.fecha_pago, 'valor', r.monto_total,
                 'etiqueta', 'Pago de nómina · ' || coalesce(pe.nombre_completo, 'persona'), 'exacto', true,
                 'puntaje', 85 - abs(r.fecha_pago - m.fecha) * 4 + public._fn_parecido(pe.nombre_completo, v_txt) * 40) as x
        from public.registro_pagos r left join public.personal pe on pe.id = r.empleado_id
        where r.fecha_pago between m.fecha - 7 and m.fecha + 7 and abs(r.monto_total + m.valor) <= 1
          and not public._fn_ya_conciliado('registro', r.id)
      ) s(x);
    end if;
    movimiento_id := m.id;
    candidatos := (select coalesce(jsonb_agg(e), '[]') from (select e from jsonb_array_elements(c) e limit 4) z);
    return next;
  end loop;
end $$;
revoke execute on function public.fn_conciliacion_sugerencias(uuid, date, date) from public, anon;
grant execute on function public.fn_conciliacion_sugerencias(uuid, date, date) to authenticated;

-- Conciliar un movimiento. Con soportes, la suma debe dar el valor del banco (±1 peso).
-- p: { movimiento_id, clase, abono_ids[], pago_grupo, cxp_ids[], liquidacion_id, registro_pago_ids[], notas }
create or replace function public.fn_conciliar_movimiento(p jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m public.banco_movimientos; v_clase text := p->>'clase';
        v_abonos uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(p->'abono_ids') x), '{}');
        v_cxp uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(p->'cxp_ids') x), '{}');
        v_reg uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(p->'registro_pago_ids') x), '{}');
        v_liq uuid := nullif(p->>'liquidacion_id', '')::uuid; v_suma numeric := 0; v_emp uuid;
begin
  perform public._fn_exigir_finanzas();
  select * into m from public.banco_movimientos where id = (p->>'movimiento_id')::uuid for update;
  if m.id is null then raise exception 'El movimiento no existe.'; end if;
  if m.estado = 'conciliado' then raise exception 'El movimiento ya está conciliado. Desconcílialo primero.'; end if;
  select empresa_emisora_id into v_emp from public.cuentas_bancarias where id = m.cuenta_id;
  if nullif(p->>'pago_grupo', '') is not null then
    v_abonos := v_abonos || coalesce((select array_agg(id) from public.factura_abonos where pago_grupo = (p->>'pago_grupo')::uuid and tipo = 'pago'), '{}');
  end if;

  if cardinality(v_abonos) > 0 then
    if m.valor <= 0 then raise exception 'Un pago de cliente solo concilia una entrada del banco.'; end if;
    if exists (select 1 from unnest(v_abonos) i where public._fn_ya_conciliado('abono', i)) then raise exception 'Ese pago ya está conciliado con otro movimiento.'; end if;
    if exists (select 1 from public.factura_abonos a join public.facturas_venta f on f.id = a.factura_id
               where a.id = any(v_abonos) and (a.tipo <> 'pago' or f.empresa_emisora_id <> v_emp)) then
      raise exception 'Solo se concilian pagos (no retenciones) de facturas de la empresa dueña de la cuenta.';
    end if;
    select sum(monto) into v_suma from public.factura_abonos where id = any(v_abonos);
    v_clase := 'cobro';
  elsif cardinality(v_cxp) > 0 or v_liq is not null or cardinality(v_reg) > 0 then
    if m.valor >= 0 then raise exception 'Un pago a proveedor o de nómina solo concilia una salida del banco.'; end if;
    if exists (select 1 from unnest(v_cxp) i where public._fn_ya_conciliado('cxp', i))
       or (v_liq is not null and public._fn_ya_conciliado('liquidacion', v_liq))
       or exists (select 1 from unnest(v_reg) i where public._fn_ya_conciliado('registro', i)) then
      raise exception 'Alguno de esos pagos ya está conciliado con otro movimiento.';
    end if;
    v_suma := coalesce((select sum(monto) from public.cuentas_por_pagar where id = any(v_cxp) and estado = 'pagada'), 0)
            + coalesce((select sum(monto_total) from public.registro_pagos where liquidacion_id = v_liq), 0)
            + coalesce((select sum(monto_total) from public.registro_pagos where id = any(v_reg)), 0);
    v_clase := case when cardinality(v_cxp) > 0 then 'pago_proveedor' else 'nomina' end;
  else
    if v_clase is null or v_clase not in ('gmf', 'intereses', 'comision', 'traslado', 'otro') then
      raise exception 'Elige qué es el movimiento o con qué pago se concilia.';
    end if;
    if v_clase = 'otro' and coalesce(trim(p->>'notas'), '') = '' then raise exception 'Escribe qué es el movimiento.'; end if;
    v_suma := abs(m.valor);
  end if;
  if abs(v_suma - abs(m.valor)) > 1 then
    raise exception 'Lo elegido suma % y el banco dice %.', round(v_suma), round(abs(m.valor));
  end if;

  update public.banco_movimientos set estado = 'conciliado', clase = v_clase, abono_ids = v_abonos, cxp_ids = v_cxp,
         liquidacion_id = v_liq, registro_pago_ids = v_reg, notas = nullif(trim(p->>'notas'), ''),
         conciliado_por = auth.uid(), conciliado_at = now()
   where id = m.id;
end $$;
revoke execute on function public.fn_conciliar_movimiento(jsonb) from public, anon;
grant execute on function public.fn_conciliar_movimiento(jsonb) to authenticated;

create or replace function public.fn_desconciliar_movimiento(p_mov uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._fn_exigir_finanzas();
  update public.banco_movimientos set estado = 'pendiente', clase = null, abono_ids = '{}', cxp_ids = '{}',
         liquidacion_id = null, registro_pago_ids = '{}', notas = null, conciliado_por = null, conciliado_at = null
   where id = p_mov;
end $$;
revoke execute on function public.fn_desconciliar_movimiento(uuid) from public, anon;
grant execute on function public.fn_desconciliar_movimiento(uuid) to authenticated;

-- Concilia solos los movimientos con un único candidato exacto (mismo valor) de pago, cxp o nómina
-- a ≤ 3 días. Las facturas abiertas nunca se concilian solas: registrar el pago es de una persona.
create or replace function public.fn_conciliar_automatico(p_cuenta uuid, p_desde date, p_hasta date)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; c jsonb; n int := 0; v_fecha date;
begin
  perform public._fn_exigir_finanzas();
  for s in select * from public.fn_conciliacion_sugerencias(p_cuenta, p_desde, p_hasta) loop
    select jsonb_agg(e) into c from jsonb_array_elements(s.candidatos) e where e->>'tipo' <> 'factura';
    continue when c is null or jsonb_array_length(c) <> 1;
    select fecha into v_fecha from public.banco_movimientos where id = s.movimiento_id;
    continue when abs((c->0->>'fecha')::date - v_fecha) > 3;
    begin
      perform public.fn_conciliar_movimiento(jsonb_build_object('movimiento_id', s.movimiento_id,
        case c->0->>'tipo' when 'pago' then 'abono_ids' when 'cxp' then 'cxp_ids' when 'registro' then 'registro_pago_ids' else 'x' end, c->0->'ids',
        'liquidacion_id', case when c->0->>'tipo' = 'liquidacion' then c->0->'ids'->>0 end,
        'notas', 'Conciliado automático'));
      n := n + 1;
    exception when others then null; -- otro movimiento tomó el mismo pago en esta corrida: queda para revisar
    end;
  end loop;
  return n;
end $$;
revoke execute on function public.fn_conciliar_automatico(uuid, date, date) from public, anon;
grant execute on function public.fn_conciliar_automatico(uuid, date, date) to authenticated;

-- Lo registrado en la app que no aparece en el banco (en el rango, de la empresa de la cuenta):
-- pagos de clientes que no fueron en efectivo, liquidaciones pagadas y cuentas por pagar pagadas por transferencia.
create or replace function public.fn_conciliacion_sin_banco(p_cuenta uuid, p_desde date, p_hasta date)
returns table (tipo text, ids uuid[], fecha date, valor numeric, etiqueta text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_emp uuid;
begin
  perform public._fn_exigir_finanzas();
  select empresa_emisora_id into v_emp from public.cuentas_bancarias where id = p_cuenta;
  return query
  select 'pago'::text, array_agg(a.id), min(a.fecha), sum(a.monto), min(c.nombre) || ' · ' || string_agg(distinct f.numero, ', ')
  from public.factura_abonos a join public.facturas_venta f on f.id = a.factura_id join public.clientes c on c.id = f.cliente_id
  where a.tipo = 'pago' and f.empresa_emisora_id = v_emp and a.fecha between p_desde and p_hasta
    and coalesce(lower(a.metodo), '') not in ('efectivo') and not public._fn_ya_conciliado('abono', a.id)
  group by coalesce(a.pago_grupo, a.id)
  union all
  select 'liquidacion', array[l.id], l.fecha_pago, (select sum(r.monto_total) from public.registro_pagos r where r.liquidacion_id = l.id),
         'Nómina ' || to_char(l.desde, 'DD/MM') || '–' || to_char(l.hasta, 'DD/MM')
  from public.liquidaciones l
  where l.estado = 'pagada' and l.fecha_pago between p_desde and p_hasta and coalesce(l.metodo_pago, '') <> 'efectivo'
    and not public._fn_ya_conciliado('liquidacion', l.id)
  union all
  select 'cxp', array[p.id], p.pagado_at, p.monto, coalesce(pr.nombre, 'Sin proveedor') || coalesce(' · ' || p.numero_factura, '')
  from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
  where p.estado = 'pagada' and p.metodo_pago = 'transferencia' and p.pagado_at between p_desde and p_hasta
    and (p.empresa_emisora_id is null or p.empresa_emisora_id = v_emp) and not public._fn_ya_conciliado('cxp', p.id)
  order by 3;
end $$;
revoke execute on function public.fn_conciliacion_sin_banco(uuid, date, date) from public, anon;
grant execute on function public.fn_conciliacion_sin_banco(uuid, date, date) to authenticated;
