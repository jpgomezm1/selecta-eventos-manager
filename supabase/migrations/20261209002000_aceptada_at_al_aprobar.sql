-- Tour con la simulación (2026-12-09), rol gerencia: "Vendido este mes" en $0 con cotizaciones
-- aprobadas hoy. aceptada_at solo se llenaba cuando el cliente acepta por el link público
-- (fn_aceptar_propuesta); al aprobar dentro de la app quedaba vacío. Ahora toda cotización que
-- pasa a "Cotización Aprobada" toma la fecha de aprobación, y se rellena desde la auditoría.
create or replace function public.trg_cotizacion_aceptada_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.estado = 'Cotización Aprobada' and new.aceptada_at is null then
    new.aceptada_at := now();
  end if;
  return new;
end $$;

drop trigger if exists cotizacion_aceptada_at on public.cotizaciones;
create trigger cotizacion_aceptada_at before insert or update of estado on public.cotizaciones
for each row execute function public.trg_cotizacion_aceptada_at();

update public.cotizaciones c
   set aceptada_at = coalesce(
         (select max(l.changed_at) from public.cotizacion_audit_log l
           where l.cotizacion_id = c.id and l.field = 'estado' and l.new_value = to_jsonb('Cotización Aprobada'::text)),
         c.updated_at)
 where c.estado = 'Cotización Aprobada' and c.aceptada_at is null;
