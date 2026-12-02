-- Pedido del dueño (recorrido 2026-12-02): "el acta de cierre en la práctica no pasa" — el cliente no firma
-- al final del evento. Se reemplaza por el reporte del encargado: cómo salió el evento, novedades y, si lo
-- hubo, el comentario del cliente. Sin firma del cliente. Reutiliza evento_actas (las actas firmadas que ya
-- existan se siguen viendo igual).

alter table public.evento_actas alter column cliente_nombre drop not null;
alter table public.evento_actas alter column firma_cliente drop not null;
alter table public.evento_actas add column if not exists resultado text;
alter table public.evento_actas add column if not exists comentario_cliente text;
alter table public.evento_actas drop constraint if exists evento_actas_resultado_chk;
alter table public.evento_actas add constraint evento_actas_resultado_chk
  check (resultado is null or resultado in ('bien', 'con_novedades', 'con_problemas'));

create or replace function public.fn_reporte_encargado(
  p_evento_id uuid,
  p_resultado text,
  p_observaciones text default null,
  p_comentario_cliente text default null
)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  e record;
  v_id uuid;
  v_comercial uuid;
  v_nombre text;
begin
  if not public.fn_puede_registrar_en_evento(p_evento_id) then
    raise exception 'Solo el encargado, comercial, logística o administración envían el reporte.' using errcode = '42501';
  end if;
  if p_resultado is null or p_resultado not in ('bien', 'con_novedades', 'con_problemas') then
    raise exception 'Elige cómo salió el evento.' using errcode = '22023';
  end if;
  if p_resultado <> 'bien' and coalesce(trim(p_observaciones), '') = '' then
    raise exception 'Cuenta en las novedades qué pasó.' using errcode = '22023';
  end if;
  if exists (select 1 from public.evento_actas where evento_id = p_evento_id) then
    raise exception 'Este evento ya tiene su reporte.' using errcode = '22023';
  end if;
  select id, nombre_evento, fecha_evento, cotizacion_version_id into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;

  select coalesce(nullif(trim(p.nombre), ''), u.email) into v_nombre
  from auth.users u left join public.perfiles p on p.user_id = u.id where u.id = auth.uid();

  insert into public.evento_actas (evento_id, resumen, observaciones, resultado, comentario_cliente, encargado_nombre, firmado_por)
  values (p_evento_id, public.fn_resumen_acta(p_evento_id), nullif(trim(p_observaciones), ''), p_resultado,
          nullif(trim(p_comentario_cliente), ''), coalesce(v_nombre, 'Encargado'), auth.uid())
  returning id into v_id;

  select c.comercial_id into v_comercial
  from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id where v.id = e.cotizacion_version_id;
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct u.user_id, 'Reporte del encargado',
         format('%s (%s) · %s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
                case p_resultado when 'bien' then 'salió bien' when 'con_novedades' then 'con novedades' else 'con problemas' end),
         '/acta/' || p_evento_id
  from (
    select v_comercial as user_id where v_comercial is not null
    union select user_id from public.user_roles where role in ('admin', 'finanzas')
  ) u
  where u.user_id is distinct from auth.uid();
  return v_id;
end;
$$;
revoke execute on function public.fn_reporte_encargado(uuid, text, text, text) from public, anon;
grant execute on function public.fn_reporte_encargado(uuid, text, text, text) to authenticated;
