-- Recorrido R9 · #75 Bodega y logística con la misma fecha: la salida de bodega es el día del tramo
-- "entrega de bodega" (si el evento tiene tramos); sin tramos, el día anterior al evento como antes.
-- Si logística mueve la entrega, la solicitud abierta se mueve y bodega recibe el aviso.
create or replace function public._fn_fecha_salida_bodega(p_evento_id uuid)
returns date language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select min((t.ventana_inicio at time zone 'America/Bogota' - interval '5 hours')::date)
     from public.evento_tramos t
     where t.evento_id = p_evento_id and t.tipo = 'entrega_bodega' and t.estado <> 'cancelado' and t.ventana_inicio is not null),
    (select fecha_evento - 1 from public.eventos where id = p_evento_id));
$$;
revoke execute on function public._fn_fecha_salida_bodega(uuid) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_asegurar_solicitud_bodega'::regproc);
  n := replace(d, $a$  select id into v_id from public.bodega_solicitudes where evento_id = p_evento_id;
  if v_id is not null then
    update public.bodega_solicitudes set fecha_salida = e.fecha_evento - 1, updated_at = now()
    where id = v_id and fecha_salida <> e.fecha_evento - 1 and estado in ('pendiente', 'en_alistamiento', 'lista');
    return v_id;
  end if;$a$, $b$  select id into v_id from public.bodega_solicitudes where evento_id = p_evento_id;
  if v_id is not null then
    update public.bodega_solicitudes set fecha_salida = public._fn_fecha_salida_bodega(p_evento_id), updated_at = now()
    where id = v_id and fecha_salida <> public._fn_fecha_salida_bodega(p_evento_id) and estado in ('pendiente', 'en_alistamiento', 'lista');
    if found then
      insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
      select distinct ur.user_id, 'Cambió la salida de bodega',
             format('%s · ahora sale el %s (según el plan de logística)', e.nombre_evento, to_char(public._fn_fecha_salida_bodega(p_evento_id), 'DD/MM')),
             '/bodega/alistamiento/' || v_id
      from public.user_roles ur where ur.role = 'bodega';
    end if;
    return v_id;
  end if;$b$);
  n := replace(n, $a$  values (p_evento_id, e.fecha_evento - 1)$a$, $b$  values (p_evento_id, public._fn_fecha_salida_bodega(p_evento_id))$b$);
  n := replace(n, $a$to_char(e.fecha_evento - 1, 'DD/MM')$a$, $b$to_char(public._fn_fecha_salida_bodega(p_evento_id), 'DD/MM')$b$);
  if n = d or position('e.fecha_evento - 1' in n) > 0 then raise exception 'fn_asegurar_solicitud_bodega: el reemplazo no aplicó'; end if;
  execute n;
end $$;

create or replace function public.trg_tramo_fecha_bodega()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(new.tipo, old.tipo) = 'entrega_bodega' then
    perform public.fn_asegurar_solicitud_bodega(coalesce(new.evento_id, old.evento_id));
  end if;
  return null;
end $$;
revoke execute on function public.trg_tramo_fecha_bodega() from public, anon, authenticated;
drop trigger if exists tramo_fecha_bodega on public.evento_tramos;
create trigger tramo_fecha_bodega after insert or delete or update of ventana_inicio, estado on public.evento_tramos
  for each row execute function public.trg_tramo_fecha_bodega();

-- Alinear las solicitudes abiertas de hoy (sin avisar: es el arreglo de una vez).
update public.bodega_solicitudes s set fecha_salida = public._fn_fecha_salida_bodega(s.evento_id), updated_at = now()
where s.estado in ('pendiente', 'en_alistamiento', 'lista') and s.fecha_salida <> public._fn_fecha_salida_bodega(s.evento_id);
