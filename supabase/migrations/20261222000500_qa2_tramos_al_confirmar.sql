-- QA2 hallazgo 12: los tramos de transporte se creaban con el cron de las
-- 5:15 a. m. o al abrir la pestaña Transporte del evento. Un evento confirmado
-- para hoy después de esa hora no le aparecía a logística. Ahora se crean al
-- confirmar (o congelar) el evento. Si fallan, el evento igual se confirma: el
-- cron y la pestaña los vuelven a intentar.

create or replace function public.trg_evento_tramos_al_confirmar()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.estado in ('confirmado', 'congelado') and old.estado is distinct from new.estado
     and old.estado not in ('confirmado', 'congelado', 'en_ejecucion') then
    begin
      perform public._fn_generar_tramos(new.id);
    exception when others then
      raise warning 'No se pudieron generar los tramos del evento %: %', new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
revoke execute on function public.trg_evento_tramos_al_confirmar() from public, anon, authenticated;

drop trigger if exists evento_tramos_al_confirmar on public.eventos;
create trigger evento_tramos_al_confirmar after update of estado on public.eventos
for each row execute function public.trg_evento_tramos_al_confirmar();
