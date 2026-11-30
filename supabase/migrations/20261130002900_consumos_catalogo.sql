-- Consumos con catálogo (F1.4.3) e invitados adicionales en un toque (F1.4.4).
-- El precio lo pone la base con la lista del cliente del evento: nadie cobra
-- distinto por lo mismo. Texto libre solo con motivo. Bitácora de cambios.

alter table public.evento_cargos_adicionales
  add column if not exists tipo text not null default 'libre',
  add column if not exists item_id uuid,
  add column if not exists motivo text;
alter table public.evento_cargos_adicionales drop constraint if exists evento_cargos_tipo_check;
alter table public.evento_cargos_adicionales add constraint evento_cargos_tipo_check
  check (tipo in ('plato', 'menaje', 'hora_extra', 'invitados', 'libre', 'cambio_tardio'));
alter table public.evento_cargos_adicionales alter column registrado_por set default auth.uid();
update public.evento_cargos_adicionales set tipo = 'plato', item_id = plato_id where plato_id is not null and tipo = 'libre';
update public.evento_cargos_adicionales set tipo = 'cambio_tardio' where concepto like 'Cambio tardío:%' and tipo = 'libre';

-- ── Bitácora ───────────────────────────────────────────────────────────────
create table if not exists public.evento_cargos_log (
  id uuid primary key default gen_random_uuid(),
  cargo_id uuid not null,
  evento_id uuid not null,
  accion text not null check (accion in ('creado', 'editado', 'borrado')),
  antes jsonb,
  despues jsonb,
  usuario uuid default auth.uid(),
  at timestamptz not null default now()
);
alter table public.evento_cargos_log enable row level security;
drop policy if exists leer on public.evento_cargos_log;
create policy leer on public.evento_cargos_log for select to authenticated
  using (public.has_any_role('{admin,comercial,finanzas}'::public.user_role[]) or public.es_encargado_evento(evento_id));

create or replace function public.trg_cargos_log()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.evento_cargos_log (cargo_id, evento_id, accion, antes, despues)
  values (coalesce(new.id, old.id), coalesce(new.evento_id, old.evento_id),
          case tg_op when 'INSERT' then 'creado' when 'UPDATE' then 'editado' else 'borrado' end,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;
drop trigger if exists cargos_log on public.evento_cargos_adicionales;
create trigger cargos_log after insert or update or delete on public.evento_cargos_adicionales
  for each row execute function public.trg_cargos_log();

-- ── Precio de un ítem para el cliente del evento ───────────────────────────
create or replace function public.fn_cliente_de_evento(p_evento_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.cliente_id from public.eventos e
  join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
  join public.cotizaciones c on c.id = v.cotizacion_id
  where e.id = p_evento_id;
$$;

-- Hora extra de un cargo: por hora, la tarifa; por jornada, tarifa / horas.
create or replace function public.fn_precio_hora_extra(p_cargo_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case modalidad_cobro
           when 'por_hora' then tarifa
           when 'jornada_9h' then round(tarifa / 9)
           when 'jornada_10h' then round(tarifa / 10)
           when 'jornada_hasta_10h' then round(tarifa / 10)
           when 'jornada_nocturna' then round(tarifa / 9)
           else null
         end
  from public.personal_costos_catalogo where id = p_cargo_id;
$$;

-- Catálogo para el selector del celular, con el precio ya calculado para el cliente.
create or replace function public.fn_catalogo_consumos(p_evento_id uuid)
returns table (tipo text, item_id uuid, nombre text, detalle text, precio numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with cli as (select public.fn_cliente_de_evento(p_evento_id) as id)
  select 'plato', p.id, p.nombre, p.categoria,
         public.fn_precio_para_cliente((select id from cli), 'plato', p.id, p.precio)
  from public.platos_catalogo p
  union all
  select 'menaje', m.id, m.nombre, m.categoria,
         public.fn_precio_para_cliente((select id from cli), 'menaje', m.id, m.precio_alquiler)
  from public.menaje_catalogo m where m.activo
  union all
  select 'hora_extra', pc.id, 'Hora extra · ' || pc.rol, pc.modalidad_cobro,
         public.fn_precio_para_cliente((select id from cli), 'personal', pc.id, public.fn_precio_hora_extra(pc.id))
  from public.personal_costos_catalogo pc
  where public.has_any_role('{admin,comercial}'::public.user_role[]) or public.es_encargado_evento(p_evento_id);
$$;
revoke execute on function public.fn_catalogo_consumos(uuid) from public, anon;
grant execute on function public.fn_catalogo_consumos(uuid) to authenticated;

-- ── Agregar un consumo ─────────────────────────────────────────────────────
create or replace function public.fn_agregar_consumo(
  p_evento_id uuid, p_tipo text, p_item_id uuid, p_cantidad numeric,
  p_concepto text default null, p_precio numeric default null, p_motivo text default null,
  p_ocurrido_at timestamptz default null, p_notas text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cli uuid;
  v_nombre text;
  v_precio numeric;
  v_id uuid;
begin
  if not (public.has_any_role('{admin,comercial}'::public.user_role[]) or public.es_encargado_evento(p_evento_id)) then
    raise exception 'Solo comercial, administración o el encargado del evento registran consumos.' using errcode = '42501';
  end if;
  if exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada) then
    raise exception 'El evento ya está facturado.' using errcode = '22023';
  end if;
  if p_cantidad is null or p_cantidad <= 0 then
    raise exception 'La cantidad tiene que ser mayor que cero.' using errcode = '22023';
  end if;
  v_cli := public.fn_cliente_de_evento(p_evento_id);

  if p_tipo = 'plato' then
    select nombre, public.fn_precio_para_cliente(v_cli, 'plato', id, precio) into v_nombre, v_precio
    from public.platos_catalogo where id = p_item_id;
  elsif p_tipo = 'menaje' then
    select nombre, public.fn_precio_para_cliente(v_cli, 'menaje', id, precio_alquiler) into v_nombre, v_precio
    from public.menaje_catalogo where id = p_item_id;
  elsif p_tipo = 'hora_extra' then
    select 'Hora extra · ' || rol, public.fn_precio_para_cliente(v_cli, 'personal', id, public.fn_precio_hora_extra(id))
      into v_nombre, v_precio
    from public.personal_costos_catalogo where id = p_item_id;
    if v_nombre is not null and v_precio is null then
      -- Cargo por evento: no hay precio por hora; se escribe con motivo.
      if p_precio is null or coalesce(trim(p_motivo), '') = '' then
        raise exception 'Ese cargo se cobra por evento: escribe el precio de la hora extra y el motivo.' using errcode = '22023';
      end if;
      v_precio := p_precio;
    end if;
  elsif p_tipo = 'libre' then
    if coalesce(trim(p_concepto), '') = '' or p_precio is null or p_precio < 0 then
      raise exception 'Escribe qué se consumió y su precio.' using errcode = '22023';
    end if;
    if coalesce(trim(p_motivo), '') = '' then
      raise exception 'Un consumo fuera del catálogo necesita motivo.' using errcode = '22023';
    end if;
    v_nombre := trim(p_concepto);
    v_precio := p_precio;
  else
    raise exception 'Tipo de consumo inválido.' using errcode = '22023';
  end if;
  if v_nombre is null then raise exception 'El ítem no existe.' using errcode = '22023'; end if;

  insert into public.evento_cargos_adicionales (evento_id, plato_id, tipo, item_id, concepto, cantidad, precio_unitario,
                                                ocurrido_at, notas, motivo)
  values (p_evento_id, case when p_tipo = 'plato' then p_item_id end, p_tipo, p_item_id, v_nombre, p_cantidad, coalesce(v_precio, 0),
          coalesce(p_ocurrido_at, now()), nullif(trim(p_notas), ''), nullif(trim(p_motivo), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.fn_agregar_consumo(uuid, text, uuid, numeric, text, numeric, text, timestamptz, text) from public, anon;
grant execute on function public.fn_agregar_consumo(uuid, text, uuid, numeric, text, numeric, text, timestamptz, text) to authenticated;

-- ── Invitados adicionales (F1.4.4) ─────────────────────────────────────────
-- Por persona = cantidad del plato en el menú / invitados del evento. Se
-- redondea hacia arriba (no quedarse corto) y se cobra a precio de lista.
create or replace function public.fn_previa_invitados(p_evento_id uuid, p_invitados int)
returns table (plato_id uuid, nombre text, por_persona numeric, cantidad int, precio numeric, subtotal numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with e as (select numero_invitados as n from public.eventos where id = p_evento_id),
       cli as (select public.fn_cliente_de_evento(p_evento_id) as id)
  select r.plato_id, r.nombre,
         round(r.cantidad::numeric / nullif((select n from e), 0), 2),
         ceil(r.cantidad::numeric * p_invitados / nullif((select n from e), 0))::int,
         public.fn_precio_para_cliente((select id from cli), 'plato', r.plato_id, coalesce(pc.precio, r.precio_unitario)),
         ceil(r.cantidad::numeric * p_invitados / nullif((select n from e), 0))
           * public.fn_precio_para_cliente((select id from cli), 'plato', r.plato_id, coalesce(pc.precio, r.precio_unitario))
  from public.evento_requerimiento_platos r
  left join public.platos_catalogo pc on pc.id = r.plato_id
  where r.evento_id = p_evento_id and r.cantidad > 0 and coalesce((select n from e), 0) > 0
    and (public.has_any_role('{admin,comercial}'::public.user_role[]) or public.es_encargado_evento(p_evento_id))
  order by r.nombre;
$$;
revoke execute on function public.fn_previa_invitados(uuid, int) from public, anon;
grant execute on function public.fn_previa_invitados(uuid, int) to authenticated;

create or replace function public.fn_agregar_invitados(p_evento_id uuid, p_invitados int, p_notas text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n int;
  v_total numeric := 0;
  v_lineas int := 0;
  r record;
begin
  if not (public.has_any_role('{admin,comercial}'::public.user_role[]) or public.es_encargado_evento(p_evento_id)) then
    raise exception 'Solo comercial, administración o el encargado del evento registran consumos.' using errcode = '42501';
  end if;
  if p_invitados is null or p_invitados <= 0 then
    raise exception 'Escribe cuántos invitados adicionales.' using errcode = '22023';
  end if;
  select numero_invitados into v_n from public.eventos where id = p_evento_id;
  if coalesce(v_n, 0) = 0 then
    raise exception 'El evento no tiene número de invitados: no se puede calcular por persona.' using errcode = '22023';
  end if;
  for r in select * from public.fn_previa_invitados(p_evento_id, p_invitados) loop
    insert into public.evento_cargos_adicionales (evento_id, plato_id, tipo, item_id, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id, r.plato_id, 'invitados', r.plato_id, format('Invitados adicionales (+%s): %s', p_invitados, r.nombre),
            r.cantidad, r.precio, nullif(trim(p_notas), ''));
    v_total := v_total + r.subtotal;
    v_lineas := v_lineas + 1;
  end loop;
  if v_lineas = 0 then
    raise exception 'El evento no tiene platos en el menú.' using errcode = '22023';
  end if;
  return jsonb_build_object('lineas', v_lineas, 'total', v_total);
end;
$$;
revoke execute on function public.fn_agregar_invitados(uuid, int, text) from public, anon;
grant execute on function public.fn_agregar_invitados(uuid, int, text) to authenticated;

-- Los cargos que genera el cambio tardío (F1.2.4) quedan con su tipo.
do $mig$
declare v_def text;
begin
  select pg_get_functiondef('public.fn_aplicar_cambio_evento(uuid,jsonb,text)'::regprocedure) into v_def;
  if position('''cambio_tardio'', ''Cambio tardío' in v_def) > 0 then return; end if;
  execute replace(v_def,
    'insert into public.evento_cargos_adicionales (evento_id, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id, ''Cambio tardío: ''',
    'insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas)
    values (p_evento_id, ''cambio_tardio'', ''Cambio tardío: ''');
end
$mig$;
