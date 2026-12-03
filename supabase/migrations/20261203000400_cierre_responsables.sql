-- Cierre del evento: quién asume cada sobrecosto (2026-12-03, pedido de JP).
--  · Menaje roto o perdido por culpa de Selecta: no se cobra y entra como costo del evento (baja el margen).
--    Nadie del equipo lo paga. Finanzas/admin lo marcan directo; comercial sigue pidiéndolo con aprobación.
--  · Horas extra: al equipo siempre se le pagan; Finanzas decide si se le trasladan al cliente o las asume Selecta.
--  · Compras de emergencia: Finanzas decide si se le trasladan al cliente o las asume Selecta.

-- 1. Menaje: la culpa de Selecta se vuelve costo del evento
alter table public.menaje_exoneraciones add column if not exists costo_id uuid; -- sin FK: el trigger BEFORE borra la línea y un "on delete set null" tocaría la misma fila dos veces

create or replace function public.trg_exoneracion_costo()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_nombre text;
begin
  if tg_op = 'DELETE' then
    if old.costo_id is not null then delete from public.evento_costos where id = old.costo_id; end if;
    return old;
  end if;
  if new.estado = 'aprobada' then
    select nombre into v_nombre from public.menaje_catalogo where id = new.menaje_id;
    if new.costo_id is null then
      insert into public.evento_costos (evento_id, categoria, descripcion, monto, estado_pago)
      values (new.evento_id, 'Pérdida de menaje', format('%s × %s · culpa de Selecta', new.cantidad, v_nombre), coalesce(new.valor, 0), 'pagado')
      returning id into new.costo_id;
    else
      update public.evento_costos set monto = coalesce(new.valor, 0),
             descripcion = format('%s × %s · culpa de Selecta', new.cantidad, v_nombre) where id = new.costo_id;
    end if;
  elsif new.costo_id is not null then
    delete from public.evento_costos where id = new.costo_id;
    new.costo_id := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_exoneracion_costo() from public, anon, authenticated;
drop trigger if exists exoneracion_costo on public.menaje_exoneraciones;
create trigger exoneracion_costo before insert or update or delete on public.menaje_exoneraciones
  for each row execute function public.trg_exoneracion_costo();
update public.menaje_exoneraciones set estado = estado where estado = 'aprobada' and costo_id is null;

create or replace function public.fn_menaje_responsable(p_evento_id uuid, p_menaje_id uuid, p_cantidad int, p_selecta boolean, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare v_perdido int; v_costo numeric; v_ex uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo Finanzas define de quién fue la culpa.' using errcode = '42501';
  end if;
  if exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada) then
    raise exception 'El evento ya está facturado.' using errcode = '22023';
  end if;
  select id into v_ex from public.menaje_exoneraciones
   where evento_id = p_evento_id and menaje_id = p_menaje_id and estado in ('pendiente', 'aprobada') for update;

  if not p_selecta then
    -- Culpa del cliente: se cobra (deshace lo marcado como de Selecta o lo pendiente)
    if v_ex is not null then
      update public.menaje_exoneraciones set estado = 'rechazada' where id = v_ex;
      update public.aprobaciones set estado = 'rechazada', resuelto_at = now(), resuelto_por = auth.uid()
       where id = (select aprobacion_id from public.menaje_exoneraciones where id = v_ex) and estado = 'pendiente';
    end if;
    return;
  end if;

  select coalesce(sum(coalesce(mi.merma, 0) + coalesce(mi.faltante, 0)), 0)::int into v_perdido
  from public.menaje_movimientos mm join public.menaje_mov_items mi on mi.movimiento_id = mm.id
  where mm.evento_id = p_evento_id and mm.tipo = 'ingreso' and mm.estado = 'confirmado' and mi.menaje_id = p_menaje_id;
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > v_perdido then
    raise exception 'La cantidad tiene que estar entre 1 y % (lo perdido).', v_perdido using errcode = '22023';
  end if;
  select coalesce(costo_reposicion, 0) into v_costo from public.menaje_catalogo where id = p_menaje_id;

  if v_ex is null then
    insert into public.menaje_exoneraciones (evento_id, menaje_id, cantidad, valor, motivo, estado)
    values (p_evento_id, p_menaje_id, p_cantidad, p_cantidad * v_costo, coalesce(nullif(trim(p_motivo), ''), 'Culpa de Selecta'), 'aprobada');
  else
    update public.menaje_exoneraciones
       set cantidad = p_cantidad, valor = p_cantidad * v_costo, estado = 'aprobada',
           motivo = coalesce(nullif(trim(p_motivo), ''), motivo)
     where id = v_ex;
    update public.aprobaciones set estado = 'aprobada', resuelto_at = now(), resuelto_por = auth.uid()
     where id = (select aprobacion_id from public.menaje_exoneraciones where id = v_ex) and estado = 'pendiente';
  end if;
end;
$$;
revoke execute on function public.fn_menaje_responsable(uuid, uuid, int, boolean, text) from public, anon;
grant execute on function public.fn_menaje_responsable(uuid, uuid, int, boolean, text) to authenticated;

-- 2. Horas extra: Finanzas decide si se trasladan
alter table public.eventos add column if not exists horas_extra_asume text check (horas_extra_asume in ('cliente', 'selecta'));
alter table public.eventos add column if not exists horas_extra_decidido_por uuid references auth.users(id) on delete set null;

create or replace function public.fn_puede_horas_extra(p_evento_id uuid)
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select public.has_any_role('{admin,comercial,operaciones,finanzas}'::public.user_role[]) or public.es_encargado_evento(p_evento_id);
$$;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_aplicar_horas_extra(uuid)'::regprocedure);
  n := replace(d, $a$v_id uuid;
begin$a$, $b$v_id uuid; v_asume text;
begin$b$);
  n := replace(n, $a$  drop table if exists _hx;$a$, $b$  select horas_extra_asume into v_asume from public.eventos where id = p_evento_id;
  drop table if exists _hx;$b$);
  n := replace(n, $a$if r.horas <= 0 then$a$, $b$if r.horas <= 0 or v_asume = 'selecta' then$b$);
  n := replace(n, $a$  return jsonb_build_object(
    'cargos', v_cargos,$a$, $b$  if v_asume is null and exists (select 1 from _hx where horas_extra > 0) then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select ur.user_id, 'Horas extra por decidir',
           format('%s: ¿se le cobran al cliente o las asume Selecta?', (select nombre_evento from public.eventos where id = p_evento_id)),
           '/eventos/' || p_evento_id || '?tab=financiero'
    from public.user_roles ur where ur.role = 'finanzas' and ur.user_id is distinct from auth.uid()
      and not exists (select 1 from public.notificaciones x where x.user_id = ur.user_id and x.leida_at is null
                      and x.titulo = 'Horas extra por decidir' and x.enlace = '/eventos/' || p_evento_id || '?tab=financiero');
  end if;
  return jsonb_build_object(
    'asume', v_asume,
    'cargos', v_cargos,$b$);
  if n = d or position('v_asume = ''selecta''' in n) = 0 or position('Horas extra por decidir' in n) = 0 or position('v_asume text;' in n) = 0 then
    raise exception 'fn_aplicar_horas_extra: el reemplazo no aplicó';
  end if;
  execute n;
end $$;

create or replace function public.fn_decidir_horas_extra(p_evento_id uuid, p_cliente boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo Finanzas decide quién asume las horas extra.' using errcode = '42501';
  end if;
  update public.eventos set horas_extra_asume = case when p_cliente then 'cliente' else 'selecta' end,
         horas_extra_decidido_por = auth.uid()
   where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;
  return public.fn_aplicar_horas_extra(p_evento_id);
end;
$$;
revoke execute on function public.fn_decidir_horas_extra(uuid, boolean) from public, anon;
grant execute on function public.fn_decidir_horas_extra(uuid, boolean) to authenticated;

-- 3. Compras de emergencia: Finanzas decide si se trasladan
alter table public.evento_compras_emergencia add column if not exists traslado_decidido_en timestamptz;
alter table public.evento_compras_emergencia add column if not exists traslado_decidido_por uuid references auth.users(id) on delete set null;

create or replace function public.fn_decidir_compra_emergencia(p_id uuid, p_cliente boolean)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare c record; v_cargo uuid;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo Finanzas decide quién asume la compra.' using errcode = '42501';
  end if;
  select * into c from public.evento_compras_emergencia where id = p_id for update;
  if not found then raise exception 'La compra no existe.' using errcode = '22023'; end if;
  if exists (select 1 from public.facturas_venta where evento_id = c.evento_id and not anulada) then
    raise exception 'El evento ya está facturado.' using errcode = '22023';
  end if;
  v_cargo := c.cargo_id;
  if p_cliente and v_cargo is null then
    insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, motivo, notas)
    values (c.evento_id, 'libre', 'Compra durante el evento: ' || c.descripcion, 1, c.monto,
            'Compra de emergencia trasladada al cliente', c.proveedor)
    returning id into v_cargo;
  elsif not p_cliente and v_cargo is not null then
    update public.evento_compras_emergencia set cargo_id = null where id = p_id;
    delete from public.evento_cargos_adicionales where id = v_cargo;
    v_cargo := null;
  end if;
  update public.evento_compras_emergencia
     set cargo_id = v_cargo, traslado_decidido_en = now(), traslado_decidido_por = auth.uid()
   where id = p_id;
end;
$$;
revoke execute on function public.fn_decidir_compra_emergencia(uuid, boolean) from public, anon;
grant execute on function public.fn_decidir_compra_emergencia(uuid, boolean) to authenticated;

-- 4. Lo que Finanzas tiene que decidir en el cierre de un evento
create or replace function public.fn_decisiones_cierre(p_evento_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select case when not public.has_any_role('{admin,finanzas,comercial}'::public.user_role[]) then null else jsonb_build_object(
    'facturado', exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada),
    'horas_extra', (select jsonb_build_object(
        'asume', e.horas_extra_asume,
        'horas', coalesce((select sum(ep.horas_extra) from public.evento_personal ep where ep.evento_id = e.id and not coalesce(ep.ausente, false)), 0),
        'pago_personal', coalesce((select sum(ep.pago_extra) from public.evento_personal ep where ep.evento_id = e.id and not coalesce(ep.ausente, false)), 0),
        'cobro_cliente', coalesce((select sum(ca.subtotal) from public.evento_cargos_adicionales ca where ca.evento_id = e.id and ca.tipo = 'hora_extra'), 0),
        'personas', (select count(*) from public.evento_personal ep where ep.evento_id = e.id and ep.horas_extra > 0 and not coalesce(ep.ausente, false)))
      from public.eventos e where e.id = p_evento_id),
    'compras', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'descripcion', c.descripcion, 'proveedor', c.proveedor, 'monto', c.monto, 'causa', c.causa,
        'al_cliente', c.cargo_id is not null, 'decidido', c.traslado_decidido_en is not null) order by c.created_at), '[]'::jsonb)
      from public.evento_compras_emergencia c where c.evento_id = p_evento_id)
  ) end;
$$;
revoke execute on function public.fn_decisiones_cierre(uuid) from public, anon;
grant execute on function public.fn_decisiones_cierre(uuid) to authenticated;
