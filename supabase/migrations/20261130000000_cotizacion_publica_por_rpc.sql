-- Propuesta pública solo con el token, por RPC (backlog F0.1.2, F0.1.3, F0.1.4, F0.1.4b).
--
-- Antes: la llave anónima (que viaja en el JavaScript del sitio) podía leer
-- TODOS los clientes y contactos, la lista de tokens activos y los catálogos
-- con márgenes y tarifas. Ahora el visitante anónimo no lee tablas: llama a
-- fn_cotizacion_publica(token), que devuelve solo lo que muestra la propuesta
-- y solo si el token está activo y no venció.

-- ── 1. Vencimiento de los enlaces (F0.1.4b) ────────────────────────────────
alter table public.cotizacion_share_tokens
  add column if not exists expires_at timestamptz;

-- Los enlaces que ya existen no se cortan de golpe: 30 días desde hoy.
update public.cotizacion_share_tokens
set expires_at = greatest(created_at, now()) + interval '30 days'
where expires_at is null;

alter table public.cotizacion_share_tokens
  alter column expires_at set default (now() + interval '30 days'),
  alter column expires_at set not null;

-- ── 2. RPC pública ─────────────────────────────────────────────────────────
create or replace function public.fn_cotizacion_publica(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_tok record;
  v_cot_id uuid;
begin
  select cotizacion_id, is_active, expires_at into v_tok
  from public.cotizacion_share_tokens
  where token = p_token;

  if not found or not v_tok.is_active then
    return jsonb_build_object('estado', 'no_existe');
  end if;
  if v_tok.expires_at < now() then
    return jsonb_build_object('estado', 'vencido');
  end if;
  v_cot_id := v_tok.cotizacion_id;

  return jsonb_build_object(
    'estado', 'ok',
    'cotizacion', (
      select jsonb_build_object(
        'id', c.id, 'nombre_cotizacion', c.nombre_cotizacion,
        'numero_invitados', c.numero_invitados, 'fecha_evento_estimada', c.fecha_evento_estimada,
        'hora_inicio', c.hora_inicio, 'hora_fin', c.hora_fin,
        'hora_montaje_inicio', c.hora_montaje_inicio, 'hora_montaje_fin', c.hora_montaje_fin,
        'comercial_encargado', c.comercial_encargado, 'total_cotizado', c.total_cotizado,
        'estado', c.estado, 'created_at', c.created_at,
        -- Del cliente solo el nombre: es lo único que muestra la propuesta.
        'cliente', case when cl.id is null then null else jsonb_build_object('nombre', cl.nombre) end
      )
      from public.cotizaciones c
      left join public.clientes cl on cl.id = c.cliente_id
      where c.id = v_cot_id
    ),
    'lugares', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'nombre', l.nombre, 'direccion', l.direccion, 'ciudad', l.ciudad,
        'capacidad_estimada', l.capacidad_estimada, 'precio_referencia', l.precio_referencia,
        'notas', l.notas, 'es_seleccionado', l.es_seleccionado, 'orden', l.orden
      ) order by l.orden)
      from public.cotizacion_lugares l where l.cotizacion_id = v_cot_id
    ), '[]'::jsonb),
    'versiones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'cotizacion_id', v.cotizacion_id, 'nombre_opcion', v.nombre_opcion,
        'version_index', v.version_index, 'total', v.total, 'total_override', v.total_override,
        'estado', v.estado, 'is_definitiva', v.is_definitiva,
        'items', jsonb_build_object(
          'platos', coalesce((
            select jsonb_agg(jsonb_build_object(
              'plato_id', p.plato_id, 'nombre', coalesce(pc.nombre, 'Plato sin nombre'),
              'precio_unitario', p.precio_unitario, 'cantidad', p.cantidad))
            from public.cotizacion_platos p left join public.platos_catalogo pc on pc.id = p.plato_id
            where p.cotizacion_version_id = v.id), '[]'::jsonb),
          'transportes', coalesce((
            select jsonb_agg(jsonb_build_object(
              'transporte_id', t.transporte_id, 'lugar', coalesce(tt.lugar, 'Lugar sin especificar'),
              'tarifa_unitaria', t.tarifa_unitaria, 'cantidad', t.cantidad))
            from public.cotizacion_transporte_items t left join public.transporte_tarifas tt on tt.id = t.transporte_id
            where t.cotizacion_version_id = v.id), '[]'::jsonb),
          'personal', coalesce((
            select jsonb_agg(jsonb_build_object(
              'personal_costo_id', pe.personal_costo_id, 'rol', coalesce(pcc.rol, 'Rol sin especificar'),
              'modalidad_cobro', pcc.modalidad_cobro,
              'tarifa_estimada_por_persona', pe.tarifa_estimada_por_persona,
              'cantidad', pe.cantidad, 'horas', pe.horas))
            from public.cotizacion_personal_items pe left join public.personal_costos_catalogo pcc on pcc.id = pe.personal_costo_id
            where pe.cotizacion_version_id = v.id), '[]'::jsonb),
          'menaje', coalesce((
            select jsonb_agg(jsonb_build_object(
              'menaje_id', m.menaje_id, 'nombre', coalesce(mc.nombre, 'Menaje sin nombre'),
              'precio_alquiler', m.precio_alquiler, 'cantidad', m.cantidad))
            from public.cotizacion_menaje_items m left join public.menaje_catalogo mc on mc.id = m.menaje_id
            where m.cotizacion_version_id = v.id), '[]'::jsonb)
        )
      ) order by v.version_index)
      from public.cotizacion_versiones v where v.cotizacion_id = v_cot_id
    ), '[]'::jsonb)
  );
end;
$function$;

revoke execute on function public.fn_cotizacion_publica(text) from public;
grant execute on function public.fn_cotizacion_publica(text) to anon, authenticated;

-- ── 3. El anónimo ya no lee tablas (F0.1.2, F0.1.3, F0.1.4) ────────────────
drop policy if exists "Anon read contactos shared"      on public.cliente_contactos;
drop policy if exists "Anon read clientes shared"       on public.clientes;
drop policy if exists "Anon read shared lugares"        on public.cotizacion_lugares;
drop policy if exists "Anon read shared menaje"         on public.cotizacion_menaje_items;
drop policy if exists "Anon read shared personal"       on public.cotizacion_personal_items;
drop policy if exists "Anon read shared platos"         on public.cotizacion_platos;
drop policy if exists "Anon read active share tokens"   on public.cotizacion_share_tokens;
drop policy if exists "Anon read shared transporte"     on public.cotizacion_transporte_items;
drop policy if exists "Anon read shared versiones"      on public.cotizacion_versiones;
drop policy if exists "Anon read shared cotizaciones"   on public.cotizaciones;
drop policy if exists "Anon read menaje catalogo"       on public.menaje_catalogo;
drop policy if exists "Anon read personal costos"       on public.personal_costos_catalogo;
drop policy if exists "Anon read platos catalogo"       on public.platos_catalogo;
drop policy if exists "Anon read transporte tarifas"    on public.transporte_tarifas;
