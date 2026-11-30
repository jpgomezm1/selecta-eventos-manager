-- El índice único parcial (where message_id is not null) no sirve para el
-- upsert on_conflict=message_id de PostgREST ("no unique or exclusion
-- constraint matching the ON CONFLICT specification"): la sincronización de
-- soportes nunca pudo guardar un correo. Una restricción única normal admite
-- varios null igual que el índice parcial.
drop index if exists public.soportes_pago_message_id_key;
alter table public.soportes_pago drop constraint if exists soportes_pago_message_id_key;
alter table public.soportes_pago add constraint soportes_pago_message_id_key unique (message_id);
