-- QA5 · los registros de cocina de un usuario sin fila en `perfiles` salían sin nombre.
-- _fn_nombre_usuario: perfil → nombre de la cuenta → parte del correo antes de la @.

create or replace function public._fn_nombre_usuario(p_user uuid)
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(
    (select nullif(trim(pf.nombre), '') from public.perfiles pf where pf.user_id = p_user),
    (select coalesce(nullif(trim(u.raw_user_meta_data->>'nombre'), ''), split_part(u.email, '@', 1))
       from auth.users u where u.id = p_user)
  );
$$;
revoke execute on function public._fn_nombre_usuario(uuid) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_producido'::regproc);
  n := replace(d, 'coalesce(pr.terminada_at, pr.created_at), pf.nombre,', 'coalesce(pr.terminada_at, pr.created_at), public._fn_nombre_usuario(pr.registrado_por),');
  if n = d then raise exception 'fn_producido: no aplicó el reemplazo'; end if;
  execute n;

  d := pg_get_functiondef('public.fn_registros_cocina'::regproc);
  n := replace(d, 'ev.nombre_evento, m.notas, pf.nombre,', 'ev.nombre_evento, m.notas, public._fn_nombre_usuario(m.registrado_por),');
  n := replace(n, 'null::text, c.notas, pf.nombre,', 'null::text, c.notas, public._fn_nombre_usuario(c.registrado_por),');
  if (length(d) - length(replace(d, 'pf.nombre', ''))) / length('pf.nombre') <> 2
     or position('pf.nombre' in n) > 0 then
    raise exception 'fn_registros_cocina: no aplicó el reemplazo';
  end if;
  execute n;
end $$;
