-- Pedidos de cambio del cliente desde la propuesta pública (/compartido/:token).
--
-- Junto a cada plato o servicio el cliente puede "Pedir un cambio" (cambiar, quitar,
-- cantidad) con una nota, y uno general ("agregar algo"). El anónimo no escribe en
-- la tabla: todo pasa por fn_pedido_cliente_crear, que valida el token compartido
-- (igual que fn_aceptar_propuesta) y limita cuántos pedidos se mandan por enlace.
-- Al llegar uno se notifica al comercial de la cotización (o a los admin si no tiene).
-- En la cotización interna, admin/comercial los listan y los marcan aplicado/descartado.
--
-- Funciones:
--   fn_pedido_cliente_crear(token, ...)        anon + authenticated (valida token)
--   fn_pedidos_cliente_publicos(token)         anon + authenticated (valida token)
--   fn_pedidos_cliente_listar(cotizacion_id)   authenticated, admin/comercial
--   fn_pedido_cliente_resolver(id, estado)     authenticated, admin/comercial
--
-- Idempotente: se puede correr dos veces.

-- ── 1. Tabla ───────────────────────────────────────────────────────────────
create table if not exists public.cotizacion_pedidos_cliente (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references public.cotizaciones(id) on delete cascade,
  version_id uuid references public.cotizacion_versiones(id) on delete set null,
  token_id uuid references public.cotizacion_share_tokens(id) on delete set null,
  -- Qué ítem: plato | personal | transporte | menaje | lugar | general
  item_tipo text not null,
  -- Id del ítem en su catálogo (plato_id, personal_costo_id, transporte_id, menaje_id,
  -- id del lugar). Texto: un transporte calculado no tiene id de catálogo.
  item_ref text,
  -- Nombre del ítem cuando se pidió (si luego cambia la cotización, el pedido se entiende igual).
  item_nombre text,
  tipo text not null,
  cantidad numeric,
  nota text,
  estado text not null default 'pendiente',
  created_at timestamptz not null default now(),
  resuelto_at timestamptz,
  resuelto_por uuid references auth.users(id) on delete set null
);

alter table public.cotizacion_pedidos_cliente drop constraint if exists cotizacion_pedidos_cliente_item_tipo_chk;
alter table public.cotizacion_pedidos_cliente add constraint cotizacion_pedidos_cliente_item_tipo_chk
  check (item_tipo in ('plato', 'personal', 'transporte', 'menaje', 'lugar', 'general'));
alter table public.cotizacion_pedidos_cliente drop constraint if exists cotizacion_pedidos_cliente_tipo_chk;
alter table public.cotizacion_pedidos_cliente add constraint cotizacion_pedidos_cliente_tipo_chk
  check (tipo in ('cambiar', 'quitar', 'agregar', 'cantidad'));
alter table public.cotizacion_pedidos_cliente drop constraint if exists cotizacion_pedidos_cliente_estado_chk;
alter table public.cotizacion_pedidos_cliente add constraint cotizacion_pedidos_cliente_estado_chk
  check (estado in ('pendiente', 'aplicado', 'descartado'));
alter table public.cotizacion_pedidos_cliente drop constraint if exists cotizacion_pedidos_cliente_nota_chk;
alter table public.cotizacion_pedidos_cliente add constraint cotizacion_pedidos_cliente_nota_chk
  check (nota is null or length(nota) <= 1000);

create index if not exists cotizacion_pedidos_cliente_cot_idx
  on public.cotizacion_pedidos_cliente (cotizacion_id, created_at desc);
create index if not exists cotizacion_pedidos_cliente_token_idx
  on public.cotizacion_pedidos_cliente (token_id, created_at desc);

alter table public.cotizacion_pedidos_cliente enable row level security;
drop policy if exists leer on public.cotizacion_pedidos_cliente;
create policy leer on public.cotizacion_pedidos_cliente for select to authenticated
  using (public.has_any_role('{admin,comercial}'::public.user_role[]));
-- Sin políticas de escritura: se escribe solo por las funciones de abajo.

-- ── 2. El cliente manda un pedido (anónimo, por token) ─────────────────────
create or replace function public.fn_pedido_cliente_crear(
  p_token text,
  p_version_id uuid,
  p_item_tipo text,
  p_item_ref text,
  p_item_nombre text,
  p_tipo text,
  p_nota text,
  p_cantidad numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tok record;
  c record;
  v_nombre text;
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
  v_ref text := nullif(trim(coalesce(p_item_ref, '')), '');
  v_total int;
  v_recientes int;
  v_id uuid;
  v_opcion text;
  v_tipo_txt text;
begin
  select id, cotizacion_id, is_active, expires_at into v_tok
  from public.cotizacion_share_tokens where token = p_token;
  if not found or not v_tok.is_active or v_tok.expires_at < now() then
    raise exception 'El enlace ya no está vigente.' using errcode = '22023';
  end if;

  select id, nombre_cotizacion, comercial_id, vence_at into c
  from public.cotizaciones where id = v_tok.cotizacion_id;
  if c.vence_at is not null and c.vence_at < now() then
    raise exception 'La propuesta venció. Escríbenos y te enviamos una actualizada.' using errcode = '22023';
  end if;

  if p_item_tipo is null or p_item_tipo not in ('plato', 'personal', 'transporte', 'menaje', 'lugar', 'general') then
    raise exception 'El pedido no es válido.' using errcode = '22023';
  end if;
  if p_tipo is null or p_tipo not in ('cambiar', 'quitar', 'agregar', 'cantidad') then
    raise exception 'El pedido no es válido.' using errcode = '22023';
  end if;
  if p_item_tipo = 'general' and p_tipo <> 'agregar' then
    raise exception 'El pedido no es válido.' using errcode = '22023';
  end if;
  if v_nota is not null and length(v_nota) > 1000 then
    raise exception 'La nota es muy larga: máximo 1.000 caracteres.' using errcode = '22023';
  end if;
  if p_tipo in ('cambiar', 'agregar') and (v_nota is null or length(v_nota) < 3) then
    raise exception 'Cuéntanos en la nota qué te gustaría.' using errcode = '22023';
  end if;
  if p_tipo = 'cantidad' and (p_cantidad is null or p_cantidad <= 0 or p_cantidad > 100000) and v_nota is null then
    raise exception 'Escribe la cantidad que necesitas.' using errcode = '22023';
  end if;

  if p_version_id is not null then
    select nombre_opcion into v_opcion
    from public.cotizacion_versiones where id = p_version_id and cotizacion_id = c.id;
    if not found then
      raise exception 'La opción no pertenece a esta propuesta.' using errcode = '22023';
    end if;
  end if;

  -- Límite por enlace: 40 en total y 8 cada 10 minutos.
  select count(*), count(*) filter (where created_at > now() - interval '10 minutes')
    into v_total, v_recientes
  from public.cotizacion_pedidos_cliente where token_id = v_tok.id;
  if v_total >= 40 then
    raise exception 'Ya recibimos muchos pedidos desde este enlace. Escríbenos y lo revisamos juntos.' using errcode = '22023';
  end if;
  if v_recientes >= 8 then
    raise exception 'Mandaste varios pedidos seguidos. Espera unos minutos y vuelve a intentarlo.' using errcode = '22023';
  end if;

  -- El nombre del ítem sale de la base cuando el ítem está en la opción; si no, se
  -- guarda el que mandó el navegador, recortado.
  if p_item_tipo <> 'general' and v_ref is not null then
    if p_version_id is null then
      raise exception 'Falta la opción del pedido.' using errcode = '22023';
    end if;
    if p_item_tipo = 'plato' then
      select coalesce(pc.nombre, 'Plato') into v_nombre
      from public.cotizacion_platos p left join public.platos_catalogo pc on pc.id = p.plato_id
      where p.cotizacion_version_id = p_version_id and p.plato_id::text = v_ref limit 1;
    elsif p_item_tipo = 'personal' then
      select coalesce(pcc.rol, 'Personal') into v_nombre
      from public.cotizacion_personal_items pe left join public.personal_costos_catalogo pcc on pcc.id = pe.personal_costo_id
      where pe.cotizacion_version_id = p_version_id and pe.personal_costo_id::text = v_ref limit 1;
    elsif p_item_tipo = 'transporte' then
      select coalesce(t.descripcion, tt.lugar, 'Transporte') into v_nombre
      from public.cotizacion_transporte_items t left join public.transporte_tarifas tt on tt.id = t.transporte_id
      where t.cotizacion_version_id = p_version_id and t.transporte_id::text = v_ref limit 1;
    elsif p_item_tipo = 'menaje' then
      select coalesce(mc.nombre, 'Menaje') into v_nombre
      from public.cotizacion_menaje_items m left join public.menaje_catalogo mc on mc.id = m.menaje_id
      where m.cotizacion_version_id = p_version_id and m.menaje_id::text = v_ref limit 1;
    elsif p_item_tipo = 'lugar' then
      select l.nombre into v_nombre
      from public.cotizacion_lugares l where l.cotizacion_id = c.id and l.id::text = v_ref;
    end if;
    if v_nombre is null then
      raise exception 'Ese ítem ya no está en la propuesta. Recarga la página.' using errcode = '22023';
    end if;
  elsif p_item_tipo <> 'general' then
    v_nombre := nullif(left(trim(coalesce(p_item_nombre, '')), 160), '');
  end if;

  insert into public.cotizacion_pedidos_cliente
    (cotizacion_id, version_id, token_id, item_tipo, item_ref, item_nombre, tipo, cantidad, nota)
  values
    (c.id, p_version_id, v_tok.id, p_item_tipo, v_ref, v_nombre, p_tipo,
     case when p_tipo = 'cantidad' then p_cantidad end, v_nota)
  returning id into v_id;

  v_tipo_txt := case p_tipo
    when 'cambiar' then 'Cambiar' when 'quitar' then 'Quitar'
    when 'cantidad' then 'Cambiar la cantidad de' else 'Agregar' end;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct u.user_id, 'El cliente pidió un cambio en la propuesta',
         left(format('%s · %s%s%s',
           c.nombre_cotizacion,
           v_tipo_txt,
           case when v_nombre is not null then ' ' || v_nombre else ' algo' end,
           case when v_opcion is not null then ' (' || v_opcion || ')' else '' end), 300),
         '/cotizaciones/' || c.id
  from (
    select c.comercial_id as user_id where c.comercial_id is not null
    union select user_id from public.user_roles where role = 'admin' and c.comercial_id is null
  ) u;

  return jsonb_build_object('estado', 'ok', 'id', v_id);
end;
$$;
revoke execute on function public.fn_pedido_cliente_crear(text, uuid, text, text, text, text, text, numeric) from public;
grant execute on function public.fn_pedido_cliente_crear(text, uuid, text, text, text, text, text, numeric) to anon, authenticated;

-- ── 3. El cliente ve sus pedidos (anónimo, por token) ──────────────────────
create or replace function public.fn_pedidos_cliente_publicos(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tok record;
begin
  select cotizacion_id, is_active, expires_at into v_tok
  from public.cotizacion_share_tokens where token = p_token;
  if not found or not v_tok.is_active or v_tok.expires_at < now() then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'version_id', p.version_id, 'item_tipo', p.item_tipo, 'item_ref', p.item_ref,
      'item_nombre', p.item_nombre, 'tipo', p.tipo, 'cantidad', p.cantidad, 'nota', p.nota,
      'estado', p.estado, 'created_at', p.created_at
    ) order by p.created_at desc)
    from public.cotizacion_pedidos_cliente p
    where p.cotizacion_id = v_tok.cotizacion_id
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.fn_pedidos_cliente_publicos(text) from public;
grant execute on function public.fn_pedidos_cliente_publicos(text) to anon, authenticated;

-- ── 4. Vista interna: listar (admin/comercial) ─────────────────────────────
create or replace function public.fn_pedidos_cliente_listar(p_cotizacion_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'No tienes permiso para ver los pedidos del cliente.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'cotizacion_id', p.cotizacion_id, 'version_id', p.version_id,
      'item_tipo', p.item_tipo, 'item_ref', p.item_ref, 'item_nombre', p.item_nombre,
      'tipo', p.tipo, 'cantidad', p.cantidad, 'nota', p.nota, 'estado', p.estado,
      'created_at', p.created_at, 'resuelto_at', p.resuelto_at
    ) order by (p.estado = 'pendiente') desc, p.created_at desc)
    from public.cotizacion_pedidos_cliente p
    where p.cotizacion_id = p_cotizacion_id
  ), '[]'::jsonb);
end;
$$;
revoke execute on function public.fn_pedidos_cliente_listar(uuid) from public, anon;
grant execute on function public.fn_pedidos_cliente_listar(uuid) to authenticated;

-- ── 5. Vista interna: marcar aplicado / descartado (admin/comercial) ───────
create or replace function public.fn_pedido_cliente_resolver(p_pedido_id uuid, p_estado text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'No tienes permiso para resolver pedidos del cliente.' using errcode = '42501';
  end if;
  if p_estado is null or p_estado not in ('pendiente', 'aplicado', 'descartado') then
    raise exception 'Estado no válido.' using errcode = '22023';
  end if;
  update public.cotizacion_pedidos_cliente
  set estado = p_estado,
      resuelto_at = case when p_estado = 'pendiente' then null else now() end,
      resuelto_por = case when p_estado = 'pendiente' then null else auth.uid() end
  where id = p_pedido_id;
  if not found then
    raise exception 'El pedido no existe.' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function public.fn_pedido_cliente_resolver(uuid, text) from public, anon;
grant execute on function public.fn_pedido_cliente_resolver(uuid, text) to authenticated;
