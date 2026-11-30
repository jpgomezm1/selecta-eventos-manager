-- Acta digital de cierre (F1.4.7): resumen de consumos, faltantes e
-- incidentes con observaciones y la firma del cliente en pantalla. Se guarda
-- la foto del resumen tal como se firmó (no cambia si después se editan los
-- consumos). Opcional por parámetro: acta_cierre_activa (1 sí, 0 no).

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'acta_cierre_activa', '1'::jsonb, 'global', 'Eventos',
       'Mostrar el acta digital de cierre con firma del cliente al terminar el evento', '1 = sí · 0 = no', '1'::jsonb
where not exists (select 1 from public.parametros where clave = 'acta_cierre_activa' and alcance = 'global');

create table if not exists public.evento_actas (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null unique references public.eventos(id) on delete cascade,
  resumen jsonb not null,
  observaciones text,
  cliente_nombre text not null,
  cliente_documento text,
  firma_cliente text not null check (firma_cliente like 'data:image/png;base64,%' and length(firma_cliente) < 300000),
  encargado_nombre text not null,
  firmado_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.evento_actas enable row level security;
drop policy if exists leer on public.evento_actas;
create policy leer on public.evento_actas for select to authenticated
  using (public.has_any_role('{admin,comercial,finanzas,logistica}'::public.user_role[]) or public.es_encargado_evento(evento_id));

-- Resumen vivo del evento para el acta.
create or replace function public.fn_resumen_acta(p_evento_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when not public.fn_puede_registrar_en_evento(p_evento_id)
                   and not public.has_any_role('{finanzas}'::public.user_role[]) then null else
  jsonb_build_object(
    'evento', (select jsonb_build_object('nombre', e.nombre_evento, 'fecha', e.fecha_evento, 'invitados', e.numero_invitados,
                                         'ubicacion', e.ubicacion,
                                         'cliente', (select cl.nombre from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id
                                                     left join public.clientes cl on cl.id = c.cliente_id where v.id = e.cotizacion_version_id))
               from public.eventos e where e.id = p_evento_id),
    'consumos', coalesce((select jsonb_agg(jsonb_build_object('concepto', concepto, 'cantidad', cantidad, 'precio', precio_unitario, 'subtotal', subtotal)
                                           order by ocurrido_at)
                          from public.evento_cargos_adicionales where evento_id = p_evento_id), '[]'::jsonb),
    'total_consumos', coalesce((select sum(subtotal) from public.evento_cargos_adicionales where evento_id = p_evento_id), 0),
    'faltantes', coalesce((select jsonb_agg(jsonb_build_object('nombre', m.nombre, 'rotos', ci.rotos, 'perdidos', ci.perdidos,
                                                               'costo_reposicion', m.costo_reposicion,
                                                               'valor', (ci.rotos + ci.perdidos) * coalesce(m.costo_reposicion, 0)) order by m.nombre)
                           from public.bodega_remisiones br
                           join public.bodega_conteos c on c.remision_id = br.id and c.tipo = 'sitio'
                           join public.bodega_conteo_items ci on ci.conteo_id = c.id and (ci.rotos > 0 or ci.perdidos > 0)
                           join public.menaje_catalogo m on m.id = ci.menaje_id
                           where br.evento_id = p_evento_id), '[]'::jsonb),
    'menaje_contado', exists (select 1 from public.bodega_remisiones br join public.bodega_conteos c on c.remision_id = br.id and c.tipo = 'sitio'
                              where br.evento_id = p_evento_id),
    'incidentes', coalesce((select jsonb_agg(jsonb_build_object('descripcion', descripcion, 'gravedad', gravedad) order by created_at)
                            from public.evento_incidentes where evento_id = p_evento_id), '[]'::jsonb)
  ) end;
$$;
revoke execute on function public.fn_resumen_acta(uuid) from public, anon;
grant execute on function public.fn_resumen_acta(uuid) to authenticated;

create or replace function public.fn_firmar_acta(
  p_evento_id uuid, p_cliente_nombre text, p_cliente_documento text, p_firma text,
  p_encargado_nombre text, p_observaciones text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e record;
  v_id uuid;
  v_comercial uuid;
begin
  if not public.fn_puede_registrar_en_evento(p_evento_id) then
    raise exception 'Solo el encargado, comercial, logística o administración firman el acta.' using errcode = '42501';
  end if;
  if coalesce((public.get_parametro('acta_cierre_activa'))::numeric, 1) = 0 then
    raise exception 'El acta de cierre está desactivada en parámetros.' using errcode = '22023';
  end if;
  if exists (select 1 from public.evento_actas where evento_id = p_evento_id) then
    raise exception 'Este evento ya tiene el acta firmada.' using errcode = '22023';
  end if;
  if coalesce(trim(p_cliente_nombre), '') = '' or coalesce(trim(p_encargado_nombre), '') = '' then
    raise exception 'Faltan el nombre de quien firma por el cliente y el del encargado.' using errcode = '22023';
  end if;
  if coalesce(p_firma, '') = '' then raise exception 'Falta la firma del cliente.' using errcode = '22023'; end if;
  select id, nombre_evento, fecha_evento, cotizacion_version_id into e from public.eventos where id = p_evento_id;
  if not found then raise exception 'El evento no existe.' using errcode = '22023'; end if;

  insert into public.evento_actas (evento_id, resumen, observaciones, cliente_nombre, cliente_documento, firma_cliente, encargado_nombre)
  values (p_evento_id, public.fn_resumen_acta(p_evento_id), nullif(trim(p_observaciones), ''), trim(p_cliente_nombre),
          nullif(trim(p_cliente_documento), ''), p_firma, trim(p_encargado_nombre))
  returning id into v_id;

  select c.comercial_id into v_comercial
  from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id where v.id = e.cotizacion_version_id;
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct u.user_id, 'Acta de cierre firmada',
         format('%s (%s) · firmó %s%s', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'), trim(p_cliente_nombre),
                case when coalesce(trim(p_observaciones), '') <> '' then ' · con observaciones' else '' end),
         '/acta/' || p_evento_id
  from (
    select v_comercial as user_id where v_comercial is not null
    union select user_id from public.user_roles where role in ('admin', 'finanzas')
  ) u
  where u.user_id is distinct from auth.uid();
  return v_id;
end;
$$;
revoke execute on function public.fn_firmar_acta(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.fn_firmar_acta(uuid, text, text, text, text, text) to authenticated;
