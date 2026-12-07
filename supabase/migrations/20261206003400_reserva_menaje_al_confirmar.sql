-- B5 · Reserva automática de menaje al confirmar y alerta de reserva parcial.
-- Antes la orden de menaje se generaba a mano desde el evento y, si no alcanzaba, reservaba lo que había sin avisar.
-- Ahora, cuando el evento pasa a confirmado, la base reserva lo cotizado (completa una reserva en borrador si ya existía,
-- nunca baja lo que alguien reservó a mano) y deja en `menaje_reservas.faltantes` lo que no alcanzó. Si falta algo,
-- bodega, admin y el comercial de la cotización reciben el aviso, para conseguirlo (traslado, subalquiler) o hablar
-- con el cliente. Es idempotente: se puede volver a correr con `fn_reservar_menaje_evento` (p. ej. cuando llega stock).

alter table public.menaje_reservas add column if not exists faltantes jsonb not null default '[]'::jsonb;
comment on column public.menaje_reservas.faltantes is
  'Lo cotizado que no alcanzó a reservarse: [{menaje_id, nombre, requerido, reservado}]. Lo calcula _fn_reservar_menaje_evento.';

create or replace function public._fn_reservar_menaje_evento(p_evento_id uuid, p_avisar boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e record; v_res uuid; v_estado text; q record;
  v_stock int; v_otros int; v_lav int; v_tengo int; v_sumar int;
  v_falt jsonb := '[]'::jsonb; v_antes jsonb; v_comercial uuid;
begin
  select id, estado, fecha_evento, nombre_evento, cotizacion_version_id into e from public.eventos where id = p_evento_id;
  if not found or e.estado not in ('confirmado', 'congelado') then return '[]'::jsonb; end if;
  if not exists (select 1 from public.evento_requerimiento_menaje where evento_id = p_evento_id and menaje_id is not null and cantidad > 0) then
    return '[]'::jsonb;
  end if;

  select id, estado, faltantes into v_res, v_estado, v_antes from public.menaje_reservas
  where evento_id = p_evento_id and estado in ('borrador', 'confirmado') order by created_at desc limit 1;
  if v_res is null then
    insert into public.menaje_reservas (evento_id, fecha_inicio, fecha_fin, estado, notas)
    values (p_evento_id, e.fecha_evento, e.fecha_evento, 'confirmado', 'Reservada sola al confirmar el evento')
    returning id into v_res;
    v_antes := '[]'::jsonb;
  elsif v_estado = 'borrador' then
    update public.menaje_reservas set estado = 'confirmado' where id = v_res;
  end if;

  for q in
    select rm.menaje_id, max(coalesce(mc.nombre, rm.nombre)) nombre, sum(rm.cantidad)::int requerido
    from public.evento_requerimiento_menaje rm left join public.menaje_catalogo mc on mc.id = rm.menaje_id
    where rm.evento_id = p_evento_id and rm.menaje_id is not null and rm.cantidad > 0
    group by rm.menaje_id
  loop
    select coalesce(sum(cantidad), 0)::int into v_tengo from public.menaje_reserva_items where reserva_id = v_res and menaje_id = q.menaje_id;
    if v_tengo < q.requerido then
      select greatest(stock_total - fuera_bodega, 0) into v_stock from public.menaje_catalogo where id = q.menaje_id for update;
      v_lav := public.fn_dias_lavado(q.menaje_id);
      v_otros := public._fn_menaje_reservado(q.menaje_id, e.fecha_evento, e.fecha_evento, v_lav, p_evento_id, null, q.requerido);
      v_sumar := least(q.requerido - v_tengo, greatest(coalesce(v_stock, 0) - v_otros - v_tengo, 0));
      if v_sumar > 0 then
        if v_tengo > 0 then
          update public.menaje_reserva_items set cantidad = cantidad + v_sumar
          where id = (select id from public.menaje_reserva_items where reserva_id = v_res and menaje_id = q.menaje_id limit 1);
        else
          insert into public.menaje_reserva_items (reserva_id, menaje_id, cantidad) values (v_res, q.menaje_id, v_sumar);
        end if;
        v_tengo := v_tengo + v_sumar;
      end if;
      if v_tengo < q.requerido then
        v_falt := v_falt || jsonb_build_object('menaje_id', q.menaje_id, 'nombre', q.nombre, 'requerido', q.requerido, 'reservado', v_tengo);
      end if;
    end if;
  end loop;

  update public.menaje_reservas set faltantes = v_falt where id = v_res;

  -- Avisa solo si cambió lo que falta (no repetir el mismo aviso cada vez que se recalcula).
  if p_avisar and jsonb_array_length(v_falt) > 0 and v_falt is distinct from v_antes then
    select c.comercial_id into v_comercial
    from public.cotizacion_versiones v join public.cotizaciones c on c.id = v.cotizacion_id where v.id = e.cotizacion_version_id;
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct u, 'Reserva de menaje incompleta',
           format('%s (%s): no alcanza %s. Consigue lo que falta (traslado o subalquiler) o habla con el cliente.',
                  e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
                  (select string_agg(format('%s (%s de %s)', f->>'nombre', f->>'reservado', f->>'requerido'), ', ') from jsonb_array_elements(v_falt) f)),
           '/eventos/' || p_evento_id
    from (select ur.user_id u from public.user_roles ur where ur.role in ('bodega', 'admin')
          union select v_comercial where v_comercial is not null) d;
  end if;
  return v_falt;
end;
$$;
revoke execute on function public._fn_reservar_menaje_evento(uuid, boolean) from public, anon, authenticated;

-- Para la pantalla: volver a intentar (p. ej. cuando llegó stock o se liberó otro evento).
create or replace function public.fn_reservar_menaje_evento(p_evento_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin,bodega,comercial}'::public.user_role[]) then
    raise exception 'No puedes reservar el menaje.' using errcode = '42501';
  end if;
  return public._fn_reservar_menaje_evento(p_evento_id, true);
end;
$$;
revoke execute on function public.fn_reservar_menaje_evento(uuid) from public, anon;
grant execute on function public.fn_reservar_menaje_evento(uuid) to authenticated;

create or replace function public.trg_evento_reservar_menaje()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.estado = 'confirmado' and old.estado is distinct from new.estado and old.estado <> 'congelado' then
    perform public._fn_reservar_menaje_evento(new.id, true);
  end if;
  return null;
end;
$$;
drop trigger if exists evento_reservar_menaje on public.eventos;
create trigger evento_reservar_menaje after update of estado on public.eventos
  for each row execute function public.trg_evento_reservar_menaje();
