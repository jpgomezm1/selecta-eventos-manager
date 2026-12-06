-- B1 (ola B) · Plata que entra sin factura a dónde ir: recaudo por identificar, pago de más (saldo a
-- favor o por devolver) y anticipo antes de que exista el evento. Antes el exceso se rechazaba y un
-- pago sin identificar solo se podía explicar como "otro" en la conciliación.
--
-- Un recaudo es plata que ya llegó al banco y todavía no se aplica a una factura o cuota. Cuando se
-- aplica, se crea un abono con `recaudo_id`: ese abono NO vuelve a conciliar con el banco (ya concilió
-- el recaudo). En la conciliación el recaudo viaja con el pago_grupo del pago que lo originó.

create table if not exists public.recaudos (
  id uuid primary key default gen_random_uuid(),
  empresa_emisora_id uuid not null references public.empresas_emisoras(id),
  cliente_id uuid references public.clientes(id),
  fecha date not null default current_date,
  monto numeric not null check (monto > 0),
  metodo text not null default 'Transferencia',
  referencia text,
  notas text,
  pago_grupo uuid not null default gen_random_uuid(),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'devolver', 'devuelto')),
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  devuelto_at timestamptz,
  devuelto_por uuid
);
create index if not exists recaudos_cliente_idx on public.recaudos (cliente_id);
create index if not exists recaudos_grupo_idx on public.recaudos (pago_grupo);
alter table public.recaudos enable row level security;
drop policy if exists recaudos_leer on public.recaudos;
create policy recaudos_leer on public.recaudos for select to authenticated
  using (public.has_any_role_ver('{admin,finanzas,comercial}'::public.user_role[]));
-- Se escribe solo por las funciones (security definer).

alter table public.factura_abonos add column if not exists recaudo_id uuid references public.recaudos(id);
alter table public.banco_movimientos add column if not exists recaudo_ids uuid[] not null default '{}';

create or replace view public.v_recaudos with (security_invoker = true) as
select r.*, c.nombre as cliente_nombre, e.nombre as emisora,
       coalesce(ap.aplicado, 0) as aplicado, r.monto - coalesce(ap.aplicado, 0) as disponible
from public.recaudos r
join public.empresas_emisoras e on e.id = r.empresa_emisora_id
left join public.clientes c on c.id = r.cliente_id
left join lateral (select sum(a.monto) aplicado from public.factura_abonos a where a.recaudo_id = r.id) ap on true;

-- Registrar un recaudo suelto (por identificar o anticipo de un cliente sin evento todavía).
create or replace function public.fn_registrar_recaudo(p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas registra recaudos.' using errcode = '42501';
  end if;
  if coalesce(nullif(p->>'monto', '')::numeric, 0) <= 0 then raise exception 'Escribe cuánto llegó.' using errcode = '22023'; end if;
  insert into public.recaudos (empresa_emisora_id, cliente_id, fecha, monto, metodo, referencia, notas)
  values ((p->>'empresa_emisora_id')::uuid, nullif(p->>'cliente_id', '')::uuid, coalesce((p->>'fecha')::date, current_date),
          (p->>'monto')::numeric, coalesce(nullif(p->>'metodo', ''), 'Transferencia'), nullif(trim(p->>'referencia'), ''),
          nullif(trim(p->>'notas'), ''))
  returning pago_grupo into v_id;
  return v_id;
end $$;

-- Identificar el cliente o cambiar qué se hace con el recaudo (saldo a favor, por devolver, devuelto).
create or replace function public.fn_actualizar_recaudo(p_recaudo uuid, p_cliente uuid, p_estado text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas gestiona recaudos.' using errcode = '42501';
  end if;
  select * into r from public.v_recaudos where id = p_recaudo;
  if not found then raise exception 'El recaudo no existe.' using errcode = '22023'; end if;
  if p_cliente is not null and r.cliente_id is not null and r.cliente_id <> p_cliente and r.aplicado > 0 then
    raise exception 'El recaudo ya se aplicó a facturas de otro cliente.' using errcode = '22023';
  end if;
  if p_estado is not null and p_estado not in ('pendiente', 'devolver', 'devuelto') then
    raise exception 'Estado no válido.' using errcode = '22023';
  end if;
  update public.recaudos
  set cliente_id = coalesce(p_cliente, cliente_id),
      estado = coalesce(p_estado, estado),
      devuelto_at = case when p_estado = 'devuelto' then now() when p_estado is not null then null else devuelto_at end,
      devuelto_por = case when p_estado = 'devuelto' then auth.uid() when p_estado is not null then null else devuelto_por end
  where id = p_recaudo;
end $$;

-- Aplicar (todo o parte de) un recaudo a una factura o a una cuota del cliente.
create or replace function public.fn_aplicar_recaudo(p_recaudo uuid, p_factura uuid, p_cuota uuid, p_monto numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_cli uuid; v_emp uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas aplica recaudos.' using errcode = '42501';
  end if;
  select * into r from public.v_recaudos where id = p_recaudo;
  if not found then raise exception 'El recaudo no existe.' using errcode = '22023'; end if;
  if r.estado = 'devuelto' then raise exception 'Ese recaudo ya se devolvió.' using errcode = '22023'; end if;
  if coalesce(p_monto, 0) <= 0 or p_monto > r.disponible + 0.5 then
    raise exception 'Del recaudo quedan % por aplicar.', round(r.disponible) using errcode = '22023';
  end if;
  if (p_factura is null) = (p_cuota is null) then raise exception 'Elige una factura o una cuota.' using errcode = '22023'; end if;
  if p_factura is not null then
    select cliente_id, empresa_emisora_id into v_cli, v_emp from public.facturas_venta where id = p_factura;
  else
    select co.cliente_id, coalesce(e.empresa_emisora_id, co.empresa_emisora_id) into v_cli, v_emp
    from public.evento_cuotas q join public.eventos e on e.id = q.evento_id
    left join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
    left join public.cotizaciones co on co.id = cv.cotizacion_id
    where q.id = p_cuota;
  end if;
  if r.cliente_id is not null and v_cli is distinct from r.cliente_id then
    raise exception 'La factura o cuota es de otro cliente.' using errcode = '22023';
  end if;
  if v_emp is not null and v_emp <> r.empresa_emisora_id then
    raise exception 'El recaudo llegó a otra empresa.' using errcode = '22023';
  end if;
  insert into public.factura_abonos (factura_id, cuota_id, fecha, monto, metodo, referencia, tipo, pago_grupo, notas, registrado_por, recaudo_id)
  values (p_factura, p_cuota, r.fecha, p_monto, 'Saldo a favor', r.referencia, 'pago', gen_random_uuid(),
          'Aplicado de un recaudo del ' || to_char(r.fecha, 'DD/MM/YYYY'), auth.uid(), r.id);
  if r.cliente_id is null then update public.recaudos set cliente_id = v_cli where id = r.id; end if;
  if r.estado = 'devolver' then update public.recaudos set estado = 'pendiente' where id = r.id; end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['fn_registrar_recaudo(jsonb)', 'fn_actualizar_recaudo(uuid, uuid, text)', 'fn_aplicar_recaudo(uuid, uuid, uuid, numeric)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

do $$
declare d text; n text;
begin
  -- Pago de más: el exceso queda como recaudo del cliente (saldo a favor o por devolver), mismo pago_grupo.
  d := pg_get_functiondef('public.fn_registrar_pago_cliente(jsonb)'::regprocedure);
  n := replace(d, $q$v_saldo numeric; v_total numeric := 0;$q$, $q$v_saldo numeric; v_total numeric := 0; v_exceso numeric; v_emp uuid; v_cli uuid;$q$);
  n := replace(n,
$q$  if v_total > v_saldo + 0.5 then
    raise exception 'El pago (% con retenciones) supera el saldo de la factura (%).', round(v_total), round(v_saldo);
  end if;$q$,
$q$  if v_total > v_saldo + 0.5 then
    if coalesce(p->>'exceso', '') not in ('saldo_favor', 'devolver') then
      raise exception 'El pago (% con retenciones) supera el saldo de la factura (%).', round(v_total), round(v_saldo);
    end if;
    v_exceso := v_total - v_saldo;
    if coalesce(nullif(p->>'recibido', '')::numeric, 0) < v_exceso then
      raise exception 'Lo que sobra (%) es más que lo que llegó al banco.', round(v_exceso);
    end if;
    p := jsonb_set(p, '{recibido}', to_jsonb((p->>'recibido')::numeric - v_exceso));
    select empresa_emisora_id, cliente_id into v_emp, v_cli from public.facturas_venta where id = v_fact;
    insert into public.recaudos (empresa_emisora_id, cliente_id, fecha, monto, metodo, referencia, notas, pago_grupo, estado)
    values (v_emp, v_cli, v_fecha, v_exceso, coalesce(nullif(p->>'metodo', ''), 'Transferencia'), nullif(trim(p->>'referencia'), ''),
            'Pagó de más en la factura ' || (select numero from public.facturas_venta where id = v_fact), v_grupo,
            case p->>'exceso' when 'devolver' then 'devolver' else 'pendiente' end);
  end if;$q$);
  if n = d or n !~ 'v_exceso numeric' then raise exception 'No se aplicó el cambio en fn_registrar_pago_cliente'; end if;
  execute n;

  -- Conciliación: los abonos que salen de un recaudo no concilian (ya concilió el recaudo); el recaudo
  -- viaja con su pago_grupo.
  d := pg_get_functiondef('public.fn_conciliacion_sugerencias'::regproc);
  n := replace(d,
$q$        select jsonb_build_object('tipo', 'pago', 'ids', to_jsonb(g.ids), 'fecha', g.fecha, 'valor', g.recibido,$q$,
$q$        select jsonb_build_object('tipo', 'pago', 'ids', to_jsonb(g.ids), 'fecha', g.fecha, 'valor', g.recibido, 'pago_grupo', g.grupo,$q$);
  n := replace(n,
$q$          select coalesce(a.pago_grupo, a.id) as k, array_agg(a.id) as ids, min(a.fecha) as fecha, sum(a.monto) as recibido,
                 min(c.nombre) as cliente, string_agg(distinct f.numero, ', ') as facturas
          from public.factura_abonos a
          join public.facturas_venta f on f.id = a.factura_id
          join public.clientes c on c.id = f.cliente_id
          where a.tipo = 'pago' and f.empresa_emisora_id = v_emp and a.fecha between m.fecha - 7 and m.fecha + 7
            and not public._fn_ya_conciliado('abono', a.id)
          group by 1$q$,
$q$          select k, coalesce(array_agg(id) filter (where not es_recaudo), '{}') as ids, min(fecha) as fecha, sum(monto) as recibido,
                 min(cliente) as cliente, string_agg(distinct doc, ', ') as facturas,
                 (array_agg(grupo) filter (where grupo is not null))[1] as grupo
          from (
            select coalesce(a.pago_grupo, a.id) as k, a.id, a.fecha, a.monto, c.nombre as cliente, f.numero as doc, a.pago_grupo as grupo, false as es_recaudo
            from public.factura_abonos a
            join public.facturas_venta f on f.id = a.factura_id
            join public.clientes c on c.id = f.cliente_id
            where a.tipo = 'pago' and a.recaudo_id is null and f.empresa_emisora_id = v_emp and a.fecha between m.fecha - 7 and m.fecha + 7
              and not public._fn_ya_conciliado('abono', a.id)
            union all
            select r.pago_grupo, r.id, r.fecha, r.monto, coalesce(c.nombre, 'Por identificar'),
                   case when r.cliente_id is null then 'recaudo por identificar' else 'saldo a favor' end, r.pago_grupo, true
            from public.recaudos r left join public.clientes c on c.id = r.cliente_id
            where r.empresa_emisora_id = v_emp and r.fecha between m.fecha - 7 and m.fecha + 7
              and lower(r.metodo) <> 'efectivo' and not public._fn_ya_conciliado('recaudo', r.id)
          ) s
          group by 1$q$);
  if n = d or n !~ 'es_recaudo' then raise exception 'No se aplicó el cambio en fn_conciliacion_sugerencias'; end if;
  execute n;

  d := pg_get_functiondef('public._fn_ya_conciliado'::regproc);
  n := replace(d, $q$      when 'registro' then p_id = any(m.registro_pago_ids) end);$q$,
                  $q$      when 'registro' then p_id = any(m.registro_pago_ids)
      when 'recaudo' then p_id = any(m.recaudo_ids) end);$q$);
  if n = d then raise exception 'No se aplicó el cambio en _fn_ya_conciliado'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliar_movimiento'::regproc);
  n := replace(d, $q$v_suma numeric := 0; v_emp uuid;$q$, $q$v_suma numeric := 0; v_emp uuid; v_rec uuid[] := '{}';$q$);
  n := replace(n,
$q$    v_abonos := v_abonos || coalesce((select array_agg(id) from public.factura_abonos where pago_grupo = (p->>'pago_grupo')::uuid and tipo = 'pago'), '{}');
  end if;

  if cardinality(v_abonos) > 0 then$q$,
$q$    v_abonos := v_abonos || coalesce((select array_agg(id) from public.factura_abonos where pago_grupo = (p->>'pago_grupo')::uuid and tipo = 'pago' and recaudo_id is null), '{}');
    v_rec := coalesce((select array_agg(id) from public.recaudos where pago_grupo = (p->>'pago_grupo')::uuid), '{}');
  end if;

  if cardinality(v_rec) > 0 then
    if m.valor <= 0 then raise exception 'Un pago de cliente solo concilia una entrada del banco.'; end if;
    if exists (select 1 from unnest(v_rec) i where public._fn_ya_conciliado('recaudo', i)) then raise exception 'Ese pago ya está conciliado con otro movimiento.'; end if;
    if exists (select 1 from public.recaudos where id = any(v_rec) and empresa_emisora_id <> v_emp) then
      raise exception 'El recaudo es de otra empresa.';
    end if;
  end if;

  if cardinality(v_abonos) > 0 or cardinality(v_rec) > 0 then$q$);
  n := replace(n,
$q$    select sum(monto) into v_suma from public.factura_abonos where id = any(v_abonos);$q$,
$q$    v_suma := coalesce((select sum(monto) from public.factura_abonos where id = any(v_abonos)), 0)
            + coalesce((select sum(monto) from public.recaudos where id = any(v_rec)), 0);$q$);
  n := replace(n,
$q$    if exists (select 1 from unnest(v_abonos) i where public._fn_ya_conciliado('abono', i)) then raise exception 'Ese pago ya está conciliado con otro movimiento.'; end if;
    if exists (select 1 from public.factura_abonos a join public.facturas_venta f on f.id = a.factura_id
               where a.id = any(v_abonos) and (a.tipo <> 'pago' or f.empresa_emisora_id <> v_emp)) then$q$,
$q$    if exists (select 1 from unnest(v_abonos) i where public._fn_ya_conciliado('abono', i)) then raise exception 'Ese pago ya está conciliado con otro movimiento.'; end if;
    if exists (select 1 from public.factura_abonos a join public.facturas_venta f on f.id = a.factura_id
               where a.id = any(v_abonos) and (a.tipo <> 'pago' or a.recaudo_id is not null or f.empresa_emisora_id <> v_emp)) then$q$);
  n := replace(n,
$q$  update public.banco_movimientos set estado = 'conciliado', clase = v_clase, abono_ids = v_abonos, cxp_ids = v_cxp,$q$,
$q$  update public.banco_movimientos set estado = 'conciliado', clase = v_clase, abono_ids = v_abonos, cxp_ids = v_cxp, recaudo_ids = v_rec,$q$);
  if n = d or n !~ 'recaudo_ids = v_rec' or n !~ 'a.recaudo_id is not null' or n !~ 'from public.recaudos where id = any\(v_rec\)\), 0\);' then
    raise exception 'No se aplicó el cambio en fn_conciliar_movimiento';
  end if;
  execute n;

  d := pg_get_functiondef('public.fn_conciliacion_sin_banco'::regproc);
  n := replace(d,
$q$  where a.tipo = 'pago' and f.empresa_emisora_id = v_emp and a.fecha between p_desde and p_hasta
    and coalesce(lower(a.metodo), '') not in ('efectivo') and not public._fn_ya_conciliado('abono', a.id)
  group by coalesce(a.pago_grupo, a.id)$q$,
$q$  where a.tipo = 'pago' and a.recaudo_id is null and f.empresa_emisora_id = v_emp and a.fecha between p_desde and p_hasta
    and coalesce(lower(a.metodo), '') not in ('efectivo') and not public._fn_ya_conciliado('abono', a.id)
  group by coalesce(a.pago_grupo, a.id)
  union all
  select 'recaudo', array[r.id], r.fecha, r.monto, coalesce(c.nombre, 'Recaudo por identificar') || coalesce(' · ' || r.referencia, '')
  from public.recaudos r left join public.clientes c on c.id = r.cliente_id
  where r.empresa_emisora_id = v_emp and r.fecha between p_desde and p_hasta and lower(r.metodo) <> 'efectivo'
    and not public._fn_ya_conciliado('recaudo', r.id)$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_conciliacion_sin_banco'; end if;
  execute n;

  -- Flujo de caja: lo que hay que devolverle al cliente sale como pago.
  d := pg_get_functiondef('public.fn_flujo_caja'::regproc);
  n := replace(d,
$q$    where j.estado = 'por_devolver'
  ), todos as ($q$,
$q$    where j.estado = 'por_devolver'
    union all
    select 'pago', 'devolucion', v_hoy, r.fecha, r.disponible,
           concat_ws(' · ', 'Devolución de un pago de más', r.cliente_nombre), r.empresa_emisora_id
    from public.v_recaudos r where r.estado = 'devolver' and r.disponible > 0
  ), todos as ($q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_flujo_caja'; end if;
  execute n;
end $$;
