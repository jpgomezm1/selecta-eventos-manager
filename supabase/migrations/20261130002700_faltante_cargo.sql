-- Faltante → cargo propuesto (F1.3.10). La prefactura ya cobra lo roto y lo
-- perdido al costo de reposición (desde la devolución que registra el conteo en
-- bodega). Aquí: la evidencia de los conteos junto a cada pérdida, y "no
-- cobrar" con aprobación (tipo no_cobrar_faltante). Mientras está pendiente se
-- sigue cobrando; aprobada, sale del total.

create table if not exists public.menaje_exoneraciones (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete cascade,
  menaje_id uuid not null,  -- sin FK a propósito: no hacer de puente eventos ↔ catálogo para PostgREST
  cantidad int not null check (cantidad > 0),
  valor numeric not null default 0,
  motivo text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  aprobacion_id uuid,
  solicitado_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists menaje_exoneraciones_vigente
  on public.menaje_exoneraciones (evento_id, menaje_id) where estado in ('pendiente', 'aprobada');
alter table public.menaje_exoneraciones enable row level security;
drop policy if exists leer on public.menaje_exoneraciones;
create policy leer on public.menaje_exoneraciones for select to authenticated
  using (public.has_any_role('{admin,comercial,finanzas,bodega}'::public.user_role[]));

-- Finanzas cierra el evento: ve la evidencia de los conteos.
drop policy if exists leer on public.bodega_conteos;
create policy leer on public.bodega_conteos for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,finanzas,logistica,conductor}'::public.user_role[]) or contado_por = auth.uid());
drop policy if exists leer on public.bodega_conteo_items;
create policy leer on public.bodega_conteo_items for select to authenticated
  using (exists (select 1 from public.bodega_conteos c where c.id = conteo_id
                 and (public.has_any_role('{admin,bodega,comercial,finanzas,logistica,conductor}'::public.user_role[]) or c.contado_por = auth.uid())));
drop policy if exists leer on public.bodega_remisiones;
create policy leer on public.bodega_remisiones for select to authenticated
  using (public.has_any_role('{admin,bodega,comercial,finanzas,logistica,conductor}'::public.user_role[]));

create or replace function public.fn_solicitar_no_cobrar(p_evento_id uuid, p_menaje_id uuid, p_cantidad int, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_perdido int;
  v_costo numeric;
  v_nombre text;
  v_evento text;
  v_ex uuid;
  v_ap uuid;
begin
  if not public.has_any_role('{admin,comercial}'::public.user_role[]) then
    raise exception 'Solo comercial o administración piden no cobrar un faltante.' using errcode = '42501';
  end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Escribe por qué no se cobra.' using errcode = '22023';
  end if;
  if exists (select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada) then
    raise exception 'El evento ya está facturado.' using errcode = '22023';
  end if;
  select coalesce(sum(coalesce(mi.merma, 0) + coalesce(mi.faltante, 0)), 0)::int into v_perdido
  from public.menaje_movimientos mm join public.menaje_mov_items mi on mi.movimiento_id = mm.id
  where mm.evento_id = p_evento_id and mm.tipo = 'ingreso' and mm.estado = 'confirmado' and mi.menaje_id = p_menaje_id;
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > v_perdido then
    raise exception 'La cantidad tiene que estar entre 1 y % (lo perdido).', v_perdido using errcode = '22023';
  end if;
  select nombre, coalesce(costo_reposicion, 0) into v_nombre, v_costo from public.menaje_catalogo where id = p_menaje_id;
  select nombre_evento into v_evento from public.eventos where id = p_evento_id;

  insert into public.menaje_exoneraciones (evento_id, menaje_id, cantidad, valor, motivo)
  values (p_evento_id, p_menaje_id, p_cantidad, p_cantidad * v_costo, trim(p_motivo))
  returning id into v_ex;

  v_ap := public.fn_solicitar_aprobacion('no_cobrar_faltante', 'evento', p_evento_id, trim(p_motivo),
            jsonb_build_object('exoneracion_id', v_ex, 'menaje_id', p_menaje_id, 'cantidad', p_cantidad),
            jsonb_build_object('item', v_nombre, 'cantidad', p_cantidad, 'valor', p_cantidad * v_costo, 'evento', v_evento));
  update public.menaje_exoneraciones set aprobacion_id = v_ap where id = v_ex;
  return v_ex;
exception when unique_violation then
  raise exception 'Ese ítem ya tiene una solicitud de no cobro pendiente o aprobada.' using errcode = '22023';
end;
$$;
revoke execute on function public.fn_solicitar_no_cobrar(uuid, uuid, int, text) from public, anon;
grant execute on function public.fn_solicitar_no_cobrar(uuid, uuid, int, text) to authenticated;

-- Al resolver la aprobación se marca la exoneración.
do $mig$
declare
  v_def text;
  v_ancla text := E'  if a.solicitado_por is not null then';
begin
  select pg_get_functiondef('public.fn_resolver_aprobacion(uuid,text,text)'::regprocedure) into v_def;
  if position('menaje_exoneraciones' in v_def) > 0 then return; end if;
  if position(v_ancla in v_def) = 0 then
    raise exception 'No se encontró el punto de inserción en fn_resolver_aprobacion';
  end if;
  execute replace(v_def, v_ancla,
    E'  if a.tipo = ''no_cobrar_faltante'' then\n'
    || E'    update public.menaje_exoneraciones set estado = p_decision where aprobacion_id = a.id;\n'
    || E'  end if;\n\n' || v_ancla);
end
$mig$;

-- Prefactura: descuenta lo exonerado aprobado y trae la evidencia de los conteos.
create or replace function public.fn_reporte_facturacion_evento(p_evento_id uuid)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_cotizado numeric := 0;
  v_perdido  numeric := 0;
  v_exonerado numeric := 0;
  v_extras   numeric := 0;
  v_no_desp  numeric := 0;
  v_hubo_despacho boolean;
  v_menaje   jsonb   := '[]'::jsonb;
  v_cargos   jsonb   := '[]'::jsonb;
  v_no_desp_items jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.eventos where id = p_evento_id) then
    raise exception 'El evento no existe' using errcode = '22023';
  end if;

  select coalesce(c.total_cotizado, 0) into v_cotizado
  from public.eventos e
  join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
  join public.cotizaciones c          on c.id = cv.cotizacion_id
  where e.id = p_evento_id;

  v_hubo_despacho := exists (
    select 1 from public.menaje_movimientos
    where evento_id = p_evento_id and tipo = 'salida' and estado = 'confirmado'
  );

  with salida as (
    select mi.menaje_id, sum(mi.cantidad) as despachado
    from public.menaje_movimientos mm
    join public.menaje_mov_items mi on mi.movimiento_id = mm.id
    where mm.evento_id = p_evento_id and mm.tipo = 'salida' and mm.estado = 'confirmado'
    group by mi.menaje_id
  ),
  ingreso as (
    select mi.menaje_id,
           sum(mi.cantidad)              as devuelto,
           sum(coalesce(mi.merma, 0))    as merma,
           sum(coalesce(mi.faltante, 0)) as faltante,
           string_agg(distinct mi.causa, ', ')             as causas,
           string_agg(distinct nullif(mi.nota, ''), ' · ') as notas
    from public.menaje_movimientos mm
    join public.menaje_mov_items mi on mi.movimiento_id = mm.id
    where mm.evento_id = p_evento_id and mm.tipo = 'ingreso' and mm.estado = 'confirmado'
    group by mi.menaje_id
  ),
  exon as (
    select menaje_id,
           sum(cantidad) filter (where estado = 'aprobada') as aprobada,
           sum(cantidad) filter (where estado = 'pendiente') as pendiente,
           string_agg(motivo, ' · ') filter (where estado in ('aprobada', 'pendiente')) as motivo
    from public.menaje_exoneraciones where evento_id = p_evento_id group by menaje_id
  ),
  evid as (
    select ci.menaje_id,
           jsonb_agg(jsonb_build_object('tipo', c.tipo, 'contado_nombre', c.contado_nombre, 'contado_at', c.contado_at,
                                        'buenos', ci.buenos, 'rotos', ci.rotos, 'perdidos', ci.perdidos,
                                        'nota', ci.nota, 'foto_path', ci.foto_path) order by c.tipo desc) as evidencia
    from public.bodega_remisiones br
    join public.bodega_conteos c on c.remision_id = br.id
    join public.bodega_conteo_items ci on ci.conteo_id = c.id
    where br.evento_id = p_evento_id
    group by ci.menaje_id
  ),
  detalle as (
    select
      mc.id, mc.nombre, mc.categoria, mc.unidad, mc.costo_reposicion,
      coalesce(s.despachado, 0) as despachado,
      coalesce(i.devuelto, 0)   as devuelto,
      coalesce(i.merma, 0)      as merma,
      coalesce(i.faltante, 0)   as faltante,
      i.causas, i.notas,
      least(coalesce(x.aprobada, 0), coalesce(i.merma, 0) + coalesce(i.faltante, 0)) as exonerado,
      coalesce(x.pendiente, 0) as exoneracion_pendiente,
      x.motivo as motivo_exoneracion,
      coalesce(ev.evidencia, '[]'::jsonb) as evidencia,
      (coalesce(i.merma, 0) + coalesce(i.faltante, 0)
        - least(coalesce(x.aprobada, 0), coalesce(i.merma, 0) + coalesce(i.faltante, 0))) * mc.costo_reposicion as valor_perdido,
      least(coalesce(x.aprobada, 0), coalesce(i.merma, 0) + coalesce(i.faltante, 0)) * mc.costo_reposicion as valor_exonerado
    from salida s
    full outer join ingreso i on i.menaje_id = s.menaje_id
    join public.menaje_catalogo mc on mc.id = coalesce(s.menaje_id, i.menaje_id)
    left join exon x on x.menaje_id = mc.id
    left join evid ev on ev.menaje_id = mc.id
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'menaje_id', d.id, 'nombre', d.nombre, 'categoria', d.categoria, 'unidad', d.unidad,
      'despachado', d.despachado, 'devuelto', d.devuelto,
      'merma', d.merma, 'faltante', d.faltante,
      'costo_reposicion', d.costo_reposicion, 'valor_perdido', d.valor_perdido,
      'exonerado', d.exonerado, 'exoneracion_pendiente', d.exoneracion_pendiente,
      'motivo_exoneracion', d.motivo_exoneracion, 'valor_exonerado', d.valor_exonerado,
      'evidencia', d.evidencia,
      'causas', d.causas, 'notas', d.notas
    ) order by d.valor_perdido desc, d.nombre), '[]'::jsonb),
    coalesce(sum(d.valor_perdido), 0),
    coalesce(sum(d.valor_exonerado), 0)
  into v_menaje, v_perdido, v_exonerado
  from detalle d;

  if v_hubo_despacho then
    with despachado as (
      select mi.menaje_id, sum(mi.cantidad) as cant
      from public.menaje_movimientos mm
      join public.menaje_mov_items mi on mi.movimiento_id = mm.id
      where mm.evento_id = p_evento_id and mm.tipo = 'salida' and mm.estado = 'confirmado'
      group by mi.menaje_id
    ),
    falta as (
      select r.menaje_id, r.nombre, r.cantidad as cotizado, coalesce(d.cant, 0) as despachado,
             greatest(0, r.cantidad - coalesce(d.cant, 0)) as no_despachado,
             r.precio_alquiler
      from public.evento_requerimiento_menaje r
      left join despachado d on d.menaje_id = r.menaje_id
      where r.evento_id = p_evento_id
    )
    select
      coalesce(jsonb_agg(jsonb_build_object(
        'menaje_id', f.menaje_id, 'nombre', f.nombre, 'cotizado', f.cotizado,
        'despachado', f.despachado, 'no_despachado', f.no_despachado,
        'precio_alquiler', f.precio_alquiler, 'valor', f.no_despachado * f.precio_alquiler
      ) order by f.nombre) filter (where f.no_despachado > 0), '[]'::jsonb),
      coalesce(sum(f.no_despachado * f.precio_alquiler), 0)
    into v_no_desp_items, v_no_desp
    from falta f;
  end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', ca.id, 'concepto', ca.concepto, 'cantidad', ca.cantidad,
      'precio_unitario', ca.precio_unitario, 'subtotal', ca.subtotal,
      'ocurrido_at', ca.ocurrido_at, 'notas', ca.notas
    ) order by ca.ocurrido_at), '[]'::jsonb),
    coalesce(sum(ca.subtotal), 0)
  into v_cargos, v_extras
  from public.evento_cargos_adicionales ca
  where ca.evento_id = p_evento_id;

  return jsonb_build_object(
    'evento', (
      select jsonb_build_object(
        'id', e.id, 'nombre', e.nombre_evento, 'fecha', e.fecha_evento,
        'ubicacion', e.ubicacion, 'estado_liquidacion', e.estado_liquidacion
      ) from public.eventos e where e.id = p_evento_id
    ),
    'cliente', (
      select jsonb_build_object('nombre', cl.nombre, 'documento', coalesce(cl.nit, cl.cedula))
      from public.eventos e
      join public.cotizacion_versiones cv on cv.id = e.cotizacion_version_id
      join public.cotizaciones c          on c.id = cv.cotizacion_id
      left join public.clientes cl        on cl.id = c.cliente_id
      where e.id = p_evento_id
    ),
    'cotizado', v_cotizado,
    'menaje_no_despachado', v_no_desp,
    'menaje_no_despachado_items', v_no_desp_items,
    'menaje_perdido', v_perdido,
    'menaje_exonerado', v_exonerado,
    'consumos_adicionales', v_extras,
    'total_a_facturar', v_cotizado - v_no_desp + v_perdido + v_extras,
    'menaje', v_menaje,
    'cargos', v_cargos,
    'estado', jsonb_build_object(
      'hubo_despacho', v_hubo_despacho,
      'hubo_devolucion', exists (
        select 1 from public.menaje_movimientos
        where evento_id = p_evento_id and tipo = 'ingreso' and estado = 'confirmado'
      ),
      'sin_costo_reposicion', exists (
        select 1
        from public.menaje_movimientos mm
        join public.menaje_mov_items mi on mi.movimiento_id = mm.id
        join public.menaje_catalogo mc  on mc.id = mi.menaje_id
        where mm.evento_id = p_evento_id and mm.tipo = 'ingreso'
          and (coalesce(mi.merma,0) + coalesce(mi.faltante,0)) > 0
          and coalesce(mc.costo_reposicion, 0) = 0
      ),
      'ya_facturado', exists (
        select 1 from public.facturas_venta where evento_id = p_evento_id and not anulada
      )
    )
  );
end;
$function$;
