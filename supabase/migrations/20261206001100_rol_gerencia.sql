-- Rol de gerencia (pedido de JP, 2026-12-06): ve toda la información relevante, no opera.
-- El valor del enum va solo en su migración: no se puede usar en la misma transacción en que se agrega.
alter type public.user_role add value if not exists 'gerencia';
