-- Recorrido #27 y #55: el congelamiento (D-8) corría solo en el cron de la mañana. Un evento confirmado dentro de la
-- ventana quedaba "confirmado" (sin solicitud de compras y con cambios sin aprobación) hasta el día siguiente o nunca
-- si se confirmaba el mismo día del cron. Ahora se congela en el mismo momento en que se confirma.
create or replace function public.trg_congelar_si_confirma_tarde()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_dias int := coalesce((public.get_parametro('congelamiento_dias'))::int, 8);
begin
  if new.estado = 'confirmado' and old.estado is distinct from 'confirmado' and old.estado <> 'congelado'
     and new.fecha_evento <= (now() at time zone 'America/Bogota')::date + v_dias then
    perform set_config('selecta.cambio_estado', 'on', true);
    update public.eventos set estado = 'congelado', updated_at = now() where id = new.id;
    perform set_config('selecta.cambio_estado', '', true);
    insert into public.evento_estado_log (evento_id, de, a, motivo, cambiado_por)
    values (new.id, 'confirmado', 'congelado', format('Congelamiento automático al confirmar (faltan %s días o menos)', v_dias), auth.uid());
  end if;
  return null;
end $$;
revoke execute on function public.trg_congelar_si_confirma_tarde() from public, anon;
drop trigger if exists zz_congelar_si_confirma_tarde on public.eventos;
create trigger zz_congelar_si_confirma_tarde after update of estado on public.eventos
  for each row execute function public.trg_congelar_si_confirma_tarde();
