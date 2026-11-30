-- Roles por área (backlog F0.3.1). Parte 1: valores del enum.
-- Va sola porque un valor nuevo de enum no se puede usar en la misma
-- transacción que lo crea.
alter type public.user_role add value if not exists 'finanzas';
alter type public.user_role add value if not exists 'compras';
alter type public.user_role add value if not exists 'produccion';
alter type public.user_role add value if not exists 'bodega';
alter type public.user_role add value if not exists 'logistica';
alter type public.user_role add value if not exists 'personal';
alter type public.user_role add value if not exists 'conductor';
