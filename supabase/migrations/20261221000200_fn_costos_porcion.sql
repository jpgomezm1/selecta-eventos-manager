-- QA 21-dic, hallazgo 8: el navegador armaba el costo por porción con plato_ingredientes, pero esa
-- consulta trae máximo 1.000 filas (hay 2.567) y el costo salía corto. Ahora todas las pantallas usan
-- el mismo costo de la base (_fn_costo_porcion), el del tablero de gerencia.
create or replace function public.fn_costos_porcion()
returns table (plato_id uuid, costo numeric)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.has_any_role_ver('{admin,comercial,finanzas,produccion,compras}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return query select p.id, coalesce(public._fn_costo_porcion(p.id), 0)
    from public.platos_catalogo p
    where exists (select 1 from public.plato_ingredientes i where i.plato_id = p.id)
       or exists (select 1 from public.plato_subrecetas s where s.plato_id = p.id);
end $$;
revoke execute on function public.fn_costos_porcion() from public, anon;
grant execute on function public.fn_costos_porcion() to authenticated;
