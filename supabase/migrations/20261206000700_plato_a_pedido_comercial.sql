-- Plato a pedido (pedido de JP, 2026-12-06): comercial quiere vender un plato que no está en el
-- portafolio. La IA arma la receta con los insumos que se compran, la app la precostea con los
-- precios de las facturas y el plato queda vendible al instante, marcado "receta por confirmar".
-- Producción recibe el aviso, revisa la receta y la confirma.

alter table public.platos_catalogo
  add column if not exists receta_por_confirmar boolean not null default false,
  add column if not exists solicitado_por uuid,
  add column if not exists solicitado_at timestamptz;

-- Insumos para armar una receta: con su costo y si el precio viene de una factura.
create or replace function public.fn_insumos_para_receta()
returns table (id uuid, nombre text, unidad text, costo_por_unidad numeric, con_factura boolean, es_preparacion boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select i.id, i.nombre, i.unidad, coalesce(i.costo_por_unidad, 0),
         exists (select 1 from public.v_precios_insumo v where v.ingrediente_id = i.id),
         i.receta_id is not null
  from public.ingredientes_catalogo i
  where public.has_any_role('{admin,comercial,produccion,compras}'::public.user_role[])
  order by i.nombre;
$$;
revoke execute on function public.fn_insumos_para_receta() from public, anon;
grant execute on function public.fn_insumos_para_receta() to authenticated;

-- p: { nombre, categoria, porciones, precio, procedimiento, notas,
--      ingredientes: [{ ingrediente_id, cantidad }] }   (cantidades para la receta completa)
create or replace function public.fn_crear_plato_solicitado(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare v_id uuid; v_nombre text := nullif(trim(p->>'nombre'), ''); v_porc numeric := (p->>'porciones')::numeric;
        v_precio numeric := (p->>'precio')::numeric; v_quien text;
begin
  if not public.has_any_role('{admin,comercial,produccion}'::public.user_role[]) then
    raise exception 'Sin permiso para pedir platos.' using errcode = '42501';
  end if;
  if v_nombre is null then raise exception 'Escribe el nombre del plato.'; end if;
  if coalesce(v_porc, 0) <= 0 then raise exception 'La receta debe decir cuántas porciones rinde.'; end if;
  if coalesce(v_precio, 0) <= 0 then raise exception 'Escribe el precio de venta.'; end if;
  if jsonb_array_length(coalesce(p->'ingredientes', '[]')) = 0 then raise exception 'La receta no tiene ingredientes.'; end if;
  if exists (select 1 from jsonb_array_elements(p->'ingredientes') x
             where not exists (select 1 from public.ingredientes_catalogo i where i.id = (x->>'ingrediente_id')::uuid)
                or coalesce((x->>'cantidad')::numeric, 0) <= 0) then
    raise exception 'Hay ingredientes que no están en el catálogo o sin cantidad.';
  end if;
  if exists (select 1 from public.platos_catalogo where lower(nombre) = lower(v_nombre)) then
    raise exception 'Ya existe un plato con ese nombre: búscalo en el portafolio o cambia el nombre.';
  end if;

  insert into public.platos_catalogo (nombre, precio, categoria, tipo_menu, porciones_receta, procedimiento, notas,
                                      porciones_estimadas, receta_por_confirmar, solicitado_por, solicitado_at)
  values (v_nombre, v_precio, nullif(trim(p->>'categoria'), ''), 'Menu General', v_porc, nullif(trim(p->>'procedimiento'), ''),
          concat_ws(E'\n', 'Plato a pedido de comercial (' || to_char(now() at time zone 'America/Bogota', 'YYYY-MM-DD') || '): receta armada con IA y precosteada con las facturas. Cocina debe confirmarla.',
                    nullif(trim(p->>'notas'), '')),
          true, true, auth.uid(), now())
  returning id into v_id;

  insert into public.plato_ingredientes (plato_id, ingrediente_id, cantidad)
  select v_id, (x->>'ingrediente_id')::uuid, sum((x->>'cantidad')::numeric)
  from jsonb_array_elements(p->'ingredientes') x group by 2;

  select coalesce(nullif(trim(raw_user_meta_data->>'full_name'), ''), nullif(trim(raw_user_meta_data->>'nombre'), ''), email) into v_quien from auth.users where id = auth.uid();
  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, 'Plato nuevo por confirmar: ' || v_nombre,
         coalesce(v_quien, 'Comercial') || ' lo pidió para vender. La receta la armó la IA: revisa ingredientes, cantidades y porciones, y confírmala.',
         '/recetario'
  from public.user_roles ur where ur.role = 'produccion';
  return v_id;
end;
$$;
revoke execute on function public.fn_crear_plato_solicitado(jsonb) from public, anon;
grant execute on function public.fn_crear_plato_solicitado(jsonb) to authenticated;

create or replace function public.fn_confirmar_receta_plato(p_plato uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_any_role('{admin,produccion}'::public.user_role[]) then
    raise exception 'Solo producción confirma recetas.' using errcode = '42501';
  end if;
  update public.platos_catalogo set receta_por_confirmar = false, porciones_estimadas = false where id = p_plato;
end;
$$;
revoke execute on function public.fn_confirmar_receta_plato(uuid) from public, anon;
grant execute on function public.fn_confirmar_receta_plato(uuid) to authenticated;
