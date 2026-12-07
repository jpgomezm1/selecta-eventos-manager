-- B6 · Plan B del día del evento (personal).
-- 1. Reemplazo: el encargado (o admin, operaciones, personal) marca ausente a quien no llegó y pone en su lugar a
--    alguien de la base o a una persona nueva (nombre y cédula; hereda cargo, modalidad y tarifa del ausente).
-- 2. Pago individual: se le paga un turno a una sola persona (efectivo el mismo día u otro método) con su propia
--    liquidación de un turno; si el pago sale de una caja menor, la caja baja (sin CxP: la nómina ya es costo).
-- 3. Corrección de un pago: diferencia a favor del trabajador → pago adicional; en contra → descuento pendiente que
--    se cobra en la próxima liquidación. Una liquidación pagada sin conciliar con el banco se puede reversar entera.
-- 4. Anticipos y préstamos: se entregan (salen como pago) y se descuentan en las liquidaciones siguientes, por
--    cuotas, sin pasar de lo que la persona tiene por cobrar después de almuerzos.

-- ── Saldos pendientes del trabajador: anticipos, préstamos y correcciones en contra ──
create table if not exists public.personal_anticipos (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.personal(id) on delete restrict,
  tipo text not null check (tipo in ('anticipo', 'prestamo', 'correccion')),
  fecha date not null default current_date,
  monto numeric not null check (monto > 0),
  cuotas int not null default 1 check (cuotas between 1 and 24),
  saldo numeric not null check (saldo >= 0),
  metodo_pago text,
  caja_id uuid references public.cajas_menores(id),
  registro_pago_id uuid references public.registro_pagos(id) on delete set null,
  evento_personal_id uuid references public.evento_personal(id) on delete set null,
  notas text,
  estado text not null default 'activo' check (estado in ('activo', 'saldado', 'anulado')),
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists personal_anticipos_activos on public.personal_anticipos (personal_id) where estado = 'activo';
alter table public.personal_anticipos enable row level security;
drop policy if exists personal_anticipos_leer on public.personal_anticipos;
create policy personal_anticipos_leer on public.personal_anticipos for select to authenticated
  using (public.has_any_role('{admin,personal,finanzas}'::public.user_role[]));

alter table public.liquidacion_descuentos add column if not exists anticipo_id uuid references public.personal_anticipos(id) on delete cascade;
alter table public.liquidacion_descuentos alter column consumo_id drop not null;
alter table public.liquidacion_descuentos drop constraint if exists liquidacion_descuentos_origen_check;
alter table public.liquidacion_descuentos add constraint liquidacion_descuentos_origen_check check (consumo_id is not null or anticipo_id is not null);
alter table public.registro_pagos add column if not exists anticipo_id uuid references public.personal_anticipos(id) on delete set null;
alter table public.registro_pagos drop constraint if exists registro_pagos_tipo_liquidacion_check;
alter table public.registro_pagos add constraint registro_pagos_tipo_liquidacion_check
  check (tipo_liquidacion in ('evento', 'multiple', 'quincenal', 'ajuste', 'anticipo', 'prestamo'));
alter table public.liquidaciones add column if not exists individual boolean not null default false;
alter table public.liquidaciones add column if not exists reversada_motivo text;

-- ── Descuentos: almuerzos (como antes) + cuota de anticipos, sin pasar de lo que la persona tiene por cobrar ──
create or replace function public._fn_llenar_descuentos(p_liquidacion_id uuid)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare l record; v_n int; v_m int; a record; v_disp numeric; v_cuota numeric;
begin
  select * into l from public.liquidaciones where id = p_liquidacion_id;
  delete from public.liquidacion_descuentos where liquidacion_id = l.id;
  insert into public.liquidacion_descuentos (liquidacion_id, consumo_id, personal_id, fecha, concepto, monto)
  select l.id, c.id, c.personal_id, c.fecha,
         'Almuerzo ' || to_char(c.fecha, 'DD/MM') || coalesce(' · ' || p.nombre, coalesce(' · ' || i.nombre, '')),
         round(coalesce(c.costo, 0))
  from public.consumos_internos c
  left join public.platos_catalogo p on p.id = c.receta_id
  left join public.ingredientes_catalogo i on i.id = c.ingrediente_id
  where c.estado = 'por_descontar' and c.personal_id is not null and c.fecha <= l.hasta
    and c.personal_id in (select personal_id from public.liquidacion_lineas where liquidacion_id = l.id)
    and not exists (select 1 from public.liquidacion_descuentos d where d.consumo_id = c.id);
  get diagnostics v_n = row_count;

  for a in
    select pa.* from public.personal_anticipos pa
    where pa.estado = 'activo' and pa.saldo > 0 and pa.fecha <= l.hasta
      and pa.personal_id in (select personal_id from public.liquidacion_lineas where liquidacion_id = l.id)
    order by pa.fecha, pa.created_at
  loop
    select coalesce((select sum(total) from public.liquidacion_lineas where liquidacion_id = l.id and personal_id = a.personal_id), 0)
         - coalesce((select sum(monto) from public.liquidacion_descuentos where liquidacion_id = l.id and personal_id = a.personal_id), 0)
      into v_disp;
    v_cuota := least(a.saldo, case when a.cuotas > 1 then ceil(a.monto / a.cuotas) else a.saldo end, greatest(v_disp, 0));
    if v_cuota > 0 then
      insert into public.liquidacion_descuentos (liquidacion_id, anticipo_id, personal_id, fecha, concepto, monto)
      values (l.id, a.id, a.personal_id, a.fecha,
              case a.tipo when 'anticipo' then 'Anticipo' when 'prestamo' then 'Cuota de préstamo' else 'Corrección de pago' end
              || ' del ' || to_char(a.fecha, 'DD/MM') || coalesce(' · ' || nullif(a.notas, ''), ''), v_cuota);
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- ── Al pagar: el saldo de los anticipos baja con lo descontado; la nota dice "descuentos" ──
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_pagar_liquidacion'::regproc);
  n := replace(d, $q$  update public.liquidaciones set estado = 'pagada',$q$,
$q$  update public.personal_anticipos pa
     set saldo = greatest(pa.saldo - x.m, 0),
         estado = case when pa.saldo - x.m <= 0.5 then 'saldado' else pa.estado end
    from (select anticipo_id, sum(monto) m from public.liquidacion_descuentos where liquidacion_id = p_id and anticipo_id is not null group by 1) x
   where pa.id = x.anticipo_id;

  update public.liquidaciones set estado = 'pagada',$q$);
  n := replace(n, $q$' · almuerzos −$'$q$, $q$' · descuentos −$'$q$);
  n := replace(n, $q$    raise exception 'Los almuerzos de alguien superan lo que trabajó en la quincena: revisa los descuentos.';$q$,
                  $q$    raise exception 'Los descuentos de alguien superan lo que trabajó en el periodo: revisa los descuentos.';$q$);
  if n !~ 'update public.personal_anticipos pa' or n !~ 'descuentos −' then
    raise exception 'No se aplicó el cambio en fn_pagar_liquidacion';
  end if;
  execute n;
end $$;

-- ── 1. Reemplazo por el encargado ──
create or replace function public.fn_reemplazar_personal(p_evento_personal_id uuid, p_personal_id uuid,
                                                         p_nombre text default null, p_cedula text default null, p_telefono text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; v_pid uuid; v_id uuid; o record;
begin
  select ep.*, e.estado ev_estado into x from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = p_evento_personal_id;
  if not found then raise exception 'Asignación no encontrada.'; end if;
  if not public.fn_puede_registrar_personal(x.evento_id) then
    raise exception 'Solo el encargado del evento o el área de personal registran reemplazos.' using errcode = '42501';
  end if;
  if x.ev_estado = 'cancelado' then raise exception 'El evento está cancelado.'; end if;
  if x.estado_pago = 'pagado' then raise exception 'A esa persona ya se le pagó el turno: no se puede reemplazar.'; end if;

  v_pid := p_personal_id;
  if v_pid is null then
    if nullif(trim(coalesce(p_nombre, '')), '') is null or nullif(trim(coalesce(p_cedula, '')), '') is null then
      raise exception 'Elige a alguien de la base o escribe nombre y cédula de quien llegó.';
    end if;
    select id into v_pid from public.personal where regexp_replace(numero_cedula, '\D', '', 'g') = regexp_replace(p_cedula, '\D', '', 'g') limit 1;
    if v_pid is null then
      select rol, modalidad_cobro, tarifa, tarifa_hora_extra into o from public.personal where id = x.personal_id;
      insert into public.personal (nombre_completo, numero_cedula, rol, tarifa, modalidad_cobro, tarifa_hora_extra, telefono)
      values (trim(p_nombre), trim(p_cedula), o.rol, o.tarifa, o.modalidad_cobro, o.tarifa_hora_extra, nullif(trim(coalesce(p_telefono, '')), ''))
      returning id into v_pid;
    end if;
  end if;
  if exists (select 1 from public.evento_personal where evento_id = x.evento_id and personal_id = v_pid) then
    raise exception '% ya está en este evento.', (select nombre_completo from public.personal where id = v_pid);
  end if;

  update public.evento_personal set ausente = true where id = x.id;
  delete from public.evento_personal_marcas where evento_personal_id = x.id and origen = 'capitan';
  insert into public.evento_personal (evento_id, personal_id, cupo_id, hora_inicio, hora_fin, estado_pago, notas_pago)
  values (x.evento_id, v_pid, x.cupo_id, x.hora_inicio, x.hora_fin, 'pendiente',
          'Reemplazo de ' || (select nombre_completo from public.personal where id = x.personal_id))
  returning id into v_id;

  insert into public.notificaciones (user_id, titulo, cuerpo, enlace)
  select distinct ur.user_id, 'Reemplazo en un evento',
         format('%s (%s): %s no llegó y lo reemplaza %s.', e.nombre_evento, to_char(e.fecha_evento, 'DD/MM'),
                (select nombre_completo from public.personal where id = x.personal_id), (select nombre_completo from public.personal where id = v_pid)),
         '/personal/asignacion'
  from public.user_roles ur, public.eventos e where e.id = x.evento_id and ur.role in ('personal', 'admin') and ur.user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000');
  return v_id;
end;
$$;

-- ── 2. Pago individual de un turno ──
create or replace function public.fn_pagar_turno_individual(p_evento_personal_id uuid, p_fecha date, p_metodo text,
                                                            p_caja_id uuid default null, p_notas text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; v_liq uuid; j jsonb; v_neto numeric;
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas pagan turnos.' using errcode = '42501';
  end if;
  select ep.*, e.fecha_evento, e.nombre_evento into x from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = p_evento_personal_id for update of ep;
  if not found then raise exception 'Asignación no encontrada.'; end if;
  if x.ausente then raise exception 'Esa persona está marcada como ausente.'; end if;
  if x.estado_pago = 'pagado' then raise exception 'Ese turno ya está pagado.'; end if;
  if p_caja_id is not null and p_metodo <> 'efectivo' then raise exception 'De la caja menor solo sale efectivo.'; end if;

  -- Si estaba en una liquidación en borrador, sale de ahí.
  delete from public.liquidacion_lineas ll using public.liquidaciones l
  where ll.evento_personal_id = x.id and l.id = ll.liquidacion_id and l.estado = 'borrador';
  if exists (select 1 from public.liquidacion_lineas where evento_personal_id = x.id) then
    raise exception 'Ese turno ya está en una liquidación pagada.';
  end if;

  insert into public.liquidaciones (desde, hasta, individual, notas) values (x.fecha_evento, x.fecha_evento, true, 'Pago individual')
  returning id into v_liq;
  j := public.fn_calcular_linea_liquidacion(x.id);
  insert into public.liquidacion_lineas (liquidacion_id, evento_personal_id, personal_id, evento_id, fecha, modalidad, horas, horas_base,
                                         base, pago_extra, recargos, recargos_detalle, avisos)
  values (v_liq, x.id, (j->>'personal_id')::uuid, (j->>'evento_id')::uuid, (j->>'fecha')::date, j->>'modalidad',
          (j->>'horas')::numeric, (j->>'horas_base')::numeric, (j->>'base')::numeric, (j->>'pago_extra')::numeric,
          (j->>'recargos')::numeric, j->'recargos_detalle', array(select jsonb_array_elements_text(j->'avisos')));
  perform public.fn_pagar_liquidacion(v_liq, coalesce(p_fecha, current_date), p_metodo,
                                      'Pago individual · ' || x.nombre_evento || coalesce(' · ' || nullif(trim(p_notas), ''), ''));

  if p_caja_id is not null then
    select sum(monto_total) into v_neto from public.registro_pagos where liquidacion_id = v_liq;
    if public._fn_saldo_caja(p_caja_id) < v_neto then
      raise exception 'La caja menor no alcanza: tiene % y el pago es %.', public._fn_saldo_caja(p_caja_id), v_neto;
    end if;
    insert into public.caja_movimientos (caja_id, fecha, tipo, monto, descripcion, categoria, evento_id, registrado_por)
    values (p_caja_id, coalesce(p_fecha, current_date), 'gasto', v_neto,
            'Pago de turno · ' || (select nombre_completo from public.personal where id = x.personal_id) || ' · ' || x.nombre_evento,
            'nomina', x.evento_id, auth.uid());
  end if;
  return v_liq;
end;
$$;

-- ── 3a. Corrección de un turno pagado ──
create or replace function public.fn_corregir_pago_turno(p_evento_personal_id uuid, p_diferencia numeric, p_motivo text,
                                                         p_fecha date default current_date, p_metodo text default 'transferencia',
                                                         p_cuotas int default 1)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare x record; v_id uuid; v_quien text;
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas corrigen pagos.' using errcode = '42501';
  end if;
  if coalesce(p_diferencia, 0) = 0 then raise exception 'La diferencia no puede ser cero.'; end if;
  if nullif(trim(coalesce(p_motivo, '')), '') is null then raise exception 'Escribe el motivo de la corrección.'; end if;
  select ep.*, e.nombre_evento, e.fecha_evento into x from public.evento_personal ep join public.eventos e on e.id = ep.evento_id where ep.id = p_evento_personal_id for update of ep;
  if not found then raise exception 'Asignación no encontrada.'; end if;
  if x.estado_pago <> 'pagado' then raise exception 'Ese turno no está pagado: ajústalo en la liquidación.'; end if;
  if coalesce(x.pago_calculado, 0) + p_diferencia < 0 then raise exception 'La corrección deja el turno en negativo.'; end if;

  select coalesce(nombre, 'Usuario') into v_quien from public.perfiles where user_id = auth.uid();
  if p_diferencia > 0 then
    insert into public.registro_pagos (empleado_id, fecha_pago, tipo_liquidacion, monto_total, metodo_pago, notas, usuario_liquidador, numero_comprobante)
    values (x.personal_id, coalesce(p_fecha, current_date), 'ajuste', p_diferencia, p_metodo,
            'Corrección del turno ' || x.nombre_evento || ' (' || to_char(x.fecha_evento, 'DD/MM') || ') · ' || trim(p_motivo),
            coalesce(v_quien, 'Usuario'), 'CP-' || lpad(nextval('public.comprobante_pago_seq')::text, 6, '0'))
    returning id into v_id;
  else
    insert into public.personal_anticipos (personal_id, tipo, fecha, monto, cuotas, saldo, evento_personal_id, notas)
    values (x.personal_id, 'correccion', coalesce(p_fecha, current_date), -p_diferencia, greatest(coalesce(p_cuotas, 1), 1), -p_diferencia, x.id,
            'Se le pagó de más en ' || x.nombre_evento || ' · ' || trim(p_motivo))
    returning id into v_id;
  end if;
  perform set_config('selecta.liquidando', 'on', true);
  update public.evento_personal set pago_calculado = coalesce(pago_calculado, 0) + p_diferencia,
         notas_pago = concat_ws(' · ', nullif(notas_pago, ''), 'Corregido ' || to_char(current_date, 'DD/MM') || ': ' || trim(p_motivo))
  where id = x.id;
  perform set_config('selecta.liquidando', 'off', true);
  return v_id;
end;
$$;

-- ── 3b. Reversar una liquidación pagada (sin conciliar con el banco) ──
create or replace function public.fn_reversar_liquidacion(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare l record;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo admin o finanzas reversan una liquidación pagada.' using errcode = '42501';
  end if;
  if nullif(trim(coalesce(p_motivo, '')), '') is null then raise exception 'Escribe el motivo.'; end if;
  select * into l from public.liquidaciones where id = p_id for update;
  if not found or l.estado <> 'pagada' then raise exception 'Solo se reversa una liquidación pagada.'; end if;
  if exists (select 1 from public.banco_movimientos b where b.liquidacion_id = p_id
             or b.registro_pago_ids && array(select id from public.registro_pagos where liquidacion_id = p_id)) then
    raise exception 'Esa liquidación ya está conciliada con el banco: corrige turno por turno.';
  end if;
  if exists (select 1 from public.caja_movimientos c join public.liquidacion_lineas ll on ll.evento_id = c.evento_id
             where ll.liquidacion_id = p_id and c.categoria = 'nomina' and not c.anulado and l.individual) then
    update public.caja_movimientos c set anulado = true, anulado_motivo = 'Liquidación reversada: ' || trim(p_motivo)
    from public.liquidacion_lineas ll join public.personal p on p.id = ll.personal_id
    where ll.liquidacion_id = p_id and c.evento_id = ll.evento_id and c.categoria = 'nomina' and not c.anulado
      and c.descripcion like 'Pago de turno · ' || p.nombre_completo || ' ·%';
  end if;

  perform set_config('selecta.liquidando', 'on', true);
  update public.evento_personal ep set estado_pago = 'pendiente', fecha_pago = null, metodo_pago = null
  from public.liquidacion_lineas ll where ll.liquidacion_id = p_id and ll.evento_personal_id = ep.id;
  perform set_config('selecta.liquidando', 'off', true);
  update public.eventos e set estado_liquidacion = 'pendiente', fecha_liquidacion = null
  where e.id in (select distinct evento_id from public.liquidacion_lineas where liquidacion_id = p_id);
  update public.consumos_internos c set estado = 'por_descontar', descontado_at = null, descontado_por = null
  from public.liquidacion_descuentos d where d.liquidacion_id = p_id and d.consumo_id = c.id;
  update public.personal_anticipos pa set saldo = pa.saldo + x.m, estado = 'activo'
  from (select anticipo_id, sum(monto) m from public.liquidacion_descuentos where liquidacion_id = p_id and anticipo_id is not null group by 1) x
  where pa.id = x.anticipo_id;
  delete from public.registro_pagos where liquidacion_id = p_id;
  update public.liquidaciones set estado = 'borrador', pagada_at = null, pagada_por = null, fecha_pago = null, metodo_pago = null,
         reversada_motivo = trim(p_motivo) || ' (' || to_char(now() at time zone 'America/Bogota', 'DD/MM HH24:MI') || ')'
  where id = p_id;
end;
$$;

-- ── 4. Anticipo o préstamo al trabajador ──
create or replace function public.fn_registrar_anticipo(p_personal_id uuid, p_tipo text, p_monto numeric, p_cuotas int,
                                                        p_fecha date, p_metodo text, p_caja_id uuid default null, p_notas text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_reg uuid; v_quien text; v_nombre text;
begin
  if not public.has_any_role('{admin,personal,finanzas}'::public.user_role[]) then
    raise exception 'Solo personal o finanzas entregan anticipos.' using errcode = '42501';
  end if;
  if p_tipo not in ('anticipo', 'prestamo') then raise exception 'Tipo inválido.'; end if;
  if coalesce(p_monto, 0) <= 0 then raise exception 'El monto tiene que ser mayor que cero.'; end if;
  if p_caja_id is not null and p_metodo <> 'efectivo' then raise exception 'De la caja menor solo sale efectivo.'; end if;
  select nombre_completo into v_nombre from public.personal where id = p_personal_id;
  if v_nombre is null then raise exception 'Persona no encontrada.'; end if;
  if p_caja_id is not null and public._fn_saldo_caja(p_caja_id) < p_monto then
    raise exception 'La caja menor no alcanza: tiene %.', public._fn_saldo_caja(p_caja_id);
  end if;

  insert into public.personal_anticipos (personal_id, tipo, fecha, monto, cuotas, saldo, metodo_pago, caja_id, notas)
  values (p_personal_id, p_tipo, coalesce(p_fecha, current_date), p_monto, case when p_tipo = 'anticipo' then 1 else greatest(coalesce(p_cuotas, 1), 1) end,
          p_monto, p_metodo, p_caja_id, nullif(trim(coalesce(p_notas, '')), ''))
  returning id into v_id;

  select coalesce(nombre, 'Usuario') into v_quien from public.perfiles where user_id = auth.uid();
  insert into public.registro_pagos (empleado_id, fecha_pago, tipo_liquidacion, monto_total, metodo_pago, notas, usuario_liquidador, numero_comprobante, anticipo_id)
  values (p_personal_id, coalesce(p_fecha, current_date), p_tipo, p_monto, p_metodo,
          case p_tipo when 'anticipo' then 'Anticipo' else 'Préstamo' end || coalesce(' · ' || nullif(trim(p_notas), ''), '') || ' · se descuenta en las próximas liquidaciones',
          coalesce(v_quien, 'Usuario'), 'CP-' || lpad(nextval('public.comprobante_pago_seq')::text, 6, '0'), v_id)
  returning id into v_reg;
  update public.personal_anticipos set registro_pago_id = v_reg where id = v_id;

  if p_caja_id is not null then
    insert into public.caja_movimientos (caja_id, fecha, tipo, monto, descripcion, categoria, registrado_por)
    values (p_caja_id, coalesce(p_fecha, current_date), 'gasto', p_monto,
            case p_tipo when 'anticipo' then 'Anticipo · ' else 'Préstamo · ' end || v_nombre, 'nomina', auth.uid());
  end if;
  return v_id;
end;
$$;

create or replace function public.fn_anular_anticipo(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a record;
begin
  if not public.has_any_role('{admin,finanzas}'::public.user_role[]) then
    raise exception 'Solo admin o finanzas anulan un anticipo.' using errcode = '42501';
  end if;
  select * into a from public.personal_anticipos where id = p_id for update;
  if not found or a.estado <> 'activo' then raise exception 'Solo se anula un anticipo activo.'; end if;
  if a.saldo < a.monto then raise exception 'Ya se descontó una parte: no se puede anular.'; end if;
  update public.personal_anticipos set estado = 'anulado', saldo = 0, notas = concat_ws(' · ', notas, 'Anulado: ' || trim(coalesce(p_motivo, ''))) where id = p_id;
  if a.registro_pago_id is not null then
    delete from public.registro_pagos where id = a.registro_pago_id
      and not exists (select 1 from public.banco_movimientos b where a.registro_pago_id = any(b.registro_pago_ids));
  end if;
  update public.caja_movimientos set anulado = true, anulado_motivo = 'Anticipo anulado'
  where a.caja_id is not null and caja_id = a.caja_id and categoria = 'nomina' and not anulado and fecha = a.fecha and monto = a.monto
    and id = (select id from public.caja_movimientos where caja_id = a.caja_id and categoria = 'nomina' and not anulado and fecha = a.fecha and monto = a.monto order by created_at limit 1);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['fn_reemplazar_personal(uuid,uuid,text,text,text)', 'fn_pagar_turno_individual(uuid,date,text,uuid,text)',
                           'fn_corregir_pago_turno(uuid,numeric,text,date,text,integer)', 'fn_reversar_liquidacion(uuid,text)',
                           'fn_registrar_anticipo(uuid,text,numeric,integer,date,text,uuid,text)', 'fn_anular_anticipo(uuid,text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
