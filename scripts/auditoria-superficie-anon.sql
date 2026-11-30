-- Auditoría de lo que puede hacer un visitante anónimo (llave anon, que viaja
-- en el JavaScript del sitio). Backlog F0.1.9. Solo lectura.
--
-- Esperado (2026-11-30):
--   · Funciones: fn_cotizacion_publica, fn_carga_publica_* y has_role.
--   · Políticas para anon: ninguna.
-- Cualquier otra fila es una sorpresa que hay que justificar o cerrar.

-- 1. Funciones de public que anon puede ejecutar
select 'funcion' as tipo, p.oid::regprocedure::text as objeto,
       case when p.prosecdef then 'SECURITY DEFINER' else 'invoker' end as detalle
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prokind = 'f'
  and p.prorettype <> 'trigger'::regtype
  and has_function_privilege('anon', p.oid, 'execute')

union all

-- 2. Políticas RLS que aplican a anon (o a public, que incluye a anon)
select 'politica', schemaname || '.' || tablename || ' · ' || policyname, cmd || ' · ' || coalesce(qual, '')
from pg_policies
where schemaname in ('public', 'storage')
  and ('anon' = any(roles) or 'public' = any(roles))

order by 1, 2;
