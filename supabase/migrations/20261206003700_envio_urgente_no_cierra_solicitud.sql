-- B7 · corrección: la salida de un envío urgente cerraba la solicitud principal de bodega del evento
-- (el trigger marcaba 'despachada' toda solicitud del evento ante cualquier salida). Encontrado en el recorrido
-- en el navegador. Ahora el despacho urgente marca la transacción y el trigger la deja pasar.

create or replace function public.trg_mov_salida_cierra_solicitud()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.tipo = 'salida' and new.evento_id is not null
     and coalesce(current_setting('selecta.envio_urgente', true), '') <> 'on' then
    update public.bodega_solicitudes set estado = 'despachada', updated_at = now()
    where evento_id = new.evento_id and estado <> 'cancelada';
  end if;
  return new;
end;
$$;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_despachar_envio_urgente(uuid, jsonb, text, text, text, text, text, text, text, boolean)'::regprocedure);
  n := replace(d, $q$  insert into public.menaje_movimientos (tipo, estado, evento_id, reserva_id, fecha, notas)
  values ('salida', 'confirmado', u.evento_id, v_res, current_date, 'Envío urgente')
  returning id into v_mov;$q$,
$q$  perform set_config('selecta.envio_urgente', 'on', true);
  insert into public.menaje_movimientos (tipo, estado, evento_id, reserva_id, fecha, notas)
  values ('salida', 'confirmado', u.evento_id, v_res, current_date, 'Envío urgente')
  returning id into v_mov;
  perform set_config('selecta.envio_urgente', 'off', true);$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_despachar_envio_urgente'; end if;
  execute n;
end $$;
