-- Recorrido R7 · personal.
-- #61 Horas que lleva cada persona en la quincena del evento (para asignar sin recargar a nadie).
-- #62 El enlace del turno trae un teléfono de contacto de respaldo (capitán o coordinador del evento, o el de
--     Parámetros) y qué ponerse y qué llevar según el cargo (textos editables en Parámetros; los de hoy son supuestos).
create or replace function public.fn_horas_quincena(p_fecha date)
returns table(personal_id uuid, turnos integer, horas numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  with q as (
    select case when extract(day from p_fecha) <= 15 then date_trunc('month', p_fecha)::date
                else (date_trunc('month', p_fecha) + interval '15 days')::date end as desde,
           case when extract(day from p_fecha) <= 15 then (date_trunc('month', p_fecha) + interval '14 days')::date
                else (date_trunc('month', p_fecha) + interval '1 month - 1 day')::date end as hasta
  )
  select ep.personal_id, count(*)::int,
         round(sum(coalesce(nullif(ep.horas_trabajadas, 0),
                   case when ep.hora_inicio is not null and ep.hora_fin is not null
                        then extract(epoch from (ep.hora_fin - ep.hora_inicio + case when ep.hora_fin <= ep.hora_inicio then interval '24 hours' else interval '0' end)) / 3600
                        else 0 end)), 1)
  from public.evento_personal ep join public.eventos e on e.id = ep.evento_id, q
  where e.fecha_evento between q.desde and q.hasta and coalesce(e.estado, '') <> 'cancelado' and not coalesce(ep.ausente, false)
    and public.has_any_role_ver('{admin,personal,operaciones,produccion}'::public.user_role[])
  group by ep.personal_id;
$$;
revoke execute on function public.fn_horas_quincena(date) from public, anon;
grant execute on function public.fn_horas_quincena(date) to authenticated;

insert into public.parametros (clave, valor, valor_por_defecto, area, descripcion, unidad) values
  ('turno_telefono_contacto', '""', '""', 'personal', 'Teléfono que ve el personal en su enlace de turno si el evento no tiene encargado, capitán ni coordinador con teléfono', 'telefono'),
  ('turno_indicaciones_servicio', '"Camisa blanca manga larga, pantalón y zapatos negros cerrados, cabello recogido. Lleva tu documento y llega 15 minutos antes."',
     '"Camisa blanca manga larga, pantalón y zapatos negros cerrados, cabello recogido. Lleva tu documento y llega 15 minutos antes."',
     'personal', 'Qué ponerse y qué llevar: meseros, barman, servicio y capitanes (se muestra en el enlace del turno)', 'texto'),
  ('turno_indicaciones_cocina', '"Filipina, pantalón de cocina, gorro o malla y zapatos cerrados antideslizantes. Uñas cortas y sin joyas. Lleva tu documento."',
     '"Filipina, pantalón de cocina, gorro o malla y zapatos cerrados antideslizantes. Uñas cortas y sin joyas. Lleva tu documento."',
     'personal', 'Qué ponerse y qué llevar: cocina, alimentos y stewards', 'texto'),
  ('turno_indicaciones_montaje', '"Ropa cómoda oscura, zapatos cerrados y guantes. Lleva tu documento."',
     '"Ropa cómoda oscura, zapatos cerrados y guantes. Lleva tu documento."',
     'personal', 'Qué ponerse y qué llevar: montaje, desmontaje y logística', 'texto')
on conflict do nothing;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_turno_publico'::regproc);
  n := replace(d, $a$    'confirmado_at', t.confirmado_at,$a$, $b$    'contacto', coalesce(
       (select jsonb_build_object('nombre', pf.nombre, 'telefono', pf.telefono, 'rol', 'Encargado') from public.perfiles pf
        where pf.user_id = e.encargado_id and nullif(trim(pf.telefono), '') is not null),
       (select jsonb_build_object('nombre', p2.nombre_completo, 'telefono', p2.telefono, 'rol', coalesce(c2.cargo, p2.rol))
        from public.evento_personal ep2 join public.personal p2 on p2.id = ep2.personal_id
        left join public.evento_cupos_personal c2 on c2.id = ep2.cupo_id
        where ep2.evento_id = e.id and ep2.id <> ep.id and not coalesce(ep2.ausente, false)
          and nullif(trim(p2.telefono), '') is not null and coalesce(c2.cargo, p2.rol, '') ~* '(capit|coordin)'
        order by coalesce(c2.cargo, p2.rol) ~* 'capit' desc limit 1),
       (select jsonb_build_object('nombre', 'Selecta', 'telefono', pa.valor #>> '{}', 'rol', 'Coordinación de personal')
        from public.parametros pa where pa.clave = 'turno_telefono_contacto' and nullif(trim(pa.valor #>> '{}'), '') is not null limit 1)),
    'indicaciones', (select pa.valor #>> '{}' from public.parametros pa
       where pa.clave = case when coalesce(c.cargo, p.rol, '') ~* '(cocin|chef|alimento|steward|auxiliar de cocina|parrill)' then 'turno_indicaciones_cocina'
                             when coalesce(c.cargo, p.rol, '') ~* '(montaje|desmontaje|logist|conductor|carg)' then 'turno_indicaciones_montaje'
                             else 'turno_indicaciones_servicio' end limit 1),
    'confirmado_at', t.confirmado_at,$b$);
  if n = d then raise exception 'fn_turno_publico: el reemplazo no aplicó'; end if;
  execute n;
end $$;
