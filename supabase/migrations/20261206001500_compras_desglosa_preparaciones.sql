-- Diagnóstico 08 · E2: compras no desglosaba las preparaciones de cocina.
--
-- Un plato puede usar como insumo una preparación hecha en casa (aderezo, pesto, puré, mayonesa):
-- un registro de ingredientes_catalogo con receta_id y rinde_receta. fn_plan_produccion ya la desglosaba
-- (cocina sabe que tiene que hacer el aderezo), pero fn_explotar_plato solo recorría plato_subrecetas,
-- así que compras pedía "Aderezo de Albahaca" a un proveedor y nunca la albahaca.
--
-- Ahora fn_explotar_plato recibe p_preparaciones (por defecto false, como antes):
--   · true  → la preparación se reemplaza por los ingredientes de su receta, escalados por lo que rinde
--             (mismo cálculo que fn_plan_produccion). Lo usan las necesidades del evento (compras y costo
--             teórico) y la solicitud de la prueba de menú.
--   · false → la preparación queda como insumo. Lo usan los almuerzos del equipo (consumen el aderezo
--             que ya está en la nevera) y el origen del costo de un plato.
-- Límite conocido: el aderezo que ya esté hecho en la nevera no se descuenta de lo que se pide.

drop function if exists public.fn_explotar_plato(uuid, numeric);

create or replace function public.fn_explotar_plato(p_plato_id uuid, p_cantidad numeric, p_preparaciones boolean default false)
 returns table(ingrediente_id uuid, cantidad numeric, sin_porciones boolean)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  with recursive hijos as (
    -- sub-recetas del plato: cantidad de porciones del hijo sobre las porciones que rinde su receta
    select s.plato_id as padre, sc.id as hijo,
           s.cantidad::numeric / coalesce(nullif(sc.porciones_receta, 0), 1) as mult,
           (sc.porciones_receta is null or sc.porciones_receta = 0) as sin_porc
    from public.plato_subrecetas s join public.platos_catalogo sc on sc.id = s.subreceta_id
    union all
    -- preparaciones usadas como insumo: cantidad usada sobre lo que rinde una tanda
    select pi.plato_id, ic.receta_id, pi.cantidad::numeric / ic.rinde_receta, false
    from public.plato_ingredientes pi join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id
    where p_preparaciones and ic.receta_id is not null and ic.rinde_receta > 0 and ic.receta_id <> pi.plato_id
  ), arbol(plato_id, factor, nivel, sin_porc) as (
    select pc.id, p_cantidad / coalesce(nullif(pc.porciones_receta, 0), 1), 0, (pc.porciones_receta is null or pc.porciones_receta = 0)
    from public.platos_catalogo pc where pc.id = p_plato_id
    union all
    select h.hijo, a.factor * h.mult, a.nivel + 1, a.sin_porc or h.sin_porc
    from arbol a join hijos h on h.padre = a.plato_id
    where a.nivel < 10
  )
  select pi.ingrediente_id, sum(pi.cantidad * a.factor), bool_or(a.sin_porc)
  from arbol a
  join public.plato_ingredientes pi on pi.plato_id = a.plato_id
  join public.ingredientes_catalogo ic on ic.id = pi.ingrediente_id
  -- la preparación desglosada no se pide: se piden sus ingredientes
  where not (p_preparaciones and ic.receta_id is not null and ic.rinde_receta > 0 and ic.receta_id <> pi.plato_id)
  group by pi.ingrediente_id;
$function$;
revoke execute on function public.fn_explotar_plato(uuid, numeric, boolean) from public, anon;
grant execute on function public.fn_explotar_plato(uuid, numeric, boolean) to authenticated;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_necesidades_evento(uuid)'::regprocedure);
  n := replace(d, 'public.fn_explotar_plato(r.plato_id, r.platos)', 'public.fn_explotar_plato(r.plato_id, r.platos, true)');
  if n = d then raise exception 'No se aplicó el cambio en fn_necesidades_evento'; end if;
  execute n;

  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = '_fn_solicitud_prueba_menu';
  n := replace(d, 'fn_explotar_plato(pp.plato_id, pp.porciones)', 'fn_explotar_plato(pp.plato_id, pp.porciones, true)');
  if n = d then raise exception 'No se aplicó el cambio en _fn_solicitud_prueba_menu'; end if;
  execute n;
end $$;
