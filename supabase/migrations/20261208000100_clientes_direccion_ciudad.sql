-- Recorrido por roles #7: para facturar electrónicamente al cliente hacen falta dirección y ciudad.
alter table public.clientes add column if not exists direccion text, add column if not exists ciudad text;
