-- Gerencia lee lo mismo que administración y no escribe nada (2026-12-06).
--  1. has_any_role_ver(roles): como has_any_role, pero gerencia pasa donde pasa admin. Solo para LEER.
--  2. Cada tabla que admin puede leer por RLS recibe una política de lectura para gerencia.
--     Las de escritura no se tocan: gerencia no inserta, no cambia, no borra.
--  3. Las funciones de lectura (estables, que devuelven datos) cambian has_any_role → has_any_role_ver.
--     No se tocan las que devuelven boolean/void (son guardas de escritura) ni las volátiles, salvo dos
--     de solo lectura: fn_cartera_resumen y fn_indicadores_gerencia (su "refrescar" solo recalcula el caché).
--  Regla para lo nuevo: una función de lectura que deba ver gerencia usa has_any_role_ver.

create or replace function public.has_any_role_ver(_roles public.user_role[])
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and (role = any(_roles) or (role = 'gerencia' and 'admin' = any(_roles)))
  );
$$;
revoke execute on function public.has_any_role_ver(public.user_role[]) from public, anon;
grant execute on function public.has_any_role_ver(public.user_role[]) to authenticated;

do $$
declare t record; n int := 0;
begin
  for t in
    select distinct p.tablename from pg_policies p
    where p.schemaname = 'public' and p.cmd in ('SELECT', 'ALL') and coalesce(p.qual, '') ilike '%admin%'
  loop
    execute format('drop policy if exists gerencia_lee on public.%I', t.tablename);
    execute format($p$create policy gerencia_lee on public.%I for select to authenticated using (public.has_any_role('{gerencia}'::public.user_role[]))$p$, t.tablename);
    n := n + 1;
  end loop;
  raise notice 'gerencia_lee en % tablas', n;
end $$;

do $$
declare f record; d text; n int := 0;
begin
  for f in
    select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prokind = 'f'
      and p.proname not in ('has_any_role', 'has_any_role_ver')
      and pg_get_function_result(p.oid) not in ('boolean', 'void')
      and (p.provolatile = 's' or p.proname in ('fn_cartera_resumen', 'fn_indicadores_gerencia'))
      and pg_get_functiondef(p.oid) like '%has_any_role(%'
  loop
    d := replace(pg_get_functiondef(f.oid), 'has_any_role(', 'has_any_role_ver(');
    execute d;
    n := n + 1;
  end loop;
  if n < 50 then raise exception 'Se esperaban más de 50 funciones de lectura y se tocaron %', n; end if;
  raise notice 'has_any_role_ver en % funciones', n;
end $$;
