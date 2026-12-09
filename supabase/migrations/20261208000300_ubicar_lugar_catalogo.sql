-- Recorrido por roles #12: un lugar del catálogo sin coordenadas obligaba a buscarlo en Google en cada cotización.
-- Cuando el comercial lo ubica en el cotizador, la ubicación queda guardada en el catálogo (solo si no tenía).
create or replace function public.fn_ubicar_lugar_catalogo(p_id uuid, p_lat double precision, p_lng double precision,
  p_place_id text, p_direccion_normalizada text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if not public.has_any_role(array['admin','comercial']::user_role[]) then
    raise exception 'No tienes permiso para ubicar lugares del catálogo.' using errcode = '42501';
  end if;
  update public.lugares_catalogo
     set lat = p_lat, lng = p_lng, place_id = p_place_id, direccion_normalizada = p_direccion_normalizada
   where id = p_id and lat is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.fn_ubicar_lugar_catalogo(uuid, double precision, double precision, text, text) from public, anon;
grant execute on function public.fn_ubicar_lugar_catalogo(uuid, double precision, double precision, text, text) to authenticated;
