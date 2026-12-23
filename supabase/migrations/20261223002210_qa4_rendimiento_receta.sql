-- QA4 #13 · "Rendimiento real" de la receta: cuenta toda producción terminada (también las preparaciones
-- en g/ml), y el rinde y la merma salen solo de las tandas pesadas (las de "Salió lo planeado" darían 100 %).
drop function if exists public.fn_rendimiento_receta(uuid);
create function public.fn_rendimiento_receta(p_receta_id uuid)
returns table(producciones bigint, rendimiento_pct numeric, merma_pct numeric, minutos_prom numeric, ultima date, porciones_aprendidas boolean,
              consumo_sin_stock bigint, tandas_cronometradas bigint, minutos_mo_por_unidad numeric, pesadas bigint)
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select count(*),
         round(avg(case when p.cantidad_planeada > 0 then p.cantidad_producida / p.cantidad_planeada * 100 end) filter (where coalesce(p.pesado, false)), 1),
         round(avg(case when p.cantidad_producida + p.merma > 0 then p.merma / (p.cantidad_producida + p.merma) * 100 end) filter (where coalesce(p.pesado, false)), 1),
         round(avg(p.minutos), 0),
         max(p.fecha),
         (select porciones_aprendidas from public.platos_catalogo where id = p_receta_id),
         (select count(*) from public.produccion_insumos pi join public.producciones x on x.id = pi.produccion_id
          where x.receta_id = p_receta_id and pi.descontado < pi.cantidad_usada),
         count(*) filter (where p.minutos is not null and p.cantidad_producida > 0 and p.unidad = 'porciones'),
         round(sum(p.minutos * coalesce(p.personas, 1)) filter (where p.minutos is not null and p.cantidad_producida > 0 and p.unidad = 'porciones')
               / nullif(sum(p.cantidad_producida) filter (where p.minutos is not null and p.cantidad_producida > 0 and p.unidad = 'porciones'), 0), 2),
         count(*) filter (where coalesce(p.pesado, false))
  from public.producciones p
  where p.receta_id = p_receta_id and coalesce(p.terminada, true) and auth.uid() is not null;
$function$;
revoke execute on function public.fn_rendimiento_receta(uuid) from public, anon;
grant execute on function public.fn_rendimiento_receta(uuid) to authenticated;
