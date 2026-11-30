-- Remisión de salida (F1.3.6): lo que efectivamente sale, firmado por quien
-- entrega y por quien recibe (conductor), foto opcional y PDF. Emitirla
-- registra la salida con despachar_menaje_desde_reserva (mismo movimiento de
-- inventario que antes) y reemplaza el despacho directo cuando hay solicitud.

create sequence if not exists public.remision_numero_seq;

create table if not exists public.bodega_remisiones (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique default ('REM-' || lpad(nextval('public.remision_numero_seq')::text, 4, '0')),
  solicitud_id uuid not null unique references public.bodega_solicitudes(id) on delete cascade,
  evento_id uuid not null references public.eventos(id) on delete cascade,
  movimiento_id uuid,  -- sin FK a propósito: no abrir otro camino eventos ↔ movimientos para PostgREST
  entrega_user uuid references auth.users(id) on delete set null default auth.uid(),
  entrega_nombre text not null,
  recibe_nombre text not null,
  recibe_documento text not null,
  placa text,
  firma_entrega text not null check (firma_entrega like 'data:image/png;base64,%' and length(firma_entrega) < 300000),
  firma_recibe text not null check (firma_recibe like 'data:image/png;base64,%' and length(firma_recibe) < 300000),
  foto_path text,
  observaciones text,
  created_at timestamptz not null default now()
);

create table if not exists public.bodega_remision_items (
  id uuid primary key default gen_random_uuid(),
  remision_id uuid not null references public.bodega_remisiones(id) on delete cascade,
  menaje_id uuid not null references public.menaje_catalogo(id),
  cantidad_pedida int not null,
  cantidad int not null check (cantidad >= 0),
  nota text
);

alter table public.bodega_remisiones enable row level security;
alter table public.bodega_remision_items enable row level security;
drop policy if exists leer on public.bodega_remisiones;
create policy leer on public.bodega_remisiones for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[]));
drop policy if exists leer on public.bodega_remision_items;
create policy leer on public.bodega_remision_items for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[]));

-- Foto del cargue (opcional), privada.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('remisiones', 'remisiones', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "remisiones subir" on storage.objects;
create policy "remisiones subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'remisiones' and public.has_any_role('{admin,bodega}'::public.user_role[]));
drop policy if exists "remisiones leer" on storage.objects;
create policy "remisiones leer" on storage.objects for select to authenticated
  using (bucket_id = 'remisiones' and public.has_any_role('{admin,bodega,comercial,logistica,conductor}'::public.user_role[]));

-- Emitir la remisión.
-- p_items: [{ menaje_id, cantidad, nota? }]
create or replace function public.fn_emitir_remision(
  p_solicitud_id uuid, p_items jsonb, p_entrega_nombre text, p_recibe_nombre text, p_recibe_documento text,
  p_placa text, p_firma_entrega text, p_firma_recibe text, p_foto_path text default null, p_observaciones text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s record;
  v_reserva uuid;
  v_mov uuid;
  v_rem uuid;
  v_num text;
  v_items jsonb;
  v_falta text;
begin
  if not public.has_any_role('{admin,bodega}'::public.user_role[]) then
    raise exception 'Solo bodega emite remisiones.' using errcode = '42501';
  end if;
  select bs.*, e.nombre_evento into s
  from public.bodega_solicitudes bs join public.eventos e on e.id = bs.evento_id
  where bs.id = p_solicitud_id for update of bs;
  if not found then raise exception 'La solicitud no existe.' using errcode = '22023'; end if;
  if s.estado <> 'lista' then
    raise exception 'La solicitud tiene que estar lista para emitir la remisión (está "%").', s.estado using errcode = '22023';
  end if;
  if coalesce(trim(p_recibe_nombre), '') = '' or coalesce(trim(p_recibe_documento), '') = '' or coalesce(trim(p_entrega_nombre), '') = '' then
    raise exception 'Faltan los nombres de quien entrega y quien recibe, y el documento de quien recibe.' using errcode = '22023';
  end if;
  if coalesce(p_firma_entrega, '') = '' or coalesce(p_firma_recibe, '') = '' then
    raise exception 'La remisión necesita las dos firmas.' using errcode = '22023';
  end if;

  select r.id into v_reserva from public.menaje_reservas r
  where r.evento_id = s.evento_id and r.estado in ('borrador', 'confirmado')
  order by r.created_at limit 1;
  if v_reserva is null then raise exception 'El evento no tiene reserva de menaje activa.' using errcode = '22023'; end if;

  -- Cada ítem de la reserva debe venir; lo que no viene sale en 0.
  select jsonb_agg(jsonb_build_object(
           'menaje_id', d.menaje_id,
           'cantidad_reservada', d.cantidad_pedida,
           'cantidad_despachada', greatest(coalesce((x.it->>'cantidad')::int, 0), 0),
           'nota', coalesce(nullif(x.it->>'nota', ''), d.nota)))
    into v_items
  from public.fn_alistamiento_detalle(p_solicitud_id) d
  left join lateral (
    select it from jsonb_array_elements(p_items) it where (it->>'menaje_id')::uuid = d.menaje_id limit 1
  ) x on true;
  if v_items is null then raise exception 'La solicitud no tiene ítems.' using errcode = '22023'; end if;

  -- Despacho menor a lo pedido exige nota (misma regla que el despacho anterior).
  select string_agg(m.nombre, ', ') into v_falta
  from jsonb_array_elements(v_items) it join public.menaje_catalogo m on m.id = (it->>'menaje_id')::uuid
  where (it->>'cantidad_despachada')::int < (it->>'cantidad_reservada')::int and coalesce(it->>'nota', '') = '';
  if v_falta is not null then
    raise exception 'Agrega una nota a lo que sale incompleto: %.', v_falta using errcode = '22023';
  end if;

  perform set_config('selecta.remision', 'on', true);
  v_mov := public.despachar_menaje_desde_reserva(v_reserva, s.evento_id, v_items);
  perform set_config('selecta.remision', '', true);

  insert into public.bodega_remisiones (solicitud_id, evento_id, movimiento_id, entrega_nombre, recibe_nombre, recibe_documento,
                                        placa, firma_entrega, firma_recibe, foto_path, observaciones)
  values (p_solicitud_id, s.evento_id, v_mov, trim(p_entrega_nombre), trim(p_recibe_nombre), trim(p_recibe_documento),
          nullif(upper(trim(p_placa)), ''), p_firma_entrega, p_firma_recibe, nullif(p_foto_path, ''), nullif(trim(p_observaciones), ''))
  returning id, numero into v_rem, v_num;

  insert into public.bodega_remision_items (remision_id, menaje_id, cantidad_pedida, cantidad, nota)
  select v_rem, (it->>'menaje_id')::uuid, (it->>'cantidad_reservada')::int, (it->>'cantidad_despachada')::int, nullif(it->>'nota', '')
  from jsonb_array_elements(v_items) it;

  return jsonb_build_object('id', v_rem, 'numero', v_num);
end;
$$;
revoke execute on function public.fn_emitir_remision(uuid, jsonb, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.fn_emitir_remision(uuid, jsonb, text, text, text, text, text, text, text, text) to authenticated;

-- El despacho directo queda solo para eventos sin solicitud (los anteriores).
do $mig$
declare
  v_def text;
  v_ancla text := E'  PERFORM public.fn_validar_despacho(p_evento_id);';
begin
  select pg_get_functiondef('public.despachar_menaje_desde_reserva(uuid,uuid,jsonb)'::regprocedure) into v_def;
  if position('selecta.remision' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en despachar_menaje_desde_reserva';
  end if;
  execute replace(v_def, v_ancla, v_ancla || E'\n\n'
    || E'  -- F1.3.6 · con solicitud a bodega, la salida se hace con remisión firmada\n'
    || E'  IF coalesce(current_setting(''selecta.remision'', true), '''') <> ''on''\n'
    || E'     AND EXISTS (SELECT 1 FROM public.bodega_solicitudes WHERE evento_id = p_evento_id AND estado <> ''cancelada'') THEN\n'
    || E'    RAISE EXCEPTION ''Este evento tiene solicitud a bodega: despáchalo desde Bodega → Solicitudes con la remisión firmada.'' USING ERRCODE = ''22023'';\n'
    || E'  END IF;');
end
$mig$;
