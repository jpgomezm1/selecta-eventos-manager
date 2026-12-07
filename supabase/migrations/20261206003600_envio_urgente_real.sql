-- B7 · Envío urgente como movimiento real.
-- Antes "Marcar enviado" solo cambiaba el estado: lo enviado no quedaba en la reserva, ni en lo despachado, ni en
-- lo que debía volver, no se le cobraba al cliente y el viaje no entraba al costo si el evento ya tenía rutas.
-- Ahora bodega despacha el envío con una remisión complementaria firmada (`fn_despachar_envio_urgente`):
--   · suma lo enviado a la reserva (la validación de disponibilidad aplica) y crea la salida de menaje;
--   · la remisión complementaria no tiene solicitud propia: su contenido se cuenta al regreso junto con la
--     remisión principal del evento (`fn_regreso_esperado`), porque vuelve en la misma recogida;
--   · si se cobra (por defecto, cuando lo pidió el cliente) crea cargos adicionales: alquiler de cada pieza al
--     precio del catálogo y el transporte urgente a la tarifa del tramo;
--   · el tramo urgente toma la ruta del tramo de entrega de bodega (mismo origen y destino) para poder costearse,
--     y su costo entra al del evento aunque el evento ya tenga rutas.

alter table public.bodega_remisiones alter column solicitud_id drop not null;
alter table public.bodega_remisiones add column if not exists envio_urgente_id uuid unique references public.bodega_envios_urgentes(id) on delete set null;
alter table public.bodega_envios_urgentes add column if not exists remision_envio_id uuid references public.bodega_remisiones(id) on delete set null;
alter table public.bodega_envios_urgentes add column if not exists cobrado boolean;

-- Lo que vuelve: la remisión principal espera también lo de las complementarias (envíos urgentes) del evento.
create or replace function public.fn_regreso_esperado(p_remision_id uuid)
returns table(menaje_id uuid, cantidad integer) language sql stable security definer set search_path = public, pg_temp as $$
  with rem as (
    select br.evento_id,
           br.id = (select b2.id from public.bodega_remisiones b2 where b2.evento_id = br.evento_id and b2.envio_urgente_id is null
                    order by b2.created_at, b2.id limit 1) as principal
    from public.bodega_remisiones br where br.id = p_remision_id
  ),
  base as (
    select ri.menaje_id, sum(ri.cantidad)::int as c
    from public.bodega_remision_items ri join public.bodega_remisiones br on br.id = ri.remision_id cross join rem
    where ri.remision_id = p_remision_id
       or (rem.principal and br.evento_id = rem.evento_id and br.envio_urgente_id is not null)
    group by 1
  ),
  ajuste as (
    select t.menaje_id, sum(case when t.hacia_evento_id = rem.evento_id then t.cantidad else -t.cantidad end)::int as c
    from public.menaje_traslados t cross join rem
    where rem.principal and (t.hacia_evento_id = rem.evento_id or t.desde_evento_id = rem.evento_id)
    group by 1
  )
  select coalesce(b.menaje_id, a.menaje_id), greatest(coalesce(b.c, 0) + coalesce(a.c, 0), 0)::int
  from base b full join ajuste a on a.menaje_id = b.menaje_id;
$$;

-- Las complementarias no se cuentan por separado.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_conteos_pendientes'::regproc);
  n := replace(d, $q$  where public.fn_puede_contar(r.id)$q$, $q$  where public.fn_puede_contar(r.id) and r.envio_urgente_id is null$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_conteos_pendientes'; end if;
  execute n;

  -- Costo: el tramo urgente que no quedó en ninguna ruta entra al costo del evento.
  d := pg_get_functiondef('public._fn_costo_transporte_core'::regproc);
  n := replace(d, $q$    where evento_id = p_evento_id and estado <> 'cancelado' and tipo in ('moto', 'mensajeria')$q$,
$q$    where evento_id = p_evento_id and estado <> 'cancelado'
      and (tipo in ('moto', 'mensajeria')
           or (tipo = 'urgente' and not exists (select 1 from public.ruta_costo_eventos rc where rc.tramo_id = evento_tramos.id)))$q$);
  if n = d then raise exception 'No se aplicó el cambio en _fn_costo_transporte_core'; end if;
  execute n;

  -- El tramo urgente toma la ruta del tramo de entrega de bodega para poder costearse.
  d := pg_get_functiondef('public._fn_generar_tramos'::regproc);
  n := replace(d, $q$  perform public._fn_costear_tramo(x.id) from public.evento_tramos x where x.evento_id = p_evento_id;$q$,
$q$  update public.evento_tramos ut
     set km = b.km, km_cargado = b.km_cargado, km_vacio = b.km_vacio, minutos_conduccion = b.minutos_conduccion,
         polilineas = b.polilineas, peajes_valor = b.peajes_valor, peajes_detalle = b.peajes_detalle,
         ruta_firma = b.ruta_firma, ruta_at = b.ruta_at, embalajes = greatest(ut.embalajes, 1)
    from public.evento_tramos b
   where ut.evento_id = p_evento_id and ut.tipo = 'urgente' and ut.km is null and ut.estado <> 'cancelado'
     and b.evento_id = p_evento_id and b.tipo = 'entrega_bodega' and b.km is not null and b.ruta_nota is null;
  perform public._fn_costear_tramo(x.id) from public.evento_tramos x where x.evento_id = p_evento_id;$q$);
  if n = d then raise exception 'No se aplicó el cambio en _fn_generar_tramos'; end if;
  execute n;
end $$;

create or replace function public.fn_despachar_envio_urgente(
  p_id uuid, p_items jsonb, p_entrega_nombre text, p_recibe_nombre text, p_recibe_documento text, p_placa text,
  p_firma_entrega text, p_firma_recibe text, p_observaciones text default null, p_cobrar boolean default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u record; e record; v_res uuid; v_mov uuid; v_rem uuid; v_num text; it record; v_cobrar boolean; v_tarifa numeric; v_n int := 0;
begin
  if not public.has_any_role('{admin,bodega,logistica}'::public.user_role[]) then
    raise exception 'Solo bodega o logística despachan un envío urgente.' using errcode = '42501';
  end if;
  select * into u from public.bodega_envios_urgentes where id = p_id for update;
  if not found then raise exception 'El envío no existe.' using errcode = '22023'; end if;
  if u.estado <> 'pendiente' then raise exception 'El envío ya fue atendido.' using errcode = '22023'; end if;
  if coalesce(trim(p_recibe_nombre), '') = '' or coalesce(trim(p_entrega_nombre), '') = '' then
    raise exception 'Faltan los nombres de quien entrega y quien recibe.' using errcode = '22023';
  end if;
  if coalesce(p_firma_entrega, '') = '' or coalesce(p_firma_recibe, '') = '' then
    raise exception 'La remisión necesita las dos firmas.' using errcode = '22023';
  end if;
  select id, nombre_evento, fecha_evento into e from public.eventos where id = u.evento_id;

  -- Lo que sale: lo que escribió bodega, o lo pedido si no escribió nada.
  create temp table if not exists _envio (menaje_id uuid, pedida int, cantidad int, nombre text, precio numeric) on commit drop;
  truncate _envio;
  insert into _envio
  select (x->>'menaje_id')::uuid, coalesce((x->>'cantidad')::int, 0),
         greatest(coalesce((select (i->>'cantidad')::int from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
                            where (i->>'menaje_id') = (x->>'menaje_id') and nullif(i->>'cantidad', '') is not null limit 1),
                           (x->>'cantidad')::int), 0),
         m.nombre, coalesce(m.precio_alquiler, 0)
  from jsonb_array_elements(u.items) x join public.menaje_catalogo m on m.id = (x->>'menaje_id')::uuid;
  if not exists (select 1 from _envio where cantidad > 0) then raise exception 'No sale nada: indica al menos una cantidad.' using errcode = '22023'; end if;

  -- Reserva: lo enviado también ocupa el menaje en esas fechas.
  select id into v_res from public.menaje_reservas where evento_id = u.evento_id and estado in ('borrador', 'confirmado') order by created_at limit 1;
  if v_res is null then
    insert into public.menaje_reservas (evento_id, fecha_inicio, fecha_fin, estado, notas)
    values (u.evento_id, e.fecha_evento, e.fecha_evento, 'confirmado', 'Creada por un envío urgente') returning id into v_res;
  end if;
  for it in select * from _envio where cantidad > 0 loop
    if exists (select 1 from public.menaje_reserva_items where reserva_id = v_res and menaje_id = it.menaje_id) then
      update public.menaje_reserva_items set cantidad = cantidad + it.cantidad
      where id = (select id from public.menaje_reserva_items where reserva_id = v_res and menaje_id = it.menaje_id limit 1);
    else
      insert into public.menaje_reserva_items (reserva_id, menaje_id, cantidad) values (v_res, it.menaje_id, it.cantidad);
    end if;
  end loop;

  insert into public.menaje_movimientos (tipo, estado, evento_id, reserva_id, fecha, notas)
  values ('salida', 'confirmado', u.evento_id, v_res, current_date, 'Envío urgente')
  returning id into v_mov;
  insert into public.menaje_mov_items (movimiento_id, menaje_id, cantidad, merma, nota)
  select v_mov, menaje_id, cantidad, 0, 'Envío urgente' from _envio where cantidad > 0;

  insert into public.bodega_remisiones (solicitud_id, evento_id, movimiento_id, envio_urgente_id, entrega_nombre, recibe_nombre,
                                        recibe_documento, placa, firma_entrega, firma_recibe, observaciones)
  values (null, u.evento_id, v_mov, u.id, trim(p_entrega_nombre), trim(p_recibe_nombre), coalesce(nullif(trim(p_recibe_documento), ''), '—'),
          nullif(upper(trim(coalesce(p_placa, ''))), ''), p_firma_entrega, p_firma_recibe,
          concat_ws(' · ', 'Envío urgente (' || replace(u.causa, '_', ' ') || ')', nullif(trim(coalesce(p_observaciones, '')), '')))
  returning id, numero into v_rem, v_num;
  insert into public.bodega_remision_items (remision_id, menaje_id, cantidad_pedida, cantidad, nota)
  select v_rem, menaje_id, pedida, cantidad, case when cantidad < pedida then 'Salió menos de lo pedido' end from _envio;

  -- Tramo: se crea si no existía, queda realizado y con su costo.
  perform public._fn_generar_tramos(u.evento_id);
  update public.evento_tramos set estado = 'realizado', updated_at = now() where envio_urgente_id = u.id and estado = 'pendiente';
  select tarifa into v_tarifa from public.evento_tramos where envio_urgente_id = u.id limit 1;

  -- Cobro: por defecto solo si lo pidió el cliente.
  v_cobrar := coalesce(p_cobrar, u.causa = 'pedido_cliente');
  if v_cobrar then
    insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas, registrado_por)
    select u.evento_id, 'menaje', nombre || ' (envío urgente)', cantidad, precio, 'Remisión ' || v_num, auth.uid()
    from _envio where cantidad > 0 and precio > 0;
    get diagnostics v_n = row_count;
    if coalesce(v_tarifa, 0) > 0 then
      insert into public.evento_cargos_adicionales (evento_id, tipo, concepto, cantidad, precio_unitario, notas, registrado_por)
      values (u.evento_id, 'libre', 'Transporte de envío urgente', 1, v_tarifa, 'Remisión ' || v_num, auth.uid());
      v_n := v_n + 1;
    end if;
  end if;

  update public.bodega_envios_urgentes set estado = 'enviado', atendido_por = auth.uid(), atendido_at = now(),
         remision_envio_id = v_rem, cobrado = v_cobrar
  where id = u.id;
  return jsonb_build_object('id', v_rem, 'numero', v_num, 'cargos', v_n, 'transporte', v_tarifa);
end;
$$;
revoke execute on function public.fn_despachar_envio_urgente(uuid, jsonb, text, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.fn_despachar_envio_urgente(uuid, jsonb, text, text, text, text, text, text, text, boolean) to authenticated;
