-- Producción crea y edita platos del recetario (la pantalla ya le mostraba
-- "crear plato" a cocina, pero la base solo dejaba a admin).
do $$
declare c text := 'public.has_any_role(''{admin,produccion}''::public.user_role[])';
begin
  execute 'drop policy if exists crear on public.platos_catalogo';
  execute 'drop policy if exists editar on public.platos_catalogo';
  execute 'drop policy if exists borrar on public.platos_catalogo';
  execute format('create policy crear on public.platos_catalogo for insert to authenticated with check (%s)', c);
  execute format('create policy editar on public.platos_catalogo for update to authenticated using (%s) with check (%s)', c, c);
  execute format('create policy borrar on public.platos_catalogo for delete to authenticated using (%s)', c);
end $$;
