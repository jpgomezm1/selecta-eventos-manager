-- Decisión de JP (2026-12-06): un evento tentativo sin anticipo se libera 7 días antes del evento
-- (se cancela solo y suelta la fecha y el menaje reservado).
-- Excepciones:
--   · Eventos creados con menos de 7 días de anticipación (eventos pequeños de última hora): no se liberan solos.
--   · Eventos con condiciones de pago aprobadas (fn_aprobacion_vigente 'condiciones_pago').
--   · Si el cliente pagó una parte del anticipo no se cancela solo (lo pagado se retendría): se avisa para decidir.
-- Dos días antes del plazo, el comercial y administración reciben el aviso.

insert into public.parametros (clave, valor, alcance, area, unidad, valor_por_defecto, descripcion)
select 'tentativo_liberar_dias', '7'::jsonb, 'global', 'Eventos', 'días', '7'::jsonb,
       'Días antes del evento en que un tentativo sin anticipo se libera solo (no aplica si se creó con menos anticipación)'
where not exists (select 1 from public.parametros where clave = 'tentativo_liberar_dias');

create or replace function public.fn_liberar_tentativos()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_dias int := coalesce((public.get_parametro('tentativo_liberar_dias'))::int, 7);
  r record;
  n int := 0;
  v_titulo text;
  v_cuerpo text;
begin
  for r in
    select e.id, e.nombre_evento, e.fecha_evento, cot.comercial_id,
           (select coalesce(sum(a.monto), 0) from public.factura_abonos a
            join public.evento_cuotas q on q.id = a.cuota_id where q.evento_id = e.id) pagado
    from public.eventos e
    left join public.cotizacion_versiones v on v.id = e.cotizacion_version_id
    left join public.cotizaciones cot on cot.id = v.cotizacion_id
    where e.estado = 'tentativo'
      and e.fecha_evento <= current_date + v_dias + 2
      -- Creado con la anticipación suficiente; los de última hora no se liberan solos.
      and (e.created_at at time zone 'America/Bogota')::date <= e.fecha_evento - v_dias
      and not exists (select 1 from public.evento_cuotas q where q.evento_id = e.id and q.tipo = 'anticipo' and q.estado = 'pagada')
      and not public.fn_aprobacion_vigente('condiciones_pago', 'evento', e.id)
  loop
    v_titulo := null;
    if r.fecha_evento <= current_date + v_dias and r.pagado < 0.5 then
      perform set_config('selecta.cambio_estado', 'on', true);
      update public.eventos set estado = 'cancelado', updated_at = now() where id = r.id;
      perform set_config('selecta.cambio_estado', '', true);
      insert into public.evento_estado_log (evento_id, de, a, motivo, cambiado_por)
      values (r.id, 'tentativo', 'cancelado', format('Liberado automáticamente: sin anticipo %s días antes del evento', v_dias), null);
      v_titulo := 'Tentativo liberado';
      v_cuerpo := format('%s (%s): no llegó el anticipo y faltan %s días o menos. Se canceló y se liberó la fecha y el menaje.',
                         r.nombre_evento, to_char(r.fecha_evento, 'DD/MM/YYYY'), v_dias);
      n := n + 1;
    elsif r.fecha_evento = current_date + v_dias and r.pagado >= 0.5 then
      v_titulo := 'Tentativo con anticipo incompleto';
      v_cuerpo := format('%s (%s): el cliente pagó %s pero no el anticipo completo. No se liberó solo: decidir si se confirma o se cancela.',
                         r.nombre_evento, to_char(r.fecha_evento, 'DD/MM/YYYY'),
                         '$' || replace(to_char(r.pagado, 'FM999,999,999,990'), ',', '.'));
    elsif r.fecha_evento = current_date + v_dias + 2 then
      v_titulo := 'Tentativo sin anticipo';
      v_cuerpo := format('%s (%s): si el anticipo no llega en 2 días, el evento se libera solo.',
                         r.nombre_evento, to_char(r.fecha_evento, 'DD/MM/YYYY'));
    end if;
    if v_titulo is not null then
      insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
      select distinct u.user_id, v_titulo, v_cuerpo, '/eventos/' || r.id
      from (select user_id from public.user_roles where role = 'admin'
            union select r.comercial_id where r.comercial_id is not null) u;
    end if;
  end loop;
  return n;
end;
$function$;
revoke execute on function public.fn_liberar_tentativos() from public, anon, authenticated;

select cron.unschedule('liberar-tentativos') where exists (select 1 from cron.job where jobname = 'liberar-tentativos');
-- 11:10 UTC = 6:10 a. m. en Bogotá, después del congelamiento.
select cron.schedule('liberar-tentativos', '10 11 * * *', 'select public.fn_liberar_tentativos()');
