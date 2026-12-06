-- B2 · Caja menor. No existía: las compras en efectivo (plaza, emergencias del evento) no entraban a
-- ningún lado. Una caja tiene un fondo; se recarga desde el banco, cada gasto sale de ella y el arqueo
-- compara lo contado contra lo que debería haber (la diferencia queda como ajuste).
-- Cada gasto crea su cuenta por pagar ya pagada con método "caja menor" (así entra a los gastos por
-- categoría y no la busca la conciliación bancaria). Si es de un evento, también queda en el costo del
-- evento (`evento_costos`) y el estado de resultados no lo cuenta dos veces como gasto general.

create table if not exists public.cajas_menores (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  empresa_emisora_id uuid references public.empresas_emisoras(id),
  responsable text,
  fondo numeric not null default 0 check (fondo >= 0),
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.caja_movimientos (
  id uuid primary key default gen_random_uuid(),
  caja_id uuid not null references public.cajas_menores(id),
  fecha date not null default current_date,
  tipo text not null check (tipo in ('recarga', 'gasto', 'ajuste')),
  monto numeric not null check ((tipo = 'ajuste' and monto <> 0) or monto > 0),
  descripcion text,
  categoria text,
  proveedor_id uuid references public.proveedores(id),
  evento_id uuid references public.eventos(id),
  numero_factura text,
  soporte_path text,
  cxp_id uuid references public.cuentas_por_pagar(id),
  evento_costo_id uuid,
  anulado boolean not null default false,
  anulado_motivo text,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists caja_movimientos_caja_idx on public.caja_movimientos (caja_id, fecha);

create table if not exists public.caja_arqueos (
  id uuid primary key default gen_random_uuid(),
  caja_id uuid not null references public.cajas_menores(id),
  fecha date not null default current_date,
  contado numeric not null check (contado >= 0),
  teorico numeric not null,
  diferencia numeric not null,
  ajuste_id uuid references public.caja_movimientos(id),
  notas text,
  registrado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.cajas_menores enable row level security;
alter table public.caja_movimientos enable row level security;
alter table public.caja_arqueos enable row level security;
drop policy if exists caja_arq_leer on public.caja_arqueos;
create policy caja_arq_leer on public.caja_arqueos for select to authenticated
  using (public.has_any_role_ver('{admin,finanzas,compras}'::public.user_role[]));
drop policy if exists cajas_leer on public.cajas_menores;
create policy cajas_leer on public.cajas_menores for select to authenticated
  using (public.has_any_role_ver('{admin,finanzas,compras}'::public.user_role[]));
drop policy if exists caja_mov_leer on public.caja_movimientos;
create policy caja_mov_leer on public.caja_movimientos for select to authenticated
  using (public.has_any_role_ver('{admin,finanzas,compras}'::public.user_role[]));

create or replace view public.v_cajas_menores with (security_invoker = true) as
select k.*, e.nombre as empresa,
       coalesce(sum(case m.tipo when 'recarga' then m.monto when 'gasto' then -m.monto else m.monto end) filter (where not m.anulado), 0) as saldo,
       (select max(a.fecha) from public.caja_arqueos a where a.caja_id = k.id) as ultimo_arqueo
from public.cajas_menores k
left join public.empresas_emisoras e on e.id = k.empresa_emisora_id
left join public.caja_movimientos m on m.caja_id = k.id
group by k.id, e.nombre;

create or replace function public._fn_saldo_caja(p_caja uuid)
returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(case tipo when 'recarga' then monto when 'gasto' then -monto else monto end), 0)
  from public.caja_movimientos where caja_id = p_caja and not anulado;
$$;

create or replace function public.fn_crear_caja_menor(p_nombre text, p_empresa uuid, p_responsable text, p_fondo numeric)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas crea cajas.' using errcode = '42501';
  end if;
  if nullif(trim(p_nombre), '') is null then raise exception 'Ponle nombre a la caja.' using errcode = '22023'; end if;
  insert into public.cajas_menores (nombre, empresa_emisora_id, responsable, fondo)
  values (trim(p_nombre), p_empresa, nullif(trim(p_responsable), ''), coalesce(p_fondo, 0)) returning id into v;
  return v;
end $$;

create or replace function public.fn_recargar_caja(p_caja uuid, p_fecha date, p_monto numeric, p_descripcion text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas recarga la caja.' using errcode = '42501';
  end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'Escribe cuánto entra a la caja.' using errcode = '22023'; end if;
  insert into public.caja_movimientos (caja_id, fecha, tipo, monto, descripcion)
  values (p_caja, coalesce(p_fecha, current_date), 'recarga', p_monto, coalesce(nullif(trim(p_descripcion), ''), 'Recarga'))
  returning id into v;
  return v;
end $$;

-- Gasto de caja: { caja_id, fecha, monto, descripcion, categoria, proveedor_id?, evento_id?, numero_factura?, soporte_path? }
create or replace function public.fn_gasto_caja(p jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare k record; v_monto numeric := coalesce(nullif(p->>'monto', '')::numeric, 0); v_fecha date := coalesce(nullif(p->>'fecha', '')::date, current_date);
        v_prov uuid := nullif(p->>'proveedor_id', '')::uuid; v_evento uuid := nullif(p->>'evento_id', '')::uuid;
        v_cat text := nullif(trim(p->>'categoria'), ''); v_desc text := nullif(trim(p->>'descripcion'), '');
        v_cxp uuid; v_costo uuid; v_mov uuid; v_saldo numeric;
begin
  if not public.has_any_role('{admin,finanzas,compras}'::public.user_role[]) then
    raise exception 'Sin permiso para registrar gastos de caja.' using errcode = '42501';
  end if;
  select * into k from public.cajas_menores where id = (p->>'caja_id')::uuid and activo for update;
  if not found then raise exception 'La caja no existe o está cerrada.' using errcode = '22023'; end if;
  if v_monto <= 0 then raise exception 'Escribe cuánto se gastó.' using errcode = '22023'; end if;
  if v_cat is null then raise exception 'Elige la categoría del gasto.' using errcode = '22023'; end if;
  if v_desc is null then raise exception 'Escribe qué se compró.' using errcode = '22023'; end if;
  v_saldo := public._fn_saldo_caja(k.id);
  if v_monto > v_saldo + 0.5 then raise exception 'En la caja quedan % y el gasto es de %.', round(v_saldo), round(v_monto) using errcode = '22023'; end if;
  if v_prov is null then
    select id into v_prov from public.proveedores where nombre = 'Caja menor (sin proveedor)' limit 1;
    if v_prov is null then
      insert into public.proveedores (nombre, activo, notas) values ('Caja menor (sin proveedor)', true, 'Gastos de caja menor sin proveedor identificado')
      returning id into v_prov;
    end if;
  end if;
  insert into public.cuentas_por_pagar (proveedor_id, origen, evento_id, numero_factura, fecha_factura, monto, vencimiento, estado, pagado_at,
                                        metodo_pago, notas, creada_por, categoria, empresa_emisora_id, factura_path)
  values (v_prov, 'gasto', v_evento, nullif(trim(p->>'numero_factura'), ''), v_fecha, v_monto, v_fecha, 'pagada', v_fecha,
          'caja menor', 'Caja menor · ' || k.nombre || ' · ' || v_desc, auth.uid(), v_cat, k.empresa_emisora_id, nullif(p->>'soporte_path', ''))
  returning id into v_cxp;
  if v_evento is not null then
    insert into public.evento_costos (evento_id, categoria, descripcion, proveedor, monto, estado_pago)
    values (v_evento, v_cat, v_desc || ' (caja menor)', (select nombre from public.proveedores where id = v_prov), v_monto, 'pagado')
    returning id into v_costo;
  end if;
  insert into public.caja_movimientos (caja_id, fecha, tipo, monto, descripcion, categoria, proveedor_id, evento_id, numero_factura,
                                       soporte_path, cxp_id, evento_costo_id)
  values (k.id, v_fecha, 'gasto', v_monto, v_desc, v_cat, nullif(p->>'proveedor_id', '')::uuid, v_evento, nullif(trim(p->>'numero_factura'), ''),
          nullif(p->>'soporte_path', ''), v_cxp, v_costo)
  returning id into v_mov;
  return v_mov;
end $$;

-- Arqueo: lo contado contra lo que debería haber; la diferencia queda como ajuste (faltante o sobrante).
create or replace function public.fn_arqueo_caja(p_caja uuid, p_fecha date, p_contado numeric, p_notas text)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare v_saldo numeric; v_dif numeric; v_aj uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas hace el arqueo.' using errcode = '42501';
  end if;
  if p_contado is null or p_contado < 0 then raise exception 'Escribe cuánto hay contado.' using errcode = '22023'; end if;
  perform 1 from public.cajas_menores where id = p_caja for update;
  v_saldo := public._fn_saldo_caja(p_caja);
  v_dif := round(p_contado - v_saldo);
  if v_dif <> 0 then
    insert into public.caja_movimientos (caja_id, fecha, tipo, monto, descripcion)
    values (p_caja, coalesce(p_fecha, current_date), 'ajuste', v_dif,
            case when v_dif < 0 then 'Faltante en el arqueo' else 'Sobrante en el arqueo' end || coalesce(' · ' || nullif(trim(p_notas), ''), ''))
    returning id into v_aj;
  end if;
  insert into public.caja_arqueos (caja_id, fecha, contado, teorico, diferencia, ajuste_id, notas)
  values (p_caja, coalesce(p_fecha, current_date), p_contado, v_saldo, v_dif, v_aj, nullif(trim(p_notas), ''));
  return v_dif;
end $$;

-- Anular un movimiento de caja (un gasto mal registrado): también anula su cuenta y su costo del evento.
create or replace function public.fn_anular_movimiento_caja(p_mov uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare m record;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas anula movimientos de caja.' using errcode = '42501';
  end if;
  if nullif(trim(p_motivo), '') is null then raise exception 'Escribe el motivo.' using errcode = '22023'; end if;
  select * into m from public.caja_movimientos where id = p_mov and not anulado for update;
  if not found then raise exception 'El movimiento no existe o ya está anulado.' using errcode = '22023'; end if;
  if m.tipo = 'recarga' and public._fn_saldo_caja(m.caja_id) - m.monto < -0.5 then
    raise exception 'Sin esa recarga la caja quedaría en negativo.' using errcode = '22023';
  end if;
  if m.cxp_id is not null then
    delete from public.cxp_pagos where cxp_id = m.cxp_id;
    update public.cuentas_por_pagar set estado = 'anulada', notas = concat_ws(' · ', notas, 'Anulada: ' || trim(p_motivo)), updated_at = now()
    where id = m.cxp_id;
  end if;
  if m.evento_costo_id is not null then delete from public.evento_costos where id = m.evento_costo_id; end if;
  update public.caja_movimientos set anulado = true, anulado_motivo = trim(p_motivo) where id = p_mov;
end $$;

do $$
declare f text;
begin
  foreach f in array array['fn_crear_caja_menor(text, uuid, text, numeric)', 'fn_recargar_caja(uuid, date, numeric, text)',
                           'fn_gasto_caja(jsonb)', 'fn_arqueo_caja(uuid, date, numeric, text)', 'fn_anular_movimiento_caja(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke execute on function public._fn_saldo_caja(uuid) from public, anon, authenticated;
end $$;

-- Estado de resultados: el gasto de un evento ya está en el costo del evento; no sumarlo como gasto general.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_datos_resultados'::regproc);
  n := replace(d, $q$where c.origen = 'gasto' and c.estado <> 'anulada' and c.fecha_factura between p_desde and p_hasta$q$,
                  $q$where c.origen = 'gasto' and c.evento_id is null and c.estado <> 'anulada' and c.fecha_factura between p_desde and p_hasta$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_datos_resultados'; end if;
  execute n;
end $$;
