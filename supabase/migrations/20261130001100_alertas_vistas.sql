-- Alertas que se guardan (backlog F0.2.23): lo que cada persona marcó como
-- visto no vuelve a aparecer durante 7 días.
create table if not exists public.alertas_vistas (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  alerta_id text not null,
  vista_at timestamptz not null default now(),
  primary key (user_id, alerta_id)
);
alter table public.alertas_vistas enable row level security;
drop policy if exists "las propias" on public.alertas_vistas;
create policy "las propias" on public.alertas_vistas for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
