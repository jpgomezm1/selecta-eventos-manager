-- Cobranza automática (F1.6.1), modo borrador (F1.6.2), compromisos de pago
-- (F1.6.3, parte de la pausa) y pausar cobro con aprobación (F1.6.4).
-- Arranca en BORRADOR: nada sale a un cliente hasta que alguien lo apruebe en
-- la bandeja o JP active cobranza_automatica = 1.

insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select 'cobranza_automatica', '0'::jsonb, 'global', 'Cartera',
       'Los correos de cobro salen solos (1) o quedan en borrador para revisión (0)', '1 = automático · 0 = borrador', '0'::jsonb
where not exists (select 1 from public.parametros where clave = 'cobranza_automatica' and alcance = 'global');

create table if not exists public.cobranza_plantillas (
  id uuid primary key default gen_random_uuid(),
  empresa_emisora_id uuid references public.empresas_emisoras(id) on delete cascade,  -- null = todas
  paso int not null,                 -- días respecto al vencimiento (−5, 1, 8, 15, 30)
  asunto text not null,
  cuerpo text not null,
  copia_aprobadoras boolean not null default false,
  activo boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index if not exists cobranza_plantillas_paso on public.cobranza_plantillas (coalesce(empresa_emisora_id, '00000000-0000-0000-0000-000000000000'::uuid), paso);
alter table public.cobranza_plantillas enable row level security;
drop policy if exists leer on public.cobranza_plantillas;
create policy leer on public.cobranza_plantillas for select to authenticated using (public.has_any_role('{admin,finanzas}'::public.user_role[]));
drop policy if exists editar on public.cobranza_plantillas;
create policy editar on public.cobranza_plantillas for update to authenticated
  using (public.has_any_role('{admin,finanzas}'::public.user_role[])) with check (public.has_any_role('{admin,finanzas}'::public.user_role[]));

insert into public.cobranza_plantillas (paso, asunto, cuerpo, copia_aprobadoras)
select * from (values
  (-5, 'Recordatorio: factura {numero} vence el {vencimiento}',
   E'Hola {cliente},\n\nTe recordamos que la factura {numero} de {empresa}, por {saldo}, vence el {vencimiento}.\n\nSi ya realizaste el pago, por favor responde este correo con el soporte.\n\nGracias,\n{empresa}', false),
  (1, 'Factura {numero} vencida',
   E'Hola {cliente},\n\nLa factura {numero} de {empresa} venció ayer ({vencimiento}) y tiene un saldo de {saldo}.\n\nTe agradecemos programar el pago y enviarnos el soporte respondiendo este correo.\n\nGracias,\n{empresa}', false),
  (8, 'Segundo aviso: factura {numero} con {dias_mora} días de mora',
   E'Hola {cliente},\n\nLa factura {numero} por {saldo} lleva {dias_mora} días vencida. ¿Nos confirmas la fecha de pago?\n\nGracias,\n{empresa}', false),
  (15, 'Tercer aviso: factura {numero} pendiente',
   E'Hola {cliente},\n\nSeguimos sin registrar el pago de la factura {numero} ({saldo}, vencida el {vencimiento}). Te pedimos regularizarla esta semana o contarnos si hay alguna novedad.\n\nGracias,\n{empresa}', false),
  (30, 'Aviso final: factura {numero} con más de 30 días de mora',
   E'Hola {cliente},\n\nLa factura {numero} por {saldo} tiene {dias_mora} días de mora. Necesitamos acordar el pago a la mayor brevedad; en copia está nuestra área administrativa.\n\nQuedamos atentos,\n{empresa}', true)
) v(paso, asunto, cuerpo, copia)
where not exists (select 1 from public.cobranza_plantillas);

create table if not exists public.cobranza_correos (
  id uuid primary key default gen_random_uuid(),
  factura_id uuid not null references public.facturas_venta(id) on delete cascade,
  paso int not null,
  para text,
  cc text[] not null default '{}',
  asunto text not null,
  cuerpo text not null,
  estado text not null default 'borrador'
    check (estado in ('borrador', 'sin_correo', 'aprobado', 'enviado', 'descartado', 'error')),
  error text,
  message_id text,
  thread_id text,
  aprobado_por uuid references auth.users(id) on delete set null,
  enviado_at timestamptz,
  created_at timestamptz not null default now(),
  unique (factura_id, paso)
);
alter table public.cobranza_correos enable row level security;
drop policy if exists leer on public.cobranza_correos;
create policy leer on public.cobranza_correos for select to authenticated using (public.has_any_role('{admin,finanzas}'::public.user_role[]));

create table if not exists public.cobranza_pausas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references public.clientes(id) on delete cascade,
  factura_id uuid references public.facturas_venta(id) on delete cascade,
  hasta date,                 -- null = hasta que se levante
  motivo text not null,
  origen text not null check (origen in ('aprobacion', 'compromiso')),
  activa boolean not null default true,
  creada_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (cliente_id is not null or factura_id is not null)
);
alter table public.cobranza_pausas enable row level security;
drop policy if exists leer on public.cobranza_pausas;
create policy leer on public.cobranza_pausas for select to authenticated using (public.has_any_role('{admin,finanzas,comercial}'::public.user_role[]));

create or replace function public.fn_cobranza_pausada(p_factura_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.cobranza_pausas p
    join public.facturas_venta f on f.id = p_factura_id
    where p.activa and (p.hasta is null or p.hasta >= current_date)
      and (p.factura_id = f.id or p.cliente_id = f.cliente_id)
  );
$$;

-- Texto de la plantilla con los datos de la factura.
create or replace function public.fn_render_cobranza(p_texto text, p_factura_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select replace(replace(replace(replace(replace(replace(p_texto,
           '{cliente}', coalesce(v.cliente_nombre, 'cliente')),
           '{numero}', v.numero),
           '{saldo}', '$' || replace(to_char(round(v.saldo), 'FM999,999,999,999'), ',', '.')),
           '{vencimiento}', to_char(v.fecha_vencimiento, 'DD/MM/YYYY')),
           '{empresa}', v.emisora),
           '{dias_mora}', v.dias_mora::text)
  from public.v_cartera_facturas v where v.id = p_factura_id;
$$;

-- Job diario: por factura con saldo, la carta del paso en que está (no las atrasadas).
create or replace function public.fn_generar_cobranza()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  pl record;
  v_auto boolean := coalesce((public.get_parametro('cobranza_automatica'))::numeric, 0) = 1;
  v_para text;
  v_cc text[];
  n int := 0;
begin
  for r in
    select v.id, v.empresa_emisora_id, v.cliente_id, (current_date - v.fecha_vencimiento) as dias, v.comercial_id
    from public.v_cartera_facturas v
    where not v.anulada and v.saldo > 0.5
  loop
    if public.fn_cobranza_pausada(r.id) then continue; end if;
    -- plantilla del paso vigente (la de la emisora gana sobre la general)
    select * into pl from public.cobranza_plantillas p
    where p.activo and p.paso <= r.dias and (p.empresa_emisora_id = r.empresa_emisora_id or p.empresa_emisora_id is null)
    order by p.paso desc, (p.empresa_emisora_id is null) asc
    limit 1;
    if pl.id is null then continue; end if;
    if exists (select 1 from public.cobranza_correos c where c.factura_id = r.id and c.paso >= pl.paso) then continue; end if;

    select nullif(trim(coalesce(nullif(cl.correo, ''), (select cc.correo from public.cliente_contactos cc
                                                         where cc.cliente_id = cl.id and coalesce(cc.correo, '') <> ''
                                                         order by cc.es_principal desc, cc.created_at limit 1))), '')
      into v_para
    from public.clientes cl where cl.id = r.cliente_id;

    select coalesce(array_agg(distinct e), '{}') into v_cc from (
      select au.email as e from auth.users au where au.id = r.comercial_id
      union
      select au.email from public.user_permisos up join auth.users au on au.id = up.user_id
      where pl.copia_aprobadoras and up.permiso = 'aprobador'
    ) x where e is not null;

    insert into public.cobranza_correos (factura_id, paso, para, cc, asunto, cuerpo, estado)
    values (r.id, pl.paso, v_para, v_cc,
            public.fn_render_cobranza(pl.asunto, r.id), public.fn_render_cobranza(pl.cuerpo, r.id),
            case when v_para is null then 'sin_correo' when v_auto then 'aprobado' else 'borrador' end)
    on conflict (factura_id, paso) do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.fn_generar_cobranza() from public, anon, authenticated;
do $$ begin perform cron.unschedule('generar-cobranza'); exception when others then null; end $$;
select cron.schedule('generar-cobranza', '0 12 * * *', 'select public.fn_generar_cobranza()');

-- Bandeja (F1.6.2): aprobar (sale en la próxima corrida), editar, descartar.
create or replace function public.fn_revisar_cobranza(p_id uuid, p_accion text, p_para text default null, p_asunto text default null, p_cuerpo text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare c record;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas revisa la cobranza.' using errcode = '42501';
  end if;
  select * into c from public.cobranza_correos where id = p_id for update;
  if not found or c.estado not in ('borrador', 'sin_correo', 'error') then
    raise exception 'Ese correo ya no está pendiente de revisión.' using errcode = '22023';
  end if;
  if p_accion = 'descartar' then
    update public.cobranza_correos set estado = 'descartado', aprobado_por = auth.uid() where id = p_id;
  elsif p_accion = 'aprobar' then
    if coalesce(trim(coalesce(p_para, c.para)), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'Falta un correo válido del cliente.' using errcode = '22023';
    end if;
    update public.cobranza_correos set
      para = trim(coalesce(p_para, para)),
      asunto = coalesce(nullif(trim(p_asunto), ''), asunto),
      cuerpo = coalesce(nullif(p_cuerpo, ''), cuerpo),
      estado = 'aprobado', error = null, aprobado_por = auth.uid()
    where id = p_id;
  else
    raise exception 'Acción inválida.' using errcode = '22023';
  end if;
end;
$$;
revoke execute on function public.fn_revisar_cobranza(uuid, text, text, text, text) from public, anon;
grant execute on function public.fn_revisar_cobranza(uuid, text, text, text, text) to authenticated;

-- La edge function enviar-cobranza marca el resultado (service role).
create or replace function public.fn_marcar_envio_cobranza(p_id uuid, p_ok boolean, p_message_id text, p_thread_id text, p_error text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.cobranza_correos set
    estado = case when p_ok then 'enviado' else 'error' end,
    message_id = p_message_id, thread_id = p_thread_id, error = p_error,
    enviado_at = case when p_ok then now() end
  where id = p_id;
$$;
revoke execute on function public.fn_marcar_envio_cobranza(uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.fn_marcar_envio_cobranza(uuid, boolean, text, text, text) to service_role;

-- Compromiso de pago (F1.6.3): pausa la factura hasta la fecha, sin aprobación.
create or replace function public.fn_registrar_compromiso_pago(p_factura_id uuid, p_fecha date, p_nota text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,finanzas,comercial}'::public.user_role[]) then
    raise exception 'Solo finanzas o comercial registran compromisos de pago.' using errcode = '42501';
  end if;
  if p_fecha is null or p_fecha < current_date then raise exception 'La fecha del compromiso tiene que ser hoy o después.' using errcode = '22023'; end if;
  if p_fecha > current_date + 60 then raise exception 'Un compromiso a más de 60 días necesita una pausa aprobada.' using errcode = '22023'; end if;
  insert into public.cobranza_pausas (factura_id, hasta, motivo, origen)
  values (p_factura_id, p_fecha, coalesce(nullif(trim(p_nota), ''), 'Compromiso de pago'), 'compromiso');
end;
$$;
revoke execute on function public.fn_registrar_compromiso_pago(uuid, date, text) from public, anon;
grant execute on function public.fn_registrar_compromiso_pago(uuid, date, text) to authenticated;

-- Pausar cobro con aprobación (F1.6.4).
create or replace function public.fn_solicitar_pausa_cobranza(p_cliente_id uuid, p_factura_id uuid, p_hasta date, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_nombre text;
begin
  if not public.has_any_role('{admin,finanzas,comercial}'::public.user_role[]) then
    raise exception 'Solo finanzas o comercial piden pausar el cobro.' using errcode = '42501';
  end if;
  if p_cliente_id is null and p_factura_id is null then raise exception 'Elige el cliente o la factura.' using errcode = '22023'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Escribe el motivo de la pausa.' using errcode = '22023'; end if;
  select coalesce((select 'Factura ' || numero from public.facturas_venta where id = p_factura_id),
                  (select 'Cliente ' || nombre from public.clientes where id = p_cliente_id)) into v_nombre;
  return public.fn_solicitar_aprobacion('pausar_cobranza', case when p_factura_id is not null then 'factura' else 'cliente' end,
            coalesce(p_factura_id, p_cliente_id), trim(p_motivo),
            jsonb_build_object('cliente_id', p_cliente_id, 'factura_id', p_factura_id, 'hasta', p_hasta),
            jsonb_build_object('pausa', v_nombre, 'hasta', coalesce(to_char(p_hasta, 'DD/MM/YYYY'), 'sin fecha')));
end;
$$;
revoke execute on function public.fn_solicitar_pausa_cobranza(uuid, uuid, date, text) from public, anon;
grant execute on function public.fn_solicitar_pausa_cobranza(uuid, uuid, date, text) to authenticated;

do $mig$
declare
  v_def text;
  v_ancla text := E'  if a.solicitado_por is not null then';
begin
  select pg_get_functiondef('public.fn_resolver_aprobacion(uuid,text,text)'::regprocedure) into v_def;
  if position('cobranza_pausas' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then raise exception 'No se encontró el punto de inserción en fn_resolver_aprobacion'; end if;
  execute replace(v_def, v_ancla,
    E'  if p_decision = ''aprobada'' and a.tipo = ''pausar_cobranza'' then\n'
    || E'    insert into public.cobranza_pausas (cliente_id, factura_id, hasta, motivo, origen, creada_por)\n'
    || E'    values (nullif(a.payload->>''cliente_id'', '''')::uuid, nullif(a.payload->>''factura_id'', '''')::uuid,\n'
    || E'            nullif(a.payload->>''hasta'', '''')::date, a.motivo, ''aprobacion'', a.solicitado_por);\n'
    || E'  end if;\n\n' || v_ancla);
end
$mig$;

create or replace function public.fn_levantar_pausa_cobranza(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas levanta una pausa.' using errcode = '42501';
  end if;
  update public.cobranza_pausas set activa = false where id = p_id;
end;
$$;
revoke execute on function public.fn_levantar_pausa_cobranza(uuid) from public, anon;
grant execute on function public.fn_levantar_pausa_cobranza(uuid) to authenticated;

-- Envío: cron cada 10 min dispara la edge function enviar-cobranza.
create or replace function public.fn_disparar_envio_cobranza()
returns void
language plpgsql
security definer
set search_path = public, extensions, vault, pg_temp
as $$
declare v_key text;
begin
  if not exists (select 1 from public.cobranza_correos where estado = 'aprobado') then return; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null or v_key = 'PENDIENTE' then return; end if;
  perform net.http_post(
    url := 'https://xvvbxyjcieckbbdcuoge.supabase.co/functions/v1/enviar-cobranza',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end;
$$;
revoke execute on function public.fn_disparar_envio_cobranza() from public, anon, authenticated;
do $$ begin perform cron.unschedule('enviar-cobranza'); exception when others then null; end $$;
select cron.schedule('enviar-cobranza', '7-59/10 * * * *', 'select public.fn_disparar_envio_cobranza()');

-- Revisar facturas ahora (botón de la bandeja), sin esperar al cron.
create or replace function public.fn_generar_cobranza_manual()
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo finanzas genera la cobranza.' using errcode = '42501';
  end if;
  return public.fn_generar_cobranza();
end;
$$;
revoke execute on function public.fn_generar_cobranza_manual() from public, anon;
grant execute on function public.fn_generar_cobranza_manual() to authenticated;

-- cobranza_pausas con FK a clientes y a facturas_venta haría de puente entre las
-- dos para PostgREST (embeds ambiguos). El cliente lo valida la función.
alter table public.cobranza_pausas drop constraint if exists cobranza_pausas_cliente_id_fkey;
