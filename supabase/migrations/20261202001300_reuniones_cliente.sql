-- Reuniones con el cliente (pedido del dueño, 2026-12-02): el comercial pega el transcript o sube el archivo
-- que le da su grabadora; la IA saca un resumen con lo pedido y sugerencias. Se guarda en el CLIENTE y se ve
-- en sus cotizaciones y eventos. El resumen lo escribe la edge function resumir-reunion (service role).

create table if not exists public.cliente_reuniones (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  cotizacion_id uuid references public.cotizaciones(id) on delete set null,
  fecha date not null default current_date,
  titulo text not null,
  texto text not null,
  resumen jsonb,
  resumen_error text,
  resumido_at timestamptz,
  creado_por uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.cliente_reuniones drop constraint if exists cliente_reuniones_texto_chk;
alter table public.cliente_reuniones add constraint cliente_reuniones_texto_chk
  check (length(texto) between 20 and 300000 and length(titulo) between 1 and 200);
create index if not exists cliente_reuniones_cliente_idx on public.cliente_reuniones (cliente_id, fecha desc);

alter table public.cliente_reuniones enable row level security;
drop policy if exists leer on public.cliente_reuniones;
create policy leer on public.cliente_reuniones for select to authenticated
  using (public.has_any_role('{admin,comercial}'::public.user_role[]));
drop policy if exists crear on public.cliente_reuniones;
create policy crear on public.cliente_reuniones for insert to authenticated
  with check (public.has_any_role('{admin,comercial}'::public.user_role[]) and creado_por = auth.uid());
drop policy if exists borrar on public.cliente_reuniones;
create policy borrar on public.cliente_reuniones for delete to authenticated
  using (public.has_any_role('{admin}'::public.user_role[]) or creado_por = auth.uid());
-- El resumen solo lo escribe la edge function (service role); no hay política de update.

notify pgrst, 'reload schema';
