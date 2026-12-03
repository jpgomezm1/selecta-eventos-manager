-- Personal sugerido en la cotización (2026-12-03): invitados por persona de cada perfil.
-- Lo lee src/lib/sugerenciaPersonal.ts; el coordinador/capitán y el montaje van uno por evento.
insert into public.parametros (clave, valor, alcance, area, descripcion, unidad, valor_por_defecto)
select v.clave, to_jsonb(v.valor), 'global', 'Personal', v.descripcion, 'invitados', to_jsonb(v.valor)
from (values
  ('personal_invitados_por_mesero', 10, 'Invitados por cada mesero sugerido en la cotización'),
  ('personal_invitados_por_barman', 50, 'Invitados por cada barman sugerido, cuando hay bar o cóctel'),
  ('personal_invitados_por_parrillero', 80, 'Invitados por cada parrillero sugerido, cuando el menú tiene parrilla'),
  ('personal_invitados_por_servicio_alimentos', 50, 'Invitados por cada persona de servicio de alimentos, cuando hay platos calientes'),
  ('personal_invitados_por_steward', 50, 'Invitados por cada steward sugerido, cuando Selecta lleva el menaje')
) as v(clave, valor, descripcion)
where not exists (select 1 from public.parametros p where p.clave = v.clave and p.alcance = 'global');
