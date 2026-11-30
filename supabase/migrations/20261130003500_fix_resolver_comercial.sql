-- trg_cotizacion_resolver_comercial pisaba un comercial_id explícito con null
-- cuando el texto comercial_encargado no coincidía con ningún perfil (p. ej.
-- "Sin asignar"). Ahora solo resuelve por nombre si no viene el id, o si en un
-- UPDATE cambió el texto y no el id; y no borra un id existente por un texto
-- que no coincide.
create or replace function public.trg_cotizacion_resolver_comercial()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare v_id uuid;
begin
  if new.comercial_encargado is not null
     and (new.comercial_id is null
          or (tg_op = 'UPDATE' and new.comercial_encargado is distinct from old.comercial_encargado
              and new.comercial_id is not distinct from old.comercial_id)) then
    select p.user_id into v_id
    from public.perfiles p
    where lower(trim(p.nombre)) = lower(trim(new.comercial_encargado))
    limit 1;
    if v_id is not null or new.comercial_id is null then
      new.comercial_id := v_id;
    end if;
  end if;
  return new;
end;
$function$;
