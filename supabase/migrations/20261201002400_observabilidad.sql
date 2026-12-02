-- T.2 · Observabilidad y T.3.4 · limpieza.
--  T.2.1 · errores del navegador: tabla propia (sin Sentry), con usuario y ruta; tope de 30 por usuario y hora.
--  T.2.2 · salud de los procesos: corridas de pg_cron y respuestas de las edge functions disparadas por pg_net;
--          alerta a administración si algo falla (una vez cada 6 horas por proceso).
--  T.2.3 · uso diario de Anthropic y Google Maps con tope (parámetro; 0 = sin tope) y aviso al 80 %.
--          Anthropic arranca sin tope (el límite se descartó en julio); Google Maps con 2.000 llamadas al día.
--  T.3.4 · cron que borra `edge_function_calls` de más de 1 hora (y errores del navegador de más de 90 días).

-- T.2.1
create table if not exists public.errores_cliente (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  ruta text,
  mensaje text not null,
  pila text,
  navegador text,
  created_at timestamptz not null default now()
);
create index if not exists errores_cliente_fecha_idx on public.errores_cliente (created_at desc);
alter table public.errores_cliente enable row level security;
drop policy if exists leer on public.errores_cliente;
create policy leer on public.errores_cliente for select using (public.has_any_role('{admin}'::public.user_role[]));

create or replace function public.fn_registrar_error_cliente(p_ruta text, p_mensaje text, p_pila text, p_navegador text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or nullif(trim(p_mensaje), '') is null then return; end if;
  if (select count(*) from public.errores_cliente where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then return; end if;
  insert into public.errores_cliente (user_id, ruta, mensaje, pila, navegador)
  values (auth.uid(), left(p_ruta, 300), left(p_mensaje, 1000), left(p_pila, 4000), left(p_navegador, 300));
end; $$;
revoke execute on function public.fn_registrar_error_cliente(text, text, text, text) from public, anon;
grant execute on function public.fn_registrar_error_cliente(text, text, text, text) to authenticated;

-- T.2.3
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, v.valor, 'global', 'Sistema', v.descripcion, 'llamadas/día', v.valor
from (values
  ('tope_diario_anthropic', '0'::jsonb, 'Tope diario de llamadas a Anthropic (recetas y escáner de facturas); 0 = sin tope'),
  ('tope_diario_google_maps', '2000'::jsonb, 'Tope diario de llamadas a Google Maps (direcciones y rutas); 0 = sin tope')
) v(clave, valor, descripcion)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');

create table if not exists public.uso_apis_diario (
  dia date not null,
  api text not null check (api in ('anthropic', 'google_maps')),
  llamadas integer not null default 0,
  rechazadas integer not null default 0,
  aviso_at timestamptz,
  primary key (dia, api)
);
alter table public.uso_apis_diario enable row level security;
drop policy if exists leer on public.uso_apis_diario;
create policy leer on public.uso_apis_diario for select using (public.has_any_role('{admin}'::public.user_role[]));

-- La llaman las edge functions (service role) antes de llamar a la API externa.
create or replace function public.fn_registrar_uso_api(p_api text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_dia date := (now() at time zone 'America/Bogota')::date; v_tope numeric; u record;
begin
  v_tope := public.fn_param_num('tope_diario_' || p_api, 0);
  insert into public.uso_apis_diario (dia, api) values (v_dia, p_api) on conflict (dia, api) do nothing;
  select * into u from public.uso_apis_diario where dia = v_dia and api = p_api for update;
  if v_tope > 0 and u.llamadas >= v_tope then
    update public.uso_apis_diario set rechazadas = rechazadas + 1 where dia = v_dia and api = p_api;
    return jsonb_build_object('permitido', false, 'llamadas', u.llamadas, 'tope', v_tope);
  end if;
  update public.uso_apis_diario set llamadas = llamadas + 1 where dia = v_dia and api = p_api;
  if v_tope > 0 and u.llamadas + 1 >= v_tope * 0.8 and u.aviso_at is null then
    update public.uso_apis_diario set aviso_at = now() where dia = v_dia and api = p_api;
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Uso de APIs cerca del tope',
           format('%s lleva %s de %s llamadas hoy. Al llegar al tope se bloquean hasta mañana.',
                  case p_api when 'anthropic' then 'Anthropic' else 'Google Maps' end, u.llamadas + 1, v_tope),
           '/salud'
    from public.user_roles ur where ur.role = 'admin';
  end if;
  return jsonb_build_object('permitido', true, 'llamadas', u.llamadas + 1, 'tope', v_tope);
end; $$;
revoke execute on function public.fn_registrar_uso_api(text) from public, anon, authenticated;
grant execute on function public.fn_registrar_uso_api(text) to service_role;

-- T.2.2
create table if not exists public.alertas_salud (
  clave text primary key,
  enviada_at timestamptz not null default now()
);
alter table public.alertas_salud enable row level security;

create or replace function public._fn_estado_salud()
returns jsonb language sql stable security definer set search_path = public, cron, net, pg_temp as $$
  select jsonb_build_object(
    'procesos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', j.jobname, 'horario', j.schedule, 'activo', j.active,
        'ultima', (select jsonb_build_object('estado', d.status, 'inicio', d.start_time, 'fin', d.end_time, 'mensaje', left(d.return_message, 300))
                   from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1),
        'fallas_24h', (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed' and d.start_time > now() - interval '24 hours'),
        'corridas_24h', (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '24 hours')
      ) order by j.jobname) from cron.job j), '[]'::jsonb),
    'funciones', jsonb_build_object(
      'respuestas_6h', (select count(*) from net._http_response where created > now() - interval '6 hours'),
      'errores_6h', (select count(*) from net._http_response where created > now() - interval '6 hours' and (status_code >= 400 or error_msg is not null)),
      'ultimos_errores', coalesce((select jsonb_agg(x) from (
          select jsonb_build_object('cuando', created, 'estado', status_code, 'detalle', left(coalesce(error_msg, content::text), 300)) x
          from net._http_response where created > now() - interval '6 hours' and (status_code >= 400 or error_msg is not null)
          order by created desc limit 10) e), '[]'::jsonb)),
    'apis_hoy', coalesce((select jsonb_agg(jsonb_build_object('api', a.api, 'llamadas', coalesce(u.llamadas, 0), 'rechazadas', coalesce(u.rechazadas, 0),
                                   'tope', public.fn_param_num('tope_diario_' || a.api, 0)))
                          from (values ('anthropic'), ('google_maps')) a(api)
                          left join public.uso_apis_diario u on u.api = a.api and u.dia = (now() at time zone 'America/Bogota')::date), '[]'::jsonb),
    'apis_7d', coalesce((select jsonb_agg(jsonb_build_object('dia', dia, 'api', api, 'llamadas', llamadas) order by dia, api)
                         from public.uso_apis_diario where dia > (now() at time zone 'America/Bogota')::date - 7), '[]'::jsonb),
    'errores_cliente_24h', (select count(*) from public.errores_cliente where created_at > now() - interval '24 hours'),
    'errores_cliente', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('cuando', e.created_at, 'ruta', e.ruta, 'mensaje', e.mensaje, 'usuario', coalesce(p.nombre, 'Usuario')) x
        from public.errores_cliente e left join public.perfiles p on p.user_id = e.user_id
        order by e.created_at desc limit 20) z), '[]'::jsonb)
  );
$$;
revoke execute on function public._fn_estado_salud() from public, anon, authenticated;

create or replace function public.fn_salud_sistema()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role('{admin}'::public.user_role[]) then
    raise exception 'Solo administración ve la salud del sistema.' using errcode = '42501';
  end if;
  return public._fn_estado_salud();
end; $$;
revoke execute on function public.fn_salud_sistema() from public, anon;
grant execute on function public.fn_salud_sistema() to authenticated;

-- Revisa cada 30 min y avisa a administración (una vez cada 6 horas por problema).
create or replace function public._fn_revisar_salud()
returns void language plpgsql security definer set search_path = public, cron, net, pg_temp as $$
declare r record; v_errores int;
begin
  for r in
    select j.jobname, d.return_message
    from cron.job j join lateral (select status, return_message from cron.job_run_details d where d.jobid = j.jobid order by start_time desc limit 1) d on true
    where j.active and d.status = 'failed'
  loop
    if not exists (select 1 from public.alertas_salud where clave = 'cron:' || r.jobname and enviada_at > now() - interval '6 hours') then
      insert into public.alertas_salud (clave, enviada_at) values ('cron:' || r.jobname, now())
      on conflict (clave) do update set enviada_at = now();
      insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
      select distinct ur.user_id, 'Falló un proceso automático', format('El proceso "%s" falló: %s', r.jobname, left(coalesce(r.return_message, 'sin detalle'), 200)), '/salud'
      from public.user_roles ur where ur.role = 'admin';
    end if;
  end loop;

  select count(*) into v_errores from net._http_response
  where created > now() - interval '30 minutes' and (status_code >= 500 or error_msg is not null);
  if v_errores > 0 and not exists (select 1 from public.alertas_salud where clave = 'funciones' and enviada_at > now() - interval '6 hours') then
    insert into public.alertas_salud (clave, enviada_at) values ('funciones', now()) on conflict (clave) do update set enviada_at = now();
    insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
    select distinct ur.user_id, 'Fallan las funciones automáticas', format('%s llamada(s) a funciones con error en la última media hora (correo, soportes, facturas o reporte).', v_errores), '/salud'
    from public.user_roles ur where ur.role = 'admin';
  end if;
end; $$;
revoke execute on function public._fn_revisar_salud() from public, anon, authenticated;

-- T.3.4
create or replace function public._fn_limpieza_registros()
returns void language sql security definer set search_path = public, pg_temp as $$
  delete from public.edge_function_calls where called_at < now() - interval '1 hour';
  delete from public.errores_cliente where created_at < now() - interval '90 days';
  delete from public.uso_apis_diario where dia < (now() at time zone 'America/Bogota')::date - 400;
$$;
revoke execute on function public._fn_limpieza_registros() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname in ('limpieza-registros', 'revisar-salud');
select cron.schedule('limpieza-registros', '*/15 * * * *', 'select public._fn_limpieza_registros()');
select cron.schedule('revisar-salud', '*/30 * * * *', 'select public._fn_revisar_salud()');
