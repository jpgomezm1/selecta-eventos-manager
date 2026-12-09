-- Recorrido etapa 10 · el envío urgente nunca se podía despachar después del despacho principal:
-- el índice "una salida por reserva" chocaba con la salida del envío (409). Y con un cambio de invitados
-- después del despacho, la reserva subía en el cambio y otra vez al despachar el envío (copas 96 → 112).
alter table public.menaje_movimientos add column if not exists envio_urgente boolean not null default false;
drop index if exists public.menaje_movimientos_uno_por_reserva_y_tipo;
create unique index menaje_movimientos_uno_por_reserva_y_tipo on public.menaje_movimientos (reserva_id, tipo)
  where reserva_id is not null and not envio_urgente;
update public.menaje_movimientos set envio_urgente = true where notas = 'Envío urgente';

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_despachar_envio_urgente'::regproc);
  n := replace(d, $a$  insert into public.menaje_movimientos (tipo, estado, evento_id, reserva_id, fecha, notas)
  values ('salida', 'confirmado', u.evento_id, v_res, current_date, 'Envío urgente')$a$,
  $b$  insert into public.menaje_movimientos (tipo, estado, evento_id, reserva_id, fecha, notas, envio_urgente)
  values ('salida', 'confirmado', u.evento_id, v_res, current_date, 'Envío urgente', true)$b$);
  if n = d then raise exception 'fn_despachar_envio_urgente: el reemplazo no aplicó'; end if;
  execute n;

  -- Si bodega ya despachó, lo que sube no toca la reserva en el cambio: la sube el envío al despacharse
  -- (con la validación de disponibilidad). Lo que baja o lo de antes del despacho sigue igual.
  d := pg_get_functiondef('public.fn_aplicar_cambio_evento'::regproc);
  n := replace(d, $a$    if v_reserva is not null then
      begin
        update public.menaje_reserva_items set cantidad = greatest(r.despues, 1)$a$,
  $b$    if v_reserva is not null and not (v_despachado and r.despues > r.antes) then
      begin
        update public.menaje_reserva_items set cantidad = greatest(r.despues, 1)$b$);
  if n = d then raise exception 'fn_aplicar_cambio_evento: el reemplazo no aplicó'; end if;
  execute n;
end $$;

-- Desde R8 no hay firmas: la pantalla manda texto vacío y el check de la firma lo rechazaba (400).
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_despachar_envio_urgente'::regproc);
  n := replace(d, $a$nullif(upper(trim(coalesce(p_placa, ''))), ''), p_firma_entrega, p_firma_recibe,$a$,
                  $b$nullif(upper(trim(coalesce(p_placa, ''))), ''), nullif(p_firma_entrega, ''), nullif(p_firma_recibe, ''),$b$);
  if n = d then raise exception 'fn_despachar_envio_urgente (firmas): el reemplazo no aplicó'; end if;
  execute n;
end $$;
