-- F2.4.8 · Moto y mensajería externa (hoja MOTO del Excel de tarifas: "TARIFAS MOTO SELECTA TO GO O
-- GARDEN PEQUEÑOS", desde Selecta):
--   Área metropolitana $20.000 · Bello, La Estrella, San Antonio de Prado $25.000 ·
--   Llanogrande, Rionegro, Copacabana, Girardota $110.000 ·
--   otras ubicaciones: cotizar primero con mensajería externa.
-- En el cotizador, la entrega de comida puede ir en camión (calculada), en moto (tarifa de la zona) o
-- por mensajería externa (costo cotizado + tarifa al cliente). Al aprobar, el evento recibe un tramo
-- de moto o de mensajería en lugar del camión de cocina: no se rutea ni se recostea.

create table if not exists public.zonas_moto (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  tarifa numeric not null check (tarifa >= 0),
  municipios text[] not null default '{}',      -- normalizados (minúsculas, sin tildes)
  orden integer not null default 0,
  activo boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.zonas_moto enable row level security;
drop policy if exists leer on public.zonas_moto;
drop policy if exists escribir on public.zonas_moto;
create policy leer on public.zonas_moto for select using (auth.uid() is not null);
create policy escribir on public.zonas_moto for all
  using (public.has_any_role('{admin,logistica}'::public.user_role[]))
  with check (public.has_any_role('{admin,logistica}'::public.user_role[]));

insert into public.zonas_moto (nombre, tarifa, municipios, orden) values
  ('Área metropolitana', 20000, '{medellin,envigado,sabaneta,itagui}', 1),
  ('Bello, La Estrella, San Antonio de Prado', 25000, '{bello,la estrella,san antonio de prado}', 2),
  ('Llanogrande, Rionegro, Copacabana, Girardota', 110000, '{rionegro,llanogrande,copacabana,girardota}', 3)
on conflict (nombre) do nothing;

-- Zona de moto de un lugar por su ciudad y dirección. La más específica gana (San Antonio de Prado
-- es de Medellín pero tiene su propia tarifa). Sin zona = mensajería externa.
create or replace function public.fn_zona_moto(p_ciudad text, p_direccion text)
returns table (id uuid, nombre text, tarifa numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  with t as (select translate(lower(concat_ws(' ', p_direccion, p_ciudad)), 'áéíóúüñ', 'aeiouun') txt)
  select z.id, z.nombre, z.tarifa
  from public.zonas_moto z cross join t, unnest(z.municipios) m
  where z.activo and auth.uid() is not null and t.txt like '%' || m || '%'
  order by length(m) desc, z.orden
  limit 1;
$$;
revoke execute on function public.fn_zona_moto(text, text) from public, anon;
grant execute on function public.fn_zona_moto(text, text) to authenticated;

-- Tramos de moto y mensajería en el evento.
alter table public.evento_tramos drop constraint if exists evento_tramos_tipo_check;
alter table public.evento_tramos add constraint evento_tramos_tipo_check
  check (tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'urgente', 'montaje', 'moto', 'mensajeria'));
drop index if exists public.evento_tramos_auto_uk;
create unique index evento_tramos_auto_uk on public.evento_tramos (evento_id, tipo)
  where tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'moto', 'mensajeria');

do $$
declare d text;
begin
  -- Generador: si el transporte aprobado es moto o mensajería, la comida va así y no en camión.
  d := pg_get_functiondef('public._fn_generar_tramos(uuid)'::regprocedure);
  d := replace(d, 'w record; v_n int := 0; u record;', 'w record; v_n int := 0; u record; v_moto record;');
  d := replace(d, $r$  if v_cavas > 0 then$r$, $r$  select rt.tipo_tramo, rt.tarifa_unitaria * rt.cantidad tarifa, rt.calculo, rt.lugar into v_moto
  from public.evento_requerimiento_transporte rt
  where rt.evento_id = p_evento_id and rt.tipo_tramo in ('moto', 'mensajeria')
  order by rt.created_at limit 1;
  if v_moto.tipo_tramo is not null then
    insert into public.evento_tramos (evento_id, tipo, origen_deposito_id, origen, destino, destino_lat, destino_lng,
                                      ventana_inicio, ventana_fin, ventana_estimada, volumen_m3, peso_kg, embalajes, viajes,
                                      tarifa, costo, costo_detalle, ruta_nota)
    values (p_evento_id, v_moto.tipo_tramo, v_cocina, coalesce(v_cocina_nombre, 'Cocina'), v_destino, lugar.lat, lugar.lng,
            v_inicio - make_interval(secs => (h_coc_antes + h_coc) * 3600), v_inicio - make_interval(secs => h_coc_antes * 3600),
            v_estimada, v_m3_com, v_kg_com, v_cavas, 1, v_moto.tarifa,
            coalesce((v_moto.calculo->>'costo')::numeric, case when v_moto.tipo_tramo = 'moto' then v_moto.tarifa end),
            v_moto.calculo, v_moto.lugar)
    on conflict (evento_id, tipo) where tipo in ('entrega_bodega', 'entrega_cocina', 'recogida', 'moto', 'mensajeria') do update set
      destino = excluded.destino, destino_lat = excluded.destino_lat, destino_lng = excluded.destino_lng,
      tarifa = excluded.tarifa, costo = excluded.costo, costo_detalle = excluded.costo_detalle, ruta_nota = excluded.ruta_nota,
      ventana_inicio = case when evento_tramos.ventana_manual then evento_tramos.ventana_inicio else excluded.ventana_inicio end,
      ventana_fin = case when evento_tramos.ventana_manual then evento_tramos.ventana_fin else excluded.ventana_fin end,
      estado = case when evento_tramos.estado = 'cancelado' then 'pendiente' else evento_tramos.estado end, updated_at = now();
    update public.evento_tramos set estado = 'cancelado', updated_at = now()
    where evento_id = p_evento_id and tipo = 'entrega_cocina' and estado = 'pendiente';
    v_n := v_n + 1;
  end if;
  if v_moto.tipo_tramo is null and v_cavas > 0 then$r$);
  if position('v_moto.tipo_tramo is null and v_cavas > 0' in d) = 0 or position('v_moto record' in d) = 0 then
    raise exception 'No se pudo ajustar _fn_generar_tramos';
  end if;
  execute d;

  -- Moto y mensajería no se rutean ni se recostean: su tarifa viene de la zona o de lo cotizado.
  d := pg_get_functiondef('public.fn_datos_ruteo(uuid)'::regprocedure);
  d := replace(d, $r$t.tipo <> 'montaje'$r$, $r$t.tipo not in ('montaje', 'moto', 'mensajeria')$r$);
  if position('''moto'', ''mensajeria''' in d) = 0 then raise exception 'No se pudo ajustar fn_datos_ruteo'; end if;
  execute d;

  d := pg_get_functiondef('public._fn_costear_tramo(uuid)'::regprocedure);
  d := replace(d, $r$  if not found then return; end if;$r$, $r$  if not found or t.tipo in ('moto', 'mensajeria') then return; end if;$r$);
  if position('''moto'', ''mensajeria''' in d) = 0 then raise exception 'No se pudo ajustar _fn_costear_tramo'; end if;
  execute d;
end $$;

-- La descripción del tramo de moto o mensajería va en costo_detalle (no en ruta_nota, que es el aviso "sin ruta").
do $$ declare d text;
begin
  d := pg_get_functiondef('public._fn_generar_tramos(uuid)'::regprocedure);
  d := replace(d, 'v_moto.calculo, v_moto.lugar)', 'coalesce(v_moto.calculo, ''{}''::jsonb) || jsonb_build_object(''descripcion'', v_moto.lugar), null)');
  if position('''descripcion'', v_moto.lugar' in d) = 0 then raise exception 'No se pudo ajustar la descripción de la moto'; end if;
  execute d;
end $$;
