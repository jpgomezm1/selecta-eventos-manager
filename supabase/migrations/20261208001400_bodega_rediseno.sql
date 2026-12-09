-- Recorrido R8 · bodega de menaje.
-- #69/#71 Remisión sin firmas (ni de quien entrega ni del conductor); el nombre y documento de quien recibe son opcionales.
-- #66 Lo que se encuentra roto al alistar sale del inventario (menaje_bajas) y no vuelve a contarse en reservas.
-- #65 Lo que faltó al reservar se ve en bodega con sustitutos sugeridos; un sustituto queda en menaje_sustituciones
--     y la reserva automática lo cuenta como cubierto.
alter table public.bodega_remisiones alter column firma_entrega drop not null, alter column firma_recibe drop not null,
  alter column recibe_nombre drop not null, alter column recibe_documento drop not null;

create table if not exists public.menaje_bajas (
  id uuid primary key default gen_random_uuid(),
  menaje_id uuid not null references public.menaje_catalogo(id),
  cantidad integer not null check (cantidad > 0),
  causa text not null check (causa in ('roto', 'perdido', 'otro')),
  solicitud_id uuid references public.bodega_solicitudes(id) on delete set null,
  nota text,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.menaje_bajas enable row level security;
drop policy if exists bajas_lee on public.menaje_bajas;
create policy bajas_lee on public.menaje_bajas for select to authenticated
  using (public.has_any_role_ver('{admin,bodega,comercial,logistica,finanzas}'::public.user_role[]));
alter table public.bodega_alistamiento add column if not exists bajas integer not null default 0;

create table if not exists public.menaje_sustituciones (
  id uuid primary key default gen_random_uuid(),
  reserva_id uuid not null references public.menaje_reservas(id) on delete cascade,
  original_menaje_id uuid not null references public.menaje_catalogo(id),
  sustituto_menaje_id uuid not null references public.menaje_catalogo(id),
  cantidad integer not null check (cantidad > 0),
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.menaje_sustituciones enable row level security;
drop policy if exists sust_lee on public.menaje_sustituciones;
create policy sust_lee on public.menaje_sustituciones for select to authenticated
  using (public.has_any_role_ver('{admin,bodega,comercial,logistica}'::public.user_role[]));

-- #66 · alistar con piezas rotas: guarda lo alistado y da de baja las rotas en el mismo paso.
create or replace function public.fn_alistar_con_bajas(p_solicitud_id uuid, p_menaje_id uuid, p_cantidad integer, p_bajas integer,
                                                        p_causa text default 'roto', p_nota text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_prev int;
begin
  perform public.fn_guardar_alistamiento(p_solicitud_id, p_menaje_id, p_cantidad, p_nota);
  select bajas into v_prev from public.bodega_alistamiento where solicitud_id = p_solicitud_id and menaje_id = p_menaje_id;
  if coalesce(p_bajas, 0) > coalesce(v_prev, 0) then
    insert into public.menaje_bajas (menaje_id, cantidad, causa, solicitud_id, nota)
    values (p_menaje_id, p_bajas - coalesce(v_prev, 0), case when p_causa in ('roto', 'perdido') then p_causa else 'otro' end,
            p_solicitud_id, nullif(trim(p_nota), ''));
    update public.menaje_catalogo set stock_total = greatest(stock_total - (p_bajas - coalesce(v_prev, 0)), 0) where id = p_menaje_id;
    update public.bodega_alistamiento set bajas = p_bajas where solicitud_id = p_solicitud_id and menaje_id = p_menaje_id;
  end if;
end $$;
revoke execute on function public.fn_alistar_con_bajas(uuid, uuid, integer, integer, text, text) from public, anon;
grant execute on function public.fn_alistar_con_bajas(uuid, uuid, integer, integer, text, text) to authenticated;

-- #65 · faltantes de la reserva con sustitutos libres esa fecha (misma categoría, nombre parecido).
create or replace function public.fn_faltantes_solicitud(p_solicitud_id uuid)
returns jsonb language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'menaje_id', f->>'menaje_id', 'nombre', f->>'nombre',
    'faltan', (f->>'requerido')::int - (f->>'reservado')::int,
    'sustitutos', (select coalesce(jsonb_agg(c order by c->>'parecido' desc), '[]'::jsonb) from (
        select jsonb_build_object('menaje_id', m.id, 'nombre', m.nombre, 'parecido', round(similarity(m.nombre, f->>'nombre')::numeric, 2),
                 'libre', greatest(m.stock_total - m.fuera_bodega
                          - public._fn_menaje_reservado(m.id, r.fecha_inicio, r.fecha_fin, public.fn_dias_lavado(m.id)), 0)) c
        from public.menaje_catalogo m, public.menaje_catalogo o
        where o.id = (f->>'menaje_id')::uuid and m.id <> o.id and m.activo
          and (m.categoria = o.categoria or similarity(m.nombre, o.nombre) > 0.3)
        order by similarity(m.nombre, o.nombre) desc limit 8) x
      where (c->>'libre')::int > 0)
  )), '[]'::jsonb)
  from public.bodega_solicitudes s join public.eventos e on e.id = s.evento_id
  join public.menaje_reservas r on r.evento_id = s.evento_id and r.estado in ('borrador', 'confirmado')
  cross join lateral jsonb_array_elements(coalesce(r.faltantes, '[]'::jsonb)) f
  where s.id = p_solicitud_id and public.has_any_role_ver('{admin,bodega,comercial,logistica}'::public.user_role[]);
$$;
revoke execute on function public.fn_faltantes_solicitud(uuid) from public, anon;
grant execute on function public.fn_faltantes_solicitud(uuid) to authenticated;

create or replace function public.fn_agregar_sustituto_menaje(p_evento_id uuid, p_original uuid, p_sustituto uuid, p_cantidad integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res uuid; v_item uuid;
begin
  if not public.has_any_role('{admin,bodega,comercial}'::public.user_role[]) then
    raise exception 'Solo bodega o comercial cambian la reserva.' using errcode = '42501';
  end if;
  if coalesce(p_cantidad, 0) <= 0 then raise exception 'Escribe cuántas piezas.'; end if;
  select id into v_res from public.menaje_reservas where evento_id = p_evento_id and estado in ('borrador', 'confirmado') order by created_at desc limit 1;
  if v_res is null then raise exception 'El evento no tiene reserva de menaje activa.'; end if;
  select id into v_item from public.menaje_reserva_items where reserva_id = v_res and menaje_id = p_sustituto limit 1;
  if v_item is null then
    insert into public.menaje_reserva_items (reserva_id, menaje_id, cantidad) values (v_res, p_sustituto, p_cantidad);
  else
    update public.menaje_reserva_items set cantidad = cantidad + p_cantidad where id = v_item;
  end if;
  insert into public.menaje_sustituciones (reserva_id, original_menaje_id, sustituto_menaje_id, cantidad)
  values (v_res, p_original, p_sustituto, p_cantidad);
  return public._fn_reservar_menaje_evento(p_evento_id, false);
end $$;
revoke execute on function public.fn_agregar_sustituto_menaje(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.fn_agregar_sustituto_menaje(uuid, uuid, uuid, integer) to authenticated;

-- #70/#71 · devolución en bloque: varios conteos de bodega en una transacción (el reparto lo arma la app).
create or replace function public.fn_conteo_bodega_bloque(p_conteos jsonb, p_contado_nombre text, p_observaciones text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare c jsonb; r jsonb; v_out jsonb := '[]'::jsonb;
begin
  if not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'El conteo en bodega lo hace bodega.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_conteos) <> 'array' or jsonb_array_length(p_conteos) = 0 then raise exception 'Elige al menos un evento.'; end if;
  for c in select * from jsonb_array_elements(p_conteos) loop
    r := public.fn_registrar_conteo(gen_random_uuid(), (c->>'remision_id')::uuid, 'bodega', c->'items', p_contado_nombre,
                                    null, null, false, now(), coalesce(nullif(trim(p_observaciones), ''), 'Devolución en bloque'));
    v_out := v_out || jsonb_build_object('remision_id', c->>'remision_id', 'faltantes', r->>'faltantes');
  end loop;
  return v_out;
end $$;
revoke execute on function public.fn_conteo_bodega_bloque(jsonb, text, text) from public, anon;
grant execute on function public.fn_conteo_bodega_bloque(jsonb, text, text) to authenticated;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_emitir_remision'::regproc);
  n := replace(d, $a$  if coalesce(trim(p_recibe_nombre), '') = '' or coalesce(trim(p_recibe_documento), '') = '' or coalesce(trim(p_entrega_nombre), '') = '' then
    raise exception 'Faltan los nombres de quien entrega y quien recibe, y el documento de quien recibe.' using errcode = '22023';
  end if;
  if coalesce(p_firma_entrega, '') = '' or coalesce(p_firma_recibe, '') = '' then
    raise exception 'La remisión necesita las dos firmas.' using errcode = '22023';
  end if;$a$, $b$  if coalesce(trim(p_entrega_nombre), '') = '' then
    raise exception 'Falta el nombre de quien despacha.' using errcode = '22023';
  end if;$b$);
  n := replace(n, $a$trim(p_entrega_nombre), trim(p_recibe_nombre), trim(p_recibe_documento),
          nullif(upper(trim(p_placa)), ''), p_firma_entrega, p_firma_recibe,$a$,
                  $b$trim(p_entrega_nombre), nullif(trim(p_recibe_nombre), ''), nullif(trim(p_recibe_documento), ''),
          nullif(upper(trim(p_placa)), ''), nullif(p_firma_entrega, ''), nullif(p_firma_recibe, ''),$b$);
  if n = d or position('dos firmas' in n) > 0 or position('nullif(p_firma_entrega' in n) = 0 then raise exception 'fn_emitir_remision: el reemplazo no aplicó'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_despachar_envio_urgente'::regproc);
  n := replace(d, $a$if coalesce(p_firma_entrega, '') = '' or coalesce(p_firma_recibe, '') = '' then
    raise exception 'La remisión necesita las dos firmas.' using errcode = '22023';
  end if;$a$, '');
  if n = d then raise exception 'fn_despachar_envio_urgente: el reemplazo no aplicó'; end if;
  execute n;

  d := pg_get_functiondef('public._fn_reservar_menaje_evento'::regproc);
  n := replace(d, $a$    select coalesce(sum(cantidad), 0)::int into v_tengo from public.menaje_reserva_items where reserva_id = v_res and menaje_id = q.menaje_id;
    if v_tengo < q.requerido then$a$, $b$    select coalesce(sum(cantidad), 0)::int into v_tengo from public.menaje_reserva_items where reserva_id = v_res and menaje_id = q.menaje_id;
    -- R8 #65 · lo que llegó como sustituto de otro no cuenta para este; lo sustituido cuenta como cubierto
    v_tengo := v_tengo - coalesce((select sum(cantidad) from public.menaje_sustituciones where reserva_id = v_res and sustituto_menaje_id = q.menaje_id), 0)::int;
    q.requerido := q.requerido - coalesce((select sum(cantidad) from public.menaje_sustituciones where reserva_id = v_res and original_menaje_id = q.menaje_id), 0)::int;
    if v_tengo < q.requerido then$b$);
  n := replace(n, $a$        if v_tengo > 0 then
          update public.menaje_reserva_items$a$, $b$        if exists (select 1 from public.menaje_reserva_items where reserva_id = v_res and menaje_id = q.menaje_id) then
          update public.menaje_reserva_items$b$);
  if n = d or position('menaje_sustituciones' in n) = 0 or position('if exists (select 1 from public.menaje_reserva_items' in n) = 0 then
    raise exception '_fn_reservar_menaje_evento: el reemplazo no aplicó';
  end if;
  execute n;
end $$;

-- Remisiones despachadas que aún no se cuentan en bodega (para la devolución en bloque).
create or replace function public.fn_remisiones_por_devolver()
returns table(remision_id uuid, numero text, evento_id uuid, nombre_evento text, fecha_evento date, unidades integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select r.id, r.numero, e.id, e.nombre_evento, e.fecha_evento, coalesce(sum(ri.cantidad), 0)::int
  from public.bodega_remisiones r join public.eventos e on e.id = r.evento_id
  left join public.bodega_remision_items ri on ri.remision_id = r.id
  where r.envio_urgente_id is null and r.solicitud_id is not null
    and not exists (select 1 from public.bodega_conteos c where c.remision_id = r.id and c.tipo = 'bodega')
    and e.fecha_evento <= (now() at time zone 'America/Bogota')::date + 1
    and coalesce(e.estado, '') <> 'cancelado'
    and public.has_any_role_ver('{admin,bodega}'::public.user_role[])
  group by r.id, e.id
  order by e.fecha_evento, e.nombre_evento;
$$;
revoke execute on function public.fn_remisiones_por_devolver() from public, anon;
grant execute on function public.fn_remisiones_por_devolver() to authenticated;
