-- QA3 #2 #3 (decisión de JP del 22-dic): el margen del evento resta lo que pasa en cocina:
--  · mermas ligadas al evento (antes se mostraban y no bajaban el margen),
--  · mano de obra de cocina medida por el cronómetro (minutos × personas × costo del minuto directo; nunca estimada),
--    repartida por partes iguales entre los platos de la tanda y entre los eventos de cada producción,
--  · CIF (parámetro cif_pct) sobre alimentos + mano de obra, igual que la ficha del plato.
-- Mismo cálculo en calcularRentabilidad (TS): ver rentabilidadEvento.test.ts.

create or replace function public._fn_cocina_evento(p_evento uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with pr as (
    select p.id, p.eventos, p.movimiento_id,
           coalesce(p.minutos * coalesce(p.personas, 1),
                    t.minutos * coalesce(t.personas, 1) / nullif((select count(*) from public.producciones x where x.tanda_id = p.tanda_id), 0),
                    0) as min_persona,
           1.0 / greatest(cardinality(p.eventos), 1) as parte
    from public.producciones p left join public.produccion_tandas t on t.id = p.tanda_id
    where p.terminada and p_evento = any(p.eventos)
  )
  select jsonb_build_object(
    'mermas', coalesce((select sum(costo) from public.mermas where evento_id = p_evento), 0),
    'minutos', coalesce((select round(sum(min_persona * parte)) from pr), 0),
    'mano_obra', coalesce((select round(sum(min_persona * parte) * public.fn_param_num('mo_costo_minuto_directa', 0)) from pr), 0),
    'producciones', (select count(*) from pr),
    'consumido', coalesce((select round(sum(i.cantidad * i.costo_unitario * pr.parte)) from pr join public.inventario_mov_items i on i.movimiento_id = pr.movimiento_id), 0)
  );
$$;
revoke execute on function public._fn_cocina_evento(uuid) from public, anon, authenticated;

create or replace function public.fn_cocina_evento(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not public.has_any_role_ver('{admin,finanzas,comercial,operaciones,produccion,cocina}'::public.user_role[]) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return public._fn_cocina_evento(p_evento) || jsonb_build_object('cif_pct', public.fn_param_num('cif_pct', 0));
end;
$$;
revoke execute on function public.fn_cocina_evento(uuid) from public, anon;

do $$
declare v text; n text;
begin
  v := pg_get_functiondef('public._fn_rentabilidad_evento(uuid)'::regprocedure);
  n := replace(v, 'v_personal_estimado boolean;', 'v_personal_estimado boolean; v_coc jsonb; v_mermas numeric; v_mo numeric; v_cif numeric; v_cif_pct numeric;');
  n := replace(n, '  v_imprev := (v_alim_teo + v_ajuste + v_personal + v_transp + v_manuales) * least',
    '  v_coc := public._fn_cocina_evento(p_evento_id);
  v_mermas := coalesce((v_coc->>''mermas'')::numeric, 0);
  v_mo := coalesce((v_coc->>''mano_obra'')::numeric, 0);
  v_cif_pct := public.fn_param_num(''cif_pct'', 0);
  v_cif := (v_alim_teo + v_ajuste + v_mo) * v_cif_pct / 100;
  v_imprev := (v_alim_teo + v_ajuste + v_mo + v_cif + v_mermas + v_personal + v_transp + v_manuales) * least');
  n := replace(n, 'v_costo := v_alim_teo + v_ajuste + v_personal + v_transp + v_manuales + v_imprev;',
                  'v_costo := v_alim_teo + v_ajuste + v_mo + v_cif + v_mermas + v_personal + v_transp + v_manuales + v_imprev;');
  n := replace(n, '''imprevisto_pct'', coalesce(e.imprevisto_pct, 0));',
    '''imprevisto_pct'', coalesce(e.imprevisto_pct, 0),
    ''mermas'', round(v_mermas), ''mano_obra_cocina'', round(v_mo), ''cif'', round(v_cif), ''cif_pct'', v_cif_pct,
    ''alimentos_con_compras'', coalesce(c.insumos_con_compra, 0) > 0);');
  if position('v_coc := public._fn_cocina_evento' in n) = 0 or position('v_mo + v_cif + v_mermas + v_personal + v_transp + v_manuales + v_imprev' in n) = 0
     or position('''mano_obra_cocina''' in n) = 0 or position('v_cif_pct numeric;' in n) = 0 then
    raise exception '_fn_rentabilidad_evento: no aplicó';
  end if;
  execute n;

  v := pg_get_functiondef('public.fn_datos_resultados(date, date)'::regprocedure);
  n := replace(v, '''transporte'', public.fn_costo_transporte_evento(e.id)
  ) order by', '''transporte'', public.fn_costo_transporte_evento(e.id),
    ''cocina'', public._fn_cocina_evento(e.id)
  ) order by');
  n := replace(n, '''meta_mensual'', public.fn_param_num(''meta_ventas_mensual'', 0),', '''meta_mensual'', public.fn_param_num(''meta_ventas_mensual'', 0), ''cif_pct'', public.fn_param_num(''cif_pct'', 0),');
  if position('''cocina'', public._fn_cocina_evento' in n) = 0 or position('''cif_pct'', public.fn_param_num' in n) = 0 then
    raise exception 'fn_datos_resultados: no aplicó';
  end if;
  execute n;
end $$;

-- Ficha de gerencia: por insumo, receta (teórico) / consumido en cocina / comprado; y el bloque cocina.
do $$
declare v text; n text;
begin
  v := pg_get_functiondef('public.fn_ficha_evento_gerencia(uuid)'::regprocedure);
  n := replace(v, 'comp as (select ingrediente_id, sum(cantidad) cant, sum(costo) costo from public.compra_costo_eventos where evento_id = e.id group by 1)',
    'comp as (select ingrediente_id, sum(cantidad) cant, sum(costo) costo from public.compra_costo_eventos where evento_id = e.id group by 1),
      cons as (select i.ingrediente_id, sum(i.cantidad / greatest(cardinality(p.eventos), 1)) cant
               from public.producciones p join public.inventario_mov_items i on i.movimiento_id = p.movimiento_id
               where p.terminada and e.id = any(p.eventos) group by 1)');
  n := replace(n, '''comprado'', round(coalesce(c.cant, 0), 2),', '''comprado'', round(coalesce(c.cant, 0), 2), ''consumido'', round(coalesce(k.cant, 0), 2),');
  n := replace(n, 'from nec n left join comp c on c.ingrediente_id = n.ingrediente_id),',
    'from nec n left join comp c on c.ingrediente_id = n.ingrediente_id left join cons k on k.ingrediente_id = n.ingrediente_id),
    ''cocina'', public._fn_cocina_evento(e.id),');
  if position('cons as (' in n) = 0 or position('''consumido''' in n) = 0 or position('''cocina'', public._fn_cocina_evento' in n) = 0 then
    raise exception 'fn_ficha_evento_gerencia: no aplicó';
  end if;
  execute n;
end $$;
