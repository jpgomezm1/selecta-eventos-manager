-- B2 (ola B) · Dinero que sale. Antes una cuenta por pagar solo se pagaba completa, de a una y sin
-- retenciones; las notas crédito de proveedor no rebajaban nada y la conciliación exigía que el banco
-- mostrara el valor de la factura. Ahora cada cuenta tiene sus movimientos en `cxp_pagos`:
--   pago           · lo que salió del banco (o de la caja)
--   retefuente/reteica/reteiva · lo que Selecta retuvo al proveedor (con base y tarifa)
--   nota_credito   · una nota crédito del proveedor aplicada a esa factura (factura_compra_id)
-- saldo = monto − todo eso. La cuenta pasa a "pagada" sola cuando el saldo llega a 0 (trigger), así
-- que se puede pagar por partes. Un pago que cubre varias cuentas comparte `pago_grupo` y concilia como
-- una sola salida del banco por lo neto. Lo que siga marcando "pagada" directo (contado, recepción,
-- históricos) recibe su fila de pago por el saldo.

create table if not exists public.cxp_pagos (
  id uuid primary key default gen_random_uuid(),
  cxp_id uuid not null references public.cuentas_por_pagar(id) on delete cascade,
  tipo text not null check (tipo in ('pago', 'retefuente', 'reteica', 'reteiva', 'nota_credito')),
  monto numeric not null check (monto > 0),
  fecha date not null default current_date,
  metodo text,
  referencia text,
  soporte_path text,
  pago_grupo uuid not null default gen_random_uuid(),
  base numeric,
  tarifa numeric,
  factura_compra_id uuid references public.facturas_compra(id),
  notas text,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists cxp_pagos_cxp_idx on public.cxp_pagos (cxp_id);
create index if not exists cxp_pagos_grupo_idx on public.cxp_pagos (pago_grupo);
create index if not exists cxp_pagos_fecha_idx on public.cxp_pagos (fecha);
create index if not exists cxp_pagos_nc_idx on public.cxp_pagos (factura_compra_id) where factura_compra_id is not null;
alter table public.cxp_pagos enable row level security;
drop policy if exists cxp_pagos_leer on public.cxp_pagos;
create policy cxp_pagos_leer on public.cxp_pagos for select to authenticated
  using (public.has_any_role_ver('{admin,finanzas,compras}'::public.user_role[]));
-- Se escribe solo por las funciones (security definer).

create or replace view public.v_cxp_saldos with (security_invoker = true) as
select c.id,
       coalesce(sum(q.monto) filter (where q.tipo = 'pago'), 0) as pagado,
       coalesce(sum(q.monto) filter (where q.tipo in ('retefuente', 'reteica', 'reteiva')), 0) as retenido,
       coalesce(sum(q.monto) filter (where q.tipo = 'nota_credito'), 0) as nota_credito,
       c.monto - coalesce(sum(q.monto), 0) as saldo
from public.cuentas_por_pagar c left join public.cxp_pagos q on q.cxp_id = c.id
group by c.id, c.monto;

create or replace function public._fn_cxp_saldo(p_cxp uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select c.monto - coalesce((select sum(q.monto) from public.cxp_pagos q where q.cxp_id = c.id), 0)
  from public.cuentas_por_pagar c where c.id = p_cxp;
$$;

-- Antes de cada movimiento: la cuenta no está anulada, cabe en el saldo y la nota crédito alcanza.
create or replace function public._tg_cxp_pago_validar()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; v_saldo numeric; nc record;
begin
  select * into c from public.cuentas_por_pagar where id = new.cxp_id for update;
  if c.estado = 'anulada' then raise exception 'La cuenta está anulada.' using errcode = '22023'; end if;
  v_saldo := public._fn_cxp_saldo(new.cxp_id);
  if new.monto > v_saldo + 0.5 then
    raise exception 'Supera lo que falta por pagar de la factura % (%).', coalesce(c.numero_factura, ''), round(v_saldo) using errcode = '22023';
  end if;
  if new.tipo = 'nota_credito' then
    select f.*, f.total - coalesce((select sum(q.monto) from public.cxp_pagos q where q.factura_compra_id = f.id), 0) disponible
      into nc from public.facturas_compra f where f.id = new.factura_compra_id;
    if nc.id is null or nc.tipo <> 'nota_credito' then raise exception 'Elige la nota crédito.' using errcode = '22023'; end if;
    if nc.proveedor_id <> c.proveedor_id then raise exception 'La nota crédito es de otro proveedor.' using errcode = '22023'; end if;
    if new.monto > nc.disponible + 0.5 then
      raise exception 'De la nota crédito % quedan % por aplicar.', nc.numero, round(nc.disponible) using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_cxp_pago_validar on public.cxp_pagos;
create trigger trg_cxp_pago_validar before insert on public.cxp_pagos for each row execute function public._tg_cxp_pago_validar();

-- Después: la cuenta queda pagada cuando el saldo llega a 0 (y vuelve a pendiente si se borra un pago).
create or replace function public._fn_cxp_actualizar_estado(p_cxp uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_saldo numeric := public._fn_cxp_saldo(p_cxp); u record;
begin
  select max(fecha) fecha, (array_agg(metodo order by fecha desc, created_at desc) filter (where tipo = 'pago'))[1] metodo,
         (array_agg(soporte_path order by fecha desc, created_at desc) filter (where soporte_path is not null))[1] soporte
    into u from public.cxp_pagos where cxp_id = p_cxp;
  if v_saldo <= 0.5 then
    update public.cuentas_por_pagar
    set estado = 'pagada', pagado_at = coalesce(u.fecha, pagado_at, current_date), metodo_pago = coalesce(u.metodo, metodo_pago),
        soporte_path = coalesce(u.soporte, soporte_path), updated_at = now()
    where id = p_cxp and estado <> 'anulada'
      and (estado <> 'pagada' or pagado_at is distinct from coalesce(u.fecha, pagado_at, current_date));
  else
    update public.cuentas_por_pagar set estado = 'pendiente', pagado_at = null, updated_at = now()
    where id = p_cxp and estado = 'pagada';
  end if;
end $$;

create or replace function public._tg_cxp_pago_estado()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._fn_cxp_actualizar_estado(coalesce(new.cxp_id, old.cxp_id));
  return null;
end $$;
drop trigger if exists trg_cxp_pago_estado on public.cxp_pagos;
create trigger trg_cxp_pago_estado after insert or delete on public.cxp_pagos for each row execute function public._tg_cxp_pago_estado();

-- Lo que marca "pagada" sin pasar por un pago (contado, recepción, gasto pagado) deja su fila por el saldo.
create or replace function public._tg_cxp_pagada_sin_pago()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_saldo numeric;
begin
  v_saldo := public._fn_cxp_saldo(new.id);
  if v_saldo > 0.5 then
    insert into public.cxp_pagos (cxp_id, tipo, monto, fecha, metodo, soporte_path, notas)
    values (new.id, 'pago', v_saldo, coalesce(new.pagado_at, new.fecha_factura, current_date), new.metodo_pago, new.soporte_path,
            case when new.notas ilike '%histórico%' then 'Pago asumido (histórico)' else 'Pagada al registrarse' end);
  end if;
  return null;
end $$;
drop trigger if exists trg_cxp_pagada_sin_pago on public.cuentas_por_pagar;
create trigger trg_cxp_pagada_sin_pago after insert or update of estado on public.cuentas_por_pagar
  for each row when (new.estado = 'pagada') execute function public._tg_cxp_pagada_sin_pago();

-- Las que ya están pagadas reciben su fila (las 1.534 del histórico, por la fecha en que se asumieron pagadas).
insert into public.cxp_pagos (cxp_id, tipo, monto, fecha, metodo, soporte_path, notas, registrado_por)
select c.id, 'pago', c.monto, coalesce(c.pagado_at, c.fecha_factura), c.metodo_pago, c.soporte_path,
       case when c.notas ilike '%histórico%' then 'Pago asumido (histórico)' else 'Pago registrado antes de B2' end, null
from public.cuentas_por_pagar c
where c.estado = 'pagada' and c.monto > 0 and not exists (select 1 from public.cxp_pagos q where q.cxp_id = c.id);

-- Pagar el saldo de una cuenta (la pantalla de siempre). Ahora es un pago por lo que falta.
create or replace function public.fn_pagar_cxp(p_id uuid, p_fecha date, p_metodo text, p_soporte_path text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_saldo numeric;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas registra pagos a proveedores.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cuentas_por_pagar where id = p_id and estado = 'pendiente') then
    raise exception 'Solo se paga una cuenta pendiente.';
  end if;
  v_saldo := public._fn_cxp_saldo(p_id);
  insert into public.cxp_pagos (cxp_id, tipo, monto, fecha, metodo, soporte_path)
  values (p_id, 'pago', v_saldo, coalesce(p_fecha, current_date), p_metodo, nullif(p_soporte_path, ''));
end $$;

-- Un pago (una transferencia) a un proveedor que cubre una o varias de sus cuentas, completo o por
-- partes, con las retenciones que practica Selecta y las notas crédito que se descuentan.
-- p: { fecha, metodo, referencia, soporte_path, lineas: [{ cxp_id, pago,
--      retefuente: {valor, base}, reteica: {valor, base}, reteiva: {valor, base},
--      notas_credito: [{ id, monto }] }] }
create or replace function public.fn_pagar_cxp_varias(p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_grupo uuid := gen_random_uuid(); v_fecha date := coalesce(nullif(p->>'fecha', '')::date, current_date);
        l jsonb; c record; v_prov uuid; t text; r jsonb; v_val numeric; v_base numeric; n jsonb; v_lineas int := 0;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas registra pagos a proveedores.' using errcode = '42501';
  end if;
  if jsonb_typeof(p->'lineas') <> 'array' or jsonb_array_length(p->'lineas') = 0 then
    raise exception 'Elige las cuentas que cubre el pago.' using errcode = '22023';
  end if;
  for l in select * from jsonb_array_elements(p->'lineas') loop
    select * into c from public.cuentas_por_pagar where id = (l->>'cxp_id')::uuid;
    if not found or c.estado <> 'pendiente' then raise exception 'Una de las cuentas no está pendiente.' using errcode = '22023'; end if;
    if v_prov is null then v_prov := c.proveedor_id;
    elsif v_prov <> c.proveedor_id then raise exception 'Un pago va a un solo proveedor.' using errcode = '22023';
    end if;
    -- Primero lo que no es plata: notas crédito y retenciones; el trigger valida que quepa en el saldo.
    for n in select * from jsonb_array_elements(coalesce(l->'notas_credito', '[]')) loop
      v_val := coalesce(nullif(n->>'monto', '')::numeric, 0);
      continue when v_val <= 0;
      insert into public.cxp_pagos (cxp_id, tipo, monto, fecha, factura_compra_id, pago_grupo, notas)
      values (c.id, 'nota_credito', v_val, v_fecha, (n->>'id')::uuid, v_grupo,
              'Nota crédito ' || (select numero from public.facturas_compra where id = (n->>'id')::uuid));
    end loop;
    foreach t in array array['retefuente', 'reteica', 'reteiva'] loop
      r := l->t;
      v_val := coalesce(nullif(r->>'valor', '')::numeric, 0);
      continue when v_val <= 0;
      v_base := nullif(r->>'base', '')::numeric;
      insert into public.cxp_pagos (cxp_id, tipo, monto, fecha, base, tarifa, pago_grupo)
      values (c.id, t, round(v_val), v_fecha, v_base, case when v_base > 0 then round(v_val / v_base * 100, 4) end, v_grupo);
    end loop;
    v_val := coalesce(nullif(l->>'pago', '')::numeric, 0);
    if v_val > 0 then
      insert into public.cxp_pagos (cxp_id, tipo, monto, fecha, metodo, referencia, soporte_path, pago_grupo, notas)
      values (c.id, 'pago', v_val, v_fecha, coalesce(nullif(p->>'metodo', ''), 'transferencia'), nullif(trim(p->>'referencia'), ''),
              nullif(p->>'soporte_path', ''), v_grupo, nullif(trim(p->>'notas'), ''));
    end if;
    v_lineas := v_lineas + 1;
  end loop;
  if not exists (select 1 from public.cxp_pagos where pago_grupo = v_grupo) then
    raise exception 'Escribe cuánto se paga.' using errcode = '22023';
  end if;
  return v_grupo;
end $$;

-- Deshacer un pago (todo el grupo: pago, retenciones y notas crédito aplicadas). Si ya concilió, no.
create or replace function public.fn_deshacer_pago_cxp(p_grupo uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas deshace pagos.' using errcode = '42501';
  end if;
  if exists (select 1 from public.cxp_pagos q where q.pago_grupo = p_grupo and public._fn_ya_conciliado('cxp_pago', q.id)) then
    raise exception 'Ese pago ya está conciliado con el banco. Desconcílialo primero.' using errcode = '22023';
  end if;
  delete from public.cxp_pagos where pago_grupo = p_grupo;
  if not found then raise exception 'El pago no existe.' using errcode = '22023'; end if;
end $$;

-- Lo que el diálogo de pago necesita de un proveedor: sus cuentas pendientes con saldo y bases (de la
-- factura electrónica si la hay), la última tarifa que se le retuvo y sus notas crédito por aplicar.
-- Las notas crédito anteriores al corte (compras_pagadas_hasta) no se ofrecen: esas compras se
-- asumieron pagadas, así que se asume que la nota ya se descontó.
create or replace function public.fn_pago_proveedor_datos(p_proveedor uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_corte date := nullif(public.get_parametro('compras_pagadas_hasta') #>> '{}', '')::date;
begin
  if not public.has_any_role_ver('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'cuentas', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'numero_factura', c.numero_factura, 'fecha_factura', c.fecha_factura, 'vencimiento', c.vencimiento,
        'monto', c.monto, 'saldo', s.saldo, 'pagado', s.pagado, 'retenido', s.retenido, 'nota_credito', s.nota_credito,
        'subtotal', f.subtotal, 'iva', f.impuestos) order by c.vencimiento, c.fecha_factura), '[]')
      from public.cuentas_por_pagar c join public.v_cxp_saldos s on s.id = c.id
      left join lateral (select fc.subtotal, fc.impuestos from public.facturas_compra fc
                         where fc.cuenta_por_pagar_id = c.id and fc.tipo = 'factura' limit 1) f on true
      where c.proveedor_id = p_proveedor and c.estado = 'pendiente' and s.saldo > 0.5),
    'tarifas', (select coalesce(jsonb_object_agg(tipo, tarifa), '{}') from (
        select distinct on (q.tipo) q.tipo, q.tarifa from public.cxp_pagos q join public.cuentas_por_pagar c on c.id = q.cxp_id
        where c.proveedor_id = p_proveedor and q.tipo in ('retefuente', 'reteica', 'reteiva') and q.tarifa is not null
        order by q.tipo, q.fecha desc, q.created_at desc) t),
    'notas_credito', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'numero', f.numero, 'fecha', f.fecha, 'total', f.total,
        'disponible', f.total - coalesce(a.aplicado, 0)) order by f.fecha), '[]')
      from public.facturas_compra f
      left join lateral (select sum(q.monto) aplicado from public.cxp_pagos q where q.factura_compra_id = f.id) a on true
      where f.proveedor_id = p_proveedor and f.tipo = 'nota_credito' and f.total - coalesce(a.aplicado, 0) > 0.5
        and (v_corte is null or f.fecha >= v_corte)));
end $$;

-- Movimientos de una cuenta (para ver pagos parciales, retenciones y notas crédito, y deshacer).
create or replace function public.fn_cxp_movimientos(p_cxp uuid)
returns table (id uuid, tipo text, monto numeric, fecha date, metodo text, referencia text, soporte_path text, pago_grupo uuid,
               base numeric, tarifa numeric, nota_credito text, notas text, conciliado boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select q.id, q.tipo, q.monto, q.fecha, q.metodo, q.referencia, q.soporte_path, q.pago_grupo, q.base, q.tarifa,
         (select f.numero from public.facturas_compra f where f.id = q.factura_compra_id), q.notas,
         public._fn_ya_conciliado('cxp_pago', q.id)
  from public.cxp_pagos q
  where q.cxp_id = p_cxp and public.has_any_role_ver('{admin,finanzas,compras}'::public.user_role[])
  order by q.fecha, q.created_at;
$$;

-- Retenciones que practicó Selecta (para la declaración mensual y los certificados a proveedores).
create or replace function public.fn_retenciones_practicadas(p_desde date, p_hasta date)
returns table (id uuid, fecha date, tipo text, proveedor text, nit text, numero_factura text, base numeric, tarifa numeric,
               valor numeric, empresa text)
language sql stable security definer set search_path = public, pg_temp as $$
  select q.id, q.fecha, q.tipo, pr.nombre, pr.nit, c.numero_factura, q.base, q.tarifa, q.monto,
         (select e.nombre from public.empresas_emisoras e where e.id = c.empresa_emisora_id)
  from public.cxp_pagos q join public.cuentas_por_pagar c on c.id = q.cxp_id join public.proveedores pr on pr.id = c.proveedor_id
  where q.tipo in ('retefuente', 'reteica', 'reteiva') and q.fecha between p_desde and p_hasta
    and public.has_any_role_ver('{admin,finanzas}'::public.user_role[])
  order by q.fecha, pr.nombre;
$$;

-- Anular: solo si no tiene pagos.
create or replace function public.fn_anular_cxp(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas anula cuentas por pagar.' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo.'; end if;
  if exists (select 1 from public.cxp_pagos where cxp_id = p_id) then
    raise exception 'La cuenta tiene pagos, retenciones o notas crédito: deshazlos antes de anularla.' using errcode = '22023';
  end if;
  update public.cuentas_por_pagar set estado = 'anulada', notas = concat_ws(' · ', notas, 'Anulada: ' || trim(p_motivo)), updated_at = now()
  where id = p_id and estado = 'pendiente';
  if not found then raise exception 'Solo se anula una cuenta pendiente.'; end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['fn_pagar_cxp_varias(jsonb)', 'fn_deshacer_pago_cxp(uuid)', 'fn_pago_proveedor_datos(uuid)',
                           'fn_cxp_movimientos(uuid)', 'fn_retenciones_practicadas(date, date)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['_fn_cxp_saldo(uuid)', '_fn_cxp_actualizar_estado(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- Conciliación: las salidas a proveedores concilian contra pagos (agrupados por pago_grupo), no contra
-- el valor de la factura.
alter table public.banco_movimientos add column if not exists cxp_pago_ids uuid[] not null default '{}';

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public._fn_ya_conciliado'::regproc);
  n := replace(d, $q$      when 'recaudo' then p_id = any(m.recaudo_ids) end);$q$,
                  $q$      when 'recaudo' then p_id = any(m.recaudo_ids)
      when 'cxp_pago' then p_id = any(m.cxp_pago_ids) end);$q$);
  if n = d then raise exception 'No se aplicó el cambio en _fn_ya_conciliado'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliacion_sugerencias'::regproc);
  n := replace(d,
$q$        select jsonb_build_object('tipo', 'cxp', 'ids', jsonb_build_array(p.id), 'fecha', p.pagado_at, 'valor', p.monto,
                 'etiqueta', coalesce(pr.nombre, 'Sin proveedor') || coalesce(' · ' || p.numero_factura, ''), 'exacto', true,
                 'puntaje', 90 - abs(p.pagado_at - m.fecha) * 4 + public._fn_parecido(pr.nombre, v_txt) * 40) as x
        from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
        where p.estado = 'pagada' and p.pagado_at between m.fecha - 7 and m.fecha + 7
          and (p.empresa_emisora_id is null or p.empresa_emisora_id = v_emp)
          and abs(p.monto + m.valor) <= 1 and not public._fn_ya_conciliado('cxp', p.id)$q$,
$q$        select jsonb_build_object('tipo', 'cxp', 'ids', to_jsonb(g.ids), 'fecha', g.fecha, 'valor', g.valor,
                 'etiqueta', coalesce(g.proveedor, 'Sin proveedor') || coalesce(' · ' || g.facturas, ''), 'exacto', true,
                 'puntaje', 90 - abs(g.fecha - m.fecha) * 4 + public._fn_parecido(g.proveedor, v_txt) * 40) as x
        from (select array_agg(q.id) ids, min(q.fecha) fecha, sum(q.monto) valor, min(pr.nombre) proveedor,
                     string_agg(distinct p.numero_factura, ', ') facturas
              from public.cxp_pagos q join public.cuentas_por_pagar p on p.id = q.cxp_id
              left join public.proveedores pr on pr.id = p.proveedor_id
              where q.tipo = 'pago' and q.fecha between m.fecha - 7 and m.fecha + 7
                and (p.empresa_emisora_id is null or p.empresa_emisora_id = v_emp)
                and coalesce(lower(q.metodo), '') not in ('efectivo', 'caja menor')
                and not public._fn_ya_conciliado('cxp_pago', q.id)
              group by q.pago_grupo) g
        where abs(g.valor + m.valor) <= 1$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_conciliacion_sugerencias'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliar_movimiento'::regproc);
  n := replace(d, $q$        v_liq uuid := nullif(p->>'liquidacion_id', '')::uuid;$q$,
$q$        v_cxpp uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(p->'cxp_pago_ids') x), '{}');
        v_liq uuid := nullif(p->>'liquidacion_id', '')::uuid;$q$);
  n := replace(n, $q$

  if cardinality(v_rec) > 0 then
$q$, $q$
  -- Pagos a proveedores: por ids de pago, por grupo o (como antes) por cuenta: se toman sus pagos.
  if nullif(p->>'cxp_pago_grupo', '') is not null then
    v_cxpp := v_cxpp || coalesce((select array_agg(id) from public.cxp_pagos where pago_grupo = (p->>'cxp_pago_grupo')::uuid and tipo = 'pago'), '{}');
  end if;
  if cardinality(v_cxp) > 0 then
    v_cxpp := v_cxpp || coalesce((select array_agg(q.id) from public.cxp_pagos q
                                  where q.cxp_id = any(v_cxp) and q.tipo = 'pago' and not public._fn_ya_conciliado('cxp_pago', q.id)), '{}');
  end if;
  v_cxp := coalesce((select array_agg(distinct cxp_id) from public.cxp_pagos where id = any(v_cxpp)), '{}');

  if cardinality(v_rec) > 0 then
$q$);
  n := replace(n, $q$    if exists (select 1 from unnest(v_cxp) i where public._fn_ya_conciliado('cxp', i))$q$,
                  $q$    if exists (select 1 from unnest(v_cxpp) i where public._fn_ya_conciliado('cxp_pago', i))
       or exists (select 1 from public.cxp_pagos where id = any(v_cxpp) and tipo <> 'pago')$q$);
  n := replace(n, $q$    v_suma := coalesce((select sum(monto) from public.cuentas_por_pagar where id = any(v_cxp) and estado = 'pagada'), 0)$q$,
                  $q$    v_suma := coalesce((select sum(monto) from public.cxp_pagos where id = any(v_cxpp)), 0)$q$);
  n := replace(n, $q$cxp_ids = v_cxp, recaudo_ids = v_rec,$q$, $q$cxp_ids = v_cxp, cxp_pago_ids = v_cxpp, recaudo_ids = v_rec,$q$);
  if n = d or n !~ 'cxp_pago_ids = v_cxpp' or n !~ 'cxp_pago_grupo' or n !~ 'tipo <> ''pago''\)'
     or n !~ 'from public.cxp_pagos where id = any\(v_cxpp\)\), 0\)' or n ~ 'from public.cuentas_por_pagar where id = any' then
    raise exception 'No se aplicó el cambio en fn_conciliar_movimiento';
  end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliar_automatico'::regproc);
  n := replace(d, $q$when 'cxp' then 'cxp_ids'$q$, $q$when 'cxp' then 'cxp_pago_ids'$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_conciliar_automatico'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_desconciliar_movimiento'::regproc);
  n := replace(d, $q$recaudo_ids = '{}',$q$, $q$recaudo_ids = '{}', cxp_pago_ids = '{}',$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_desconciliar_movimiento'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliacion_sin_banco'::regproc);
  n := replace(d,
$q$  select 'cxp', array[p.id], p.pagado_at, p.monto, coalesce(pr.nombre, 'Sin proveedor') || coalesce(' · ' || p.numero_factura, '')
  from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
  where p.estado = 'pagada' and p.metodo_pago = 'transferencia' and p.pagado_at between p_desde and p_hasta
    and (p.empresa_emisora_id is null or p.empresa_emisora_id = v_emp) and not public._fn_ya_conciliado('cxp', p.id)$q$,
$q$  select 'cxp', array_agg(q.id), min(q.fecha), sum(q.monto),
         coalesce(min(pr.nombre), 'Sin proveedor') || coalesce(' · ' || string_agg(distinct p.numero_factura, ', '), '')
  from public.cxp_pagos q join public.cuentas_por_pagar p on p.id = q.cxp_id left join public.proveedores pr on pr.id = p.proveedor_id
  where q.tipo = 'pago' and lower(q.metodo) = 'transferencia' and q.fecha between p_desde and p_hasta
    and (p.empresa_emisora_id is null or p.empresa_emisora_id = v_emp) and not public._fn_ya_conciliado('cxp_pago', q.id)
  group by q.pago_grupo$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_conciliacion_sin_banco'; end if;
  execute n;

  -- Flujo de caja y tablero de gerencia: lo que falta por pagar es el saldo, no el valor de la factura.
  d := pg_get_functiondef('public.fn_flujo_caja'::regproc);
  n := replace(d, $q$coalesce(c.fecha_programada, c.vencimiento) fecha, c.vencimiento vence, c.monto,$q$,
                  $q$coalesce(c.fecha_programada, c.vencimiento) fecha, c.vencimiento vence, public._fn_cxp_saldo(c.id) monto,$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_flujo_caja'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_panorama_gerencia'::regproc);
  n := replace(d,
$q$                      from public.cuentas_por_pagar p left join public.proveedores pr on pr.id = p.proveedor_id
                      where p.estado <> 'pagada' order by$q$,
$q$                      from (select c.id, c.proveedor_id, c.fecha_programada, c.vencimiento, c.categoria, public._fn_cxp_saldo(c.id) monto
                            from public.cuentas_por_pagar c where c.estado = 'pendiente') p
                      left join public.proveedores pr on pr.id = p.proveedor_id
                      order by$q$);
  n := replace(n, $q$      from public.cuentas_por_pagar where estado <> 'pagada'),$q$,
                  $q$      from (select vencimiento, public._fn_cxp_saldo(id) monto from public.cuentas_por_pagar where estado = 'pendiente') pp),$q$);
  if n = d or n ~ 'estado <> ''pagada''' then raise exception 'No se aplicó el cambio en fn_panorama_gerencia'; end if;
  execute n;
end $$;

-- La lista de cuentas trae el saldo y lo ya pagado.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_listar_cxp'::regproc);
  n := replace(d, $q$empresa text, fecha_programada date)$q$, $q$empresa text, fecha_programada date, saldo numeric, pagado numeric, retenido numeric, nota_credito numeric)$q$);
  n := replace(n, $q$         coalesce(c.fecha_programada, c.vencimiento)
  from public.cuentas_por_pagar c join public.proveedores pr on pr.id = c.proveedor_id$q$,
                  $q$         coalesce(c.fecha_programada, c.vencimiento), s.saldo, s.pagado, s.retenido, s.nota_credito
  from public.cuentas_por_pagar c join public.proveedores pr on pr.id = c.proveedor_id join public.v_cxp_saldos s on s.id = c.id$q$);
  if n = d or n !~ 's.saldo, s.pagado' then raise exception 'No se aplicó el cambio en fn_listar_cxp'; end if;
  drop function public.fn_listar_cxp(boolean);
  execute n;
  revoke execute on function public.fn_listar_cxp(boolean) from public, anon;
  grant execute on function public.fn_listar_cxp(boolean) to authenticated;
end $$;
