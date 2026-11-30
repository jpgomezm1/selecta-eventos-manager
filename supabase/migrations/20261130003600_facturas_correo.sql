-- Facturas electrónicas por correo (F1.5.2) y evento sugerido (F1.5.3).
-- La edge function sincronizar-facturas-correo lee el buzón de AgentMail,
-- parsea el XML DIAN y llama a fn_ingresar_factura_correo (service role).

create or replace function public.fn_nit(p text)
returns text
language sql
immutable
as $$ select nullif(regexp_replace(split_part(coalesce(p, ''), '-', 1), '\D', '', 'g'), '') $$;

create table if not exists public.facturas_correo (
  id uuid primary key default gen_random_uuid(),
  message_id text not null unique,
  remitente text,
  asunto text,
  recibido_at timestamptz not null default now(),
  archivo_nombre text,
  xml_path text,
  datos jsonb not null default '{}'::jsonb,
  estado text not null default 'por_revisar' check (estado in ('creada', 'por_revisar', 'duplicada', 'descartada')),
  motivo text,
  factura_id uuid references public.facturas_venta(id) on delete set null,
  evento_sugerido_id uuid,
  evento_confirmado boolean not null default false,
  resuelto_por uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.facturas_correo enable row level security;
drop policy if exists leer on public.facturas_correo;
create policy leer on public.facturas_correo for select to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[]));

-- Evento del mismo cliente, sin factura, con prefactura cercana al monto (±15 %).
create or replace function public.fn_sugerir_evento_factura(p_cliente_id uuid, p_total numeric, p_fecha date)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_mejor uuid;
  v_dif numeric;
  v_mejor_dif numeric;
  v_total_ev numeric;
begin
  for r in
    select e.id from public.eventos e
    join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
    join public.cotizaciones c on c.id = v.cotizacion_id
    where c.cliente_id = p_cliente_id
      and e.estado not in ('cancelado', 'tentativo')
      and e.fecha_evento between coalesce(p_fecha, current_date) - 120 and coalesce(p_fecha, current_date) + 30
      and not exists (select 1 from public.facturas_venta f where f.evento_id = e.id and not f.anulada)
  loop
    v_total_ev := (public.fn_reporte_facturacion_evento(r.id)->'prefactura'->>'total')::numeric;
    if v_total_ev is null or v_total_ev <= 0 then continue; end if;
    v_dif := abs(v_total_ev - p_total) / v_total_ev;
    if v_dif <= 0.15 and (v_mejor_dif is null or v_dif < v_mejor_dif) then
      v_mejor := r.id;
      v_mejor_dif := v_dif;
    end if;
  end loop;
  return v_mejor;
end;
$$;
revoke execute on function public.fn_sugerir_evento_factura(uuid, numeric, date) from public, anon, authenticated;

-- Crea la factura desde los datos de una fila (emisora y cliente ya resueltos).
create or replace function public.fn_crear_factura_desde_correo(p_id uuid, p_emisora uuid, p_cliente uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  fc record;
  d jsonb;
  v_fact uuid;
  v_dias int;
begin
  select * into fc from public.facturas_correo where id = p_id for update;
  d := fc.datos;
  if exists (select 1 from public.facturas_venta where empresa_emisora_id = p_emisora and numero = d->>'numero') then
    update public.facturas_correo set estado = 'duplicada', motivo = 'Esa factura ya estaba en la cartera',
      factura_id = (select id from public.facturas_venta where empresa_emisora_id = p_emisora and numero = d->>'numero')
    where id = p_id;
    return 'duplicada';
  end if;
  v_dias := greatest(coalesce(((d->>'vencimiento')::date - (d->>'fecha')::date), 0), 0);
  insert into public.facturas_venta (empresa_emisora_id, cliente_id, numero, fecha_emision, dias_credito, valor_total, notas)
  values (p_emisora, p_cliente, d->>'numero', (d->>'fecha')::date, v_dias, (d->>'total')::numeric,
          concat_ws(' · ', 'Recibida por correo', 'CUFE ' || left(d->>'cufe', 24)))
  returning id into v_fact;
  update public.facturas_correo set estado = 'creada', motivo = null, factura_id = v_fact,
    evento_sugerido_id = public.fn_sugerir_evento_factura(p_cliente, (d->>'total')::numeric, (d->>'fecha')::date)
  where id = p_id;
  return 'creada';
end;
$$;
revoke execute on function public.fn_crear_factura_desde_correo(uuid, uuid, uuid) from public, anon, authenticated;

-- Llamada por la edge function (service role): idempotente por message_id.
create or replace function public.fn_ingresar_factura_correo(
  p_message_id text, p_datos jsonb, p_remitente text, p_asunto text, p_recibido_at timestamptz,
  p_archivo text, p_xml_path text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_emisora uuid;
  v_cliente uuid;
  v_motivo text;
begin
  if exists (select 1 from public.facturas_correo where message_id = p_message_id) then return 'repetido'; end if;
  insert into public.facturas_correo (message_id, remitente, asunto, recibido_at, archivo_nombre, xml_path, datos)
  values (p_message_id, p_remitente, p_asunto, coalesce(p_recibido_at, now()), p_archivo, p_xml_path, coalesce(p_datos, '{}'::jsonb))
  returning id into v_id;

  if coalesce(p_datos->>'tipo', '') <> 'factura' then
    v_motivo := case p_datos->>'tipo' when 'nota_credito' then 'Es una nota crédito: aplícala a mano' else 'No se pudo leer como factura electrónica' end;
  elsif coalesce(p_datos->>'numero', '') = '' or (p_datos->>'total') is null or (p_datos->>'fecha') is null then
    v_motivo := 'Faltan número, fecha o total en el XML';
  else
    select id into v_emisora from public.empresas_emisoras where public.fn_nit(nit) = public.fn_nit(p_datos->>'emisor_nit') limit 1;
    select id into v_cliente from public.clientes where public.fn_nit(nit) = public.fn_nit(p_datos->>'cliente_nit')
                                                     or public.fn_nit(cedula) = public.fn_nit(p_datos->>'cliente_nit') limit 1;
    if v_emisora is null and v_cliente is null then v_motivo := 'No se reconocen ni la empresa que factura ni el cliente por NIT';
    elsif v_emisora is null then v_motivo := 'No se reconoce la empresa que factura por NIT';
    elsif v_cliente is null then v_motivo := 'El cliente (NIT ' || coalesce(p_datos->>'cliente_nit', '?') || ') no está en la app';
    end if;
  end if;

  if v_motivo is not null then
    update public.facturas_correo set estado = 'por_revisar', motivo = v_motivo where id = v_id;
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Factura por correo para revisar',
           format('%s · %s', coalesce(p_datos->>'numero', p_asunto, 'sin número'), v_motivo), '/cartera'
    from public.user_roles ur where ur.role in ('finanzas', 'admin');
    return 'por_revisar';
  end if;
  return public.fn_crear_factura_desde_correo(v_id, v_emisora, v_cliente);
end;
$$;
revoke execute on function public.fn_ingresar_factura_correo(text, jsonb, text, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.fn_ingresar_factura_correo(text, jsonb, text, text, timestamptz, text, text) to service_role;

-- Finanzas resuelve una factura por revisar: elige emisora y cliente (o crea
-- el cliente con los datos del XML). El NIT de la emisora queda aprendido.
create or replace function public.fn_resolver_factura_correo(p_id uuid, p_emisora uuid, p_cliente uuid, p_crear_cliente boolean default false)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  fc record;
  v_cliente uuid := p_cliente;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas resuelve facturas por correo.' using errcode = '42501';
  end if;
  select * into fc from public.facturas_correo where id = p_id for update;
  if not found or fc.estado <> 'por_revisar' then raise exception 'Esa factura ya no está por revisar.' using errcode = '22023'; end if;
  if coalesce(fc.datos->>'tipo', '') <> 'factura' or fc.datos->>'numero' is null or fc.datos->>'total' is null then
    raise exception 'Este correo no trae una factura legible: descártalo.' using errcode = '22023';
  end if;
  if p_emisora is null then raise exception 'Elige la empresa que factura.' using errcode = '22023'; end if;
  if p_crear_cliente then
    insert into public.clientes (nombre, nit, tipo)
    values (coalesce(nullif(fc.datos->>'cliente_nombre', ''), 'Cliente ' || (fc.datos->>'cliente_nit')), fc.datos->>'cliente_nit', 'empresa')
    returning id into v_cliente;
  end if;
  if v_cliente is null then raise exception 'Elige o crea el cliente.' using errcode = '22023'; end if;
  update public.empresas_emisoras set nit = fc.datos->>'emisor_nit'
  where id = p_emisora and coalesce(nit, '') = '' and fc.datos->>'emisor_nit' is not null;
  update public.facturas_correo set resuelto_por = auth.uid() where id = p_id;
  return public.fn_crear_factura_desde_correo(p_id, p_emisora, v_cliente);
end;
$$;
revoke execute on function public.fn_resolver_factura_correo(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.fn_resolver_factura_correo(uuid, uuid, uuid, boolean) to authenticated;

-- F1.5.3 · confirmar el evento de la factura (lo deja facturado si estaba cerrado).
create or replace function public.fn_confirmar_evento_factura(p_id uuid, p_evento_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  fc record;
  v_estado text;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas confirma el evento de una factura.' using errcode = '42501';
  end if;
  select * into fc from public.facturas_correo where id = p_id for update;
  if fc.factura_id is null then raise exception 'La factura todavía no está creada.' using errcode = '22023'; end if;
  update public.facturas_venta set evento_id = p_evento_id, updated_at = now() where id = fc.factura_id;
  update public.facturas_correo set evento_confirmado = true, evento_sugerido_id = p_evento_id, resuelto_por = auth.uid() where id = p_id;
  select estado into v_estado from public.eventos where id = p_evento_id;
  if v_estado = 'cerrado_operativo' then
    perform set_config('selecta.cambio_estado', 'on', true);
    update public.eventos set estado = 'facturado', updated_at = now() where id = p_evento_id;
    perform set_config('selecta.cambio_estado', '', true);
    insert into public.evento_estado_log (evento_id, de, a, motivo, cambiado_por)
    values (p_evento_id, 'cerrado_operativo', 'facturado', 'Factura ' || (fc.datos->>'numero') || ' recibida por correo', auth.uid());
  end if;
end;
$$;
revoke execute on function public.fn_confirmar_evento_factura(uuid, uuid) from public, anon;
grant execute on function public.fn_confirmar_evento_factura(uuid, uuid) to authenticated;

create or replace function public.fn_descartar_factura_correo(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas descarta facturas por correo.' using errcode = '42501';
  end if;
  update public.facturas_correo set estado = 'descartada', motivo = coalesce(nullif(trim(p_motivo), ''), 'Descartada'), resuelto_por = auth.uid()
  where id = p_id and estado = 'por_revisar';
  if not found then raise exception 'Esa factura ya no está por revisar.' using errcode = '22023'; end if;
end;
$$;
revoke execute on function public.fn_descartar_factura_correo(uuid, text) from public, anon;
grant execute on function public.fn_descartar_factura_correo(uuid, text) to authenticated;

-- Cron: dispara la sincronización cada 10 minutos (como los soportes).
create or replace function public.fn_disparar_sync_facturas()
returns void
language plpgsql
security definer
set search_path = public, extensions, vault, pg_temp
as $$
declare v_key text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null or v_key = 'PENDIENTE' then
    raise notice 'sync facturas: falta cargar service_role_key en el Vault';
    return;
  end if;
  perform net.http_post(
    url := 'https://xvvbxyjcieckbbdcuoge.supabase.co/functions/v1/sincronizar-facturas-correo',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
end;
$$;
revoke execute on function public.fn_disparar_sync_facturas() from public, anon, authenticated;
do $$ begin perform cron.unschedule('sync-facturas-correo'); exception when others then null; end $$;
select cron.schedule('sync-facturas-correo', '5-59/10 * * * *', 'select public.fn_disparar_sync_facturas();');
