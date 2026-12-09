-- Recorrido #58 (supuesto de JP): el comercial ve la pestaña Financiero pero no congela. Congelar a mano y
-- devolver un congelado a confirmado (que saltaba la aprobación de cambios tardíos) quedan para admin.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_cambiar_estado_evento(uuid, text, text)'::regprocedure);
  n := replace(d, $a$    when 'congelado'         then '{admin,comercial}'$a$, $b$    when 'congelado'         then '{admin}'$b$);
  n := replace(n, $a$  if not public.has_any_role(roles_ok) and$a$,
    $b$  if e.estado = 'congelado' and p_nuevo = 'confirmado' and not public.has_any_role('{admin}'::public.user_role[]) then
    raise exception 'Solo administración puede descongelar un evento: los cambios tardíos se piden con aprobación.' using errcode = '42501';
  end if;
  if not public.has_any_role(roles_ok) and$b$);
  if n = d or position('{admin}''' in n) = 0 then raise exception 'fn_cambiar_estado_evento: el reemplazo no aplicó'; end if;
  execute n;
end $$;
