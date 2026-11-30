-- Superficie anónima mínima (backlog F0.1.5, F0.1.9).

-- ── 1. Token de carga con vencimiento obligatorio (F0.1.5) ──────────────────
-- fn_carga_token_id ya valida expira_at; faltaba que siempre exista.
-- El token activo ("Selecta — carga inicial") no se corta de golpe: 7 días.
update public.carga_tokens
set expira_at = now() + interval '7 days'
where expira_at is null;

alter table public.carga_tokens
  alter column expira_at set default (now() + interval '7 days'),
  alter column expira_at set not null;

-- ── 2. Funciones: el anónimo solo ejecuta lo público a propósito (F0.1.9) ──
-- Públicas a propósito: fn_cotizacion_publica, fn_carga_publica_* (validan
-- su token), has_role (lo evalúan las políticas RLS).
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as firma
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and p.prorettype <> 'trigger'::regtype
      and has_function_privilege('anon', p.oid, 'execute')
      and p.proname <> 'fn_cotizacion_publica'
      and p.proname not like 'fn_carga_publica\_%'
      and p.proname <> 'has_role'
  loop
    execute format('revoke execute on function %s from public, anon', r.firma);
    execute format('grant execute on function %s to authenticated', r.firma);
  end loop;
end $$;

-- Las funciones que se creen de aquí en adelante no quedan abiertas al
-- anónimo por defecto: si una debe ser pública, se le da `grant ... to anon`.
alter default privileges in schema public revoke execute on functions from public, anon;
