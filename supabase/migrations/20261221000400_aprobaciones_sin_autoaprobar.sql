-- QA 21-dic, hallazgo 18 (decisión de JP): nadie resuelve una solicitud que pidió, ni siquiera admin.
-- Y si el evento se cancela, sus solicitudes pendientes se cierran solas.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_resolver_aprobacion'::regproc);
  n := replace(d, '  if a.estado <> ''pendiente'' then',
'  if a.solicitado_por = auth.uid() then
    raise exception ''No puedes resolver una solicitud que tú pediste: que la resuelva otra aprobadora.'' using errcode = ''22023'';
  end if;
  if a.estado <> ''pendiente'' then');
  if n = d then raise exception 'El reemplazo no aplicó en fn_resolver_aprobacion'; end if;
  execute n;
end $$;

create or replace function public.tg_aprobaciones_evento_cancelado()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.estado = 'cancelado' and old.estado is distinct from 'cancelado' then
    update public.aprobaciones
       set estado = 'rechazada', resuelto_at = now(), comentario = 'Se cerró sola: el evento se canceló.'
     where entidad = 'evento' and entidad_id = new.id and estado = 'pendiente';
  end if;
  return null;
end $$;
revoke execute on function public.tg_aprobaciones_evento_cancelado() from public, anon, authenticated;

drop trigger if exists aprobaciones_evento_cancelado on public.eventos;
create trigger aprobaciones_evento_cancelado after update of estado on public.eventos
  for each row execute function public.tg_aprobaciones_evento_cancelado();

-- Las que ya quedaron colgadas de eventos cancelados.
update public.aprobaciones a
   set estado = 'rechazada', resuelto_at = now(), comentario = 'Se cerró sola: el evento se canceló.'
  from public.eventos e
 where a.entidad = 'evento' and a.entidad_id = e.id and e.estado = 'cancelado' and a.estado = 'pendiente';
