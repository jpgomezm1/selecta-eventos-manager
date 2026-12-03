-- Cómo se factura un evento lo define Finanzas, no el comercial (decisión del dueño, 2026-12-03).
-- La cotización deja de pedir "Empresa que factura": el evento nace con la empresa sugerida
-- (la del cliente o, si es empresa, Selecta; trigger existente) y Finanzas la confirma o la cambia.

alter table public.eventos
  add column if not exists facturacion_definida_en timestamptz,
  add column if not exists facturacion_definida_por uuid references auth.users(id) on delete set null;

-- Los eventos que ya pasaron o ya se facturaron no quedan con la tarea pendiente.
update public.eventos
   set facturacion_definida_en = coalesce(facturacion_definida_en, now())
 where facturacion_definida_en is null
   and (estado in ('facturado', 'pagado', 'cancelado') or fecha_evento < (now() - interval '5 hours')::date);

create or replace function public.fn_definir_facturacion(p_evento_id uuid, p_emisora_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if not public.has_any_role(array['admin', 'finanzas']::public.user_role[]) then
    raise exception 'Solo Finanzas define cómo se factura el evento.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.empresas_emisoras where id = p_emisora_id and activo) then
    raise exception 'Esa empresa no factura.' using errcode = '22023';
  end if;
  perform set_config('app.facturacion_por_rpc', 'on', true);
  update public.eventos
     set empresa_emisora_id = p_emisora_id,
         facturacion_definida_en = now(),
         facturacion_definida_por = auth.uid()
   where id = p_evento_id;
  if not found then
    raise exception 'Evento no encontrado.' using errcode = 'P0002';
  end if;
end;
$$;
revoke execute on function public.fn_definir_facturacion(uuid, uuid) from public, anon;
grant execute on function public.fn_definir_facturacion(uuid, uuid) to authenticated;

-- Fuera de la función nadie cambia la empresa ni la marca de definida (los demás roles editan eventos).
create or replace function public.trg_evento_facturacion_solo_finanzas()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if (new.empresa_emisora_id is distinct from old.empresa_emisora_id
      or new.facturacion_definida_en is distinct from old.facturacion_definida_en
      or new.facturacion_definida_por is distinct from old.facturacion_definida_por)
     and coalesce(current_setting('app.facturacion_por_rpc', true), '') <> 'on'
     and auth.uid() is not null
     and not public.has_any_role(array['admin']::public.user_role[]) then
    raise exception 'La facturación del evento la define Finanzas.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_evento_facturacion_solo_finanzas() from public, anon;
drop trigger if exists evento_facturacion_solo_finanzas on public.eventos;
create trigger evento_facturacion_solo_finanzas
  before update of empresa_emisora_id, facturacion_definida_en, facturacion_definida_por on public.eventos
  for each row execute function public.trg_evento_facturacion_solo_finanzas();

-- Aviso a Finanzas cuando nace un evento.
create or replace function public.trg_evento_aviso_facturacion()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if new.facturacion_definida_en is null then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Define cómo se factura el evento',
           format('%s (%s)', new.nombre_evento, to_char(new.fecha_evento, 'DD/MM')),
           '/eventos/' || new.id || '?tab=financiero'
    from public.user_roles ur where ur.role = 'finanzas';
  end if;
  return new;
end;
$$;
revoke execute on function public.trg_evento_aviso_facturacion() from public, anon;
drop trigger if exists evento_aviso_facturacion on public.eventos;
create trigger evento_aviso_facturacion
  after insert on public.eventos
  for each row execute function public.trg_evento_aviso_facturacion();
