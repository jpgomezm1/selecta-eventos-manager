-- Fusión de platos duplicados del catálogo (backlog F0.2.20).
--
-- NO se corre solo. Pasos:
--   1. Correr la PARTE 1 (solo lectura) y revisar la lista con quien conoce el menú.
--   2. Para cada par que de verdad sea el mismo plato, agregar una fila a la
--      lista de la PARTE 2: (id que se queda, id que se elimina).
--   3. Correr la PARTE 2. Reapunta cotizaciones, eventos y consumos al plato que
--      se queda; si el que se queda no tiene receta, hereda la del eliminado.
--
-- Ojo: "Ensalada César" ($16.500 / $8.500) y "Montaditos" ($9.500 / $7.000)
-- tienen precios distintos; pueden ser porciones distintas y no duplicados.

-- ── PARTE 1 · Detectar (solo lectura) ──────────────────────────────────────
with n as (
  select id, nombre, precio, created_at,
         lower(regexp_replace(translate(trim(nombre), 'ÁÉÍÓÚáéíóúÑñ', 'AEIOUaeiouNn'), '\s+', ' ', 'g')) as k
  from public.platos_catalogo
)
select n.k, n.id, n.nombre, n.precio, n.created_at,
       (select count(*) from public.plato_ingredientes pi where pi.plato_id = n.id) as ingredientes,
       (select count(*) from public.cotizacion_platos cp where cp.plato_id = n.id) as en_cotizaciones,
       (select count(*) from public.evento_requerimiento_platos ep where ep.plato_id = n.id) as en_eventos
from n
where n.k in (select k from n group by k having count(*) > 1)
order by n.k, n.created_at;

-- ── PARTE 2 · Fusionar los pares aprobados ─────────────────────────────────
-- Descomentar y completar la lista antes de correr.
/*
do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- ('<id que se queda>'::uuid, '<id que se elimina>'::uuid),
      (null::uuid, null::uuid)
    ) as t(queda, sale)
    where queda is not null
  loop
    update public.cotizacion_platos          set plato_id = r.queda where plato_id = r.sale;
    update public.evento_requerimiento_platos set plato_id = r.queda where plato_id = r.sale;
    update public.evento_cargos_adicionales  set plato_id = r.queda where plato_id = r.sale;

    -- La receta: si el que se queda no tiene, hereda la del eliminado.
    if not exists (select 1 from public.plato_ingredientes where plato_id = r.queda) then
      update public.plato_ingredientes set plato_id = r.queda where plato_id = r.sale;
    end if;

    delete from public.platos_catalogo where id = r.sale;  -- su receta sobrante se borra en cascada
    raise notice 'Fusionado % → %', r.sale, r.queda;
  end loop;
end $$;
*/
