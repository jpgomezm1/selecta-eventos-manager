-- F3.1.5 · Replanificación. Si cambia un tramo de un día que ya tiene plan aprobado (evento nuevo,
-- otra ventana, más volumen o viajes, otro lugar, o se cancela), el plan del día queda marcado
-- "requiere revisión" y se avisa a logística. El tablero recalcula y muestra los cambios frente al
-- aprobado; al aprobar de nuevo, la marca desaparece (las rutas nuevas nacen sin ella).
-- Los cambios que hace la propia aprobación (estado → programado, camión) no disparan la marca.

alter table public.rutas
  add column if not exists requiere_revision boolean not null default false,
  add column if not exists motivo_revision text;

create or replace function public.fn_marcar_revision_plan() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_fecha date; v_evento text; v_motivo text; v_ya boolean;
begin
  if tg_op = 'UPDATE' and not (
       new.ventana_inicio is distinct from old.ventana_inicio or new.ventana_fin is distinct from old.ventana_fin
    or new.volumen_m3 is distinct from old.volumen_m3 or new.viajes is distinct from old.viajes
    or new.destino_lat is distinct from old.destino_lat or new.destino_lng is distinct from old.destino_lng
    or (new.estado = 'cancelado' and old.estado <> 'cancelado')) then
    return new;
  end if;
  if new.ventana_inicio is null or new.tipo not in ('entrega_bodega', 'entrega_cocina', 'recogida', 'urgente') then return new; end if;

  -- Día de jornada (la madrugada cuenta como la noche anterior), igual que el optimizador.
  v_fecha := ((new.ventana_inicio at time zone 'America/Bogota') - interval '5 hours')::date;
  if not exists (select 1 from public.rutas where fecha = v_fecha and estado = 'aprobada') then return new; end if;

  select nombre_evento into v_evento from public.eventos where id = new.evento_id;
  v_motivo := format('%s: %s', coalesce(v_evento, 'Evento'),
    case when tg_op = 'INSERT' then 'tramo nuevo'
         when new.estado = 'cancelado' then 'tramo cancelado'
         when new.ventana_inicio is distinct from old.ventana_inicio or new.ventana_fin is distinct from old.ventana_fin then 'cambió la ventana'
         when new.destino_lat is distinct from old.destino_lat or new.destino_lng is distinct from old.destino_lng then 'cambió el lugar'
         else 'cambió el volumen o los viajes' end);

  select bool_or(requiere_revision) into v_ya from public.rutas where fecha = v_fecha and estado = 'aprobada';
  update public.rutas
     set requiere_revision = true,
         motivo_revision = case when motivo_revision is null then v_motivo
                                when position(v_motivo in motivo_revision) > 0 then motivo_revision
                                else left(motivo_revision || ' · ' || v_motivo, 500) end
   where fecha = v_fecha and estado = 'aprobada';

  if not coalesce(v_ya, false) then
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Revisar el plan de transporte',
           format('El plan del %s cambió: %s', to_char(v_fecha, 'DD/MM'), v_motivo), '/logistica'
    from public.user_roles ur where ur.role in ('logistica', 'admin');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_marcar_revision_plan on public.evento_tramos;
create trigger trg_marcar_revision_plan
  after insert or update on public.evento_tramos
  for each row execute function public.fn_marcar_revision_plan();

-- Las rutas aprobadas informan si requieren revisión.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_rutas_aprobadas(date, date)'::regprocedure);
  d := replace(d, $r$'avisos', ru.avisos, 'aprobada_at', ru.aprobada_at,$r$,
                  $r$'avisos', ru.avisos, 'aprobada_at', ru.aprobada_at, 'requiere_revision', ru.requiere_revision, 'motivo_revision', ru.motivo_revision,$r$);
  if position('requiere_revision' in d) = 0 then raise exception 'No se pudo ajustar fn_rutas_aprobadas'; end if;
  execute d;
end $$;
