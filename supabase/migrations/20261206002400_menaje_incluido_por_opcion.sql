-- A9 · Menaje incluido o cobrado aparte, por opción de la cotización (decisión de JP 2026-12-06:
-- normalmente se cobra aparte, pero deben existir las dos formas).
-- Con la opción en "incluido", sus líneas de menaje se guardan en $0: no suman al total ni al anticipo,
-- el evento las hereda en $0 y lo que no se despache no se descuenta. El menaje perdido o roto se sigue
-- cobrando al costo de reposición. La regla vive en un trigger para que ningún camino se la salte.

alter table public.cotizacion_versiones
  add column if not exists menaje_incluido boolean not null default false;

create or replace function public._tg_menaje_incluido()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.cotizacion_versiones where id = new.cotizacion_version_id and menaje_incluido) then
    new.precio_alquiler := 0;
    new.subtotal := 0;
  end if;
  return new;
end $$;
revoke execute on function public._tg_menaje_incluido() from public, anon, authenticated;

drop trigger if exists tg_menaje_incluido on public.cotizacion_menaje_items;
create trigger tg_menaje_incluido before insert or update on public.cotizacion_menaje_items
  for each row execute function public._tg_menaje_incluido();

do $$
declare d text; n text;
begin
  -- Crear: la opción nace con su marca (items.menaje_incluido) antes de insertar las líneas.
  d := pg_get_functiondef('public.create_cotizacion_with_versions'::regproc);
  n := replace(d,
$q$cotizacion_id, nombre_opcion, version_index, total, total_override, estado, is_definitiva
    )$q$,
$q$cotizacion_id, nombre_opcion, version_index, total, total_override, estado, is_definitiva, menaje_incluido
    )$q$);
  n := replace(n,
$q$coalesce((v_ver->>'is_definitiva')::boolean, false)
    )$q$,
$q$coalesce((v_ver->>'is_definitiva')::boolean, false),
      coalesce((v_ver->'items'->>'menaje_incluido')::boolean, false)
    )$q$);
  if n = d or n !~ 'v_ver->''items''->>''menaje_incluido''' then
    raise exception 'No se aplicó el cambio en create_cotizacion_with_versions';
  end if;
  execute n;

  -- Editar: si el payload trae la marca, se actualiza antes de reinsertar las líneas.
  d := pg_get_functiondef('public.fn_update_version_cotizacion_atomic'::regproc);
  n := replace(d,
$q$      total_override = v_override
  where id = v_version_id;$q$,
$q$      total_override = v_override,
      menaje_incluido = coalesce((v_items->>'menaje_incluido')::boolean, menaje_incluido)
  where id = v_version_id;$q$);
  if n = d then raise exception 'No se aplicó el cambio en fn_update_version_cotizacion_atomic'; end if;
  execute n;
end $$;
