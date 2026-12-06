-- Finanzas edita las condiciones de crédito de un cliente, pero no lo crea ni lo borra (2026-12-06):
-- la pantalla ya no le muestra "Eliminar"; la base lo repite.
drop policy if exists borrar on public.clientes;
create policy borrar on public.clientes for delete to authenticated using (public.has_any_role('{admin,comercial}'::public.user_role[]));
