-- T.1.2 · Pruebas de base de datos: permisos por rol (RLS) y RPC críticas.
--
-- Cómo correrla: pegar el archivo completo en el SQL Editor de Supabase (o por el MCP). Todo corre en un
-- solo bloque que TERMINA SIEMPRE CON UN ERROR a propósito, para que Postgres deshaga los datos de prueba:
--   · "RESULTADO OK: …"  → todas las pruebas pasaron (nada quedó guardado).
--   · "FALLA: …"         → la primera prueba que falló, con lo que se esperaba.
-- Usa datos con prefijo [E2E] y los usuarios de prueba existentes por rol (no crea usuarios).

do $$
declare
  u_admin uuid; u_com uuid; u_fin uuid; u_cond uuid; u_bod uuid;
  emp uuid; cli uuid; prov uuid; ev uuid; fac uuid; cxp uuid; res uuid; men uuid; apr uuid; c int; e text;
  ok int := 0;
begin
  select user_id into u_admin from user_roles where role = 'admin' limit 1;
  select user_id into u_com from user_roles where role = 'comercial' limit 1;
  select user_id into u_fin from user_roles where role = 'finanzas' limit 1;
  select user_id into u_cond from user_roles where role = 'conductor' limit 1;
  select user_id into u_bod from user_roles where role = 'bodega' limit 1;
  if u_admin is null or u_com is null or u_fin is null or u_cond is null or u_bod is null then
    raise exception 'FALLA: faltan usuarios de prueba por rol (admin, comercial, finanzas, conductor, bodega)';
  end if;

  -- Datos [E2E] (como dueño de la base: sin RLS).
  perform set_config('selecta.cambio_estado', 'on', true);
  select id into emp from empresas_emisoras where activo limit 1;
  insert into clientes (nombre) values ('[E2E] Cliente pruebas BD') returning id into cli;
  insert into proveedores (nombre, condicion_pago, dias_credito) values ('[E2E] Proveedor pruebas BD', 'contado', 0) returning id into prov;
  insert into eventos (nombre_evento, ubicacion, fecha_evento, hora_inicio, estado) values ('[E2E] Evento pruebas BD', 'Forest', current_date + 40, '19:00', 'tentativo') returning id into ev;
  insert into facturas_venta (empresa_emisora_id, cliente_id, evento_id, numero, fecha_emision, dias_credito, valor_total)
  values (emp, cli, ev, '[E2E]-0001', current_date, 30, 1000000) returning id into fac;
  insert into cuentas_por_pagar (proveedor_id, origen, fecha_factura, monto, vencimiento, estado)
  values (prov, 'gasto', current_date, 50000, current_date, 'pendiente') returning id into cxp;

  ---------------------------------------------------------------- RLS por rol
  execute 'set local role anon';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  -- Sin sesión: cada tabla debe dar 0 filas o negar el permiso (las dos cosas son acceso negado).
  foreach e in array array['clientes', 'cotizaciones', 'eventos', 'facturas_venta', 'cuentas_por_pagar', 'personal'] loop
    begin
      execute format('select count(*) from public.%I', e) into c;
      if c <> 0 then raise exception 'FALLA RLS: anónimo ve % filas de % (esperado 0)', c, e; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  ok := ok + 1;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', u_cond, 'role', 'authenticated')::text, true);
  select (select count(*) from facturas_venta) + (select count(*) from cuentas_por_pagar) into c;
  if c <> 0 then raise exception 'FALLA RLS: conductor ve % facturas o cuentas por pagar (esperado 0)', c; end if;
  ok := ok + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', u_com, 'role', 'authenticated')::text, true);
  select count(*) into c from cuentas_por_pagar where id = cxp;
  if c <> 0 then raise exception 'FALLA RLS: comercial ve cuentas por pagar (esperado 0)'; end if;
  select count(*) into c from clientes where id = cli;
  if c <> 1 then raise exception 'FALLA RLS: comercial no ve el cliente (esperado 1)'; end if;
  ok := ok + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role', 'authenticated')::text, true);
  select (select count(*) from facturas_venta where id = fac) + (select count(*) from cuentas_por_pagar where id = cxp) into c;
  if c <> 2 then raise exception 'FALLA RLS: finanzas no ve la factura y la cuenta por pagar (vio %, esperado 2)', c; end if;
  ok := ok + 1;

  -- Escritura directa bloqueada: un comercial no puede cambiar el monto de una factura.
  perform set_config('request.jwt.claims', json_build_object('sub', u_com, 'role', 'authenticated')::text, true);
  update facturas_venta set valor_total = 1 where id = fac;
  get diagnostics c = row_count;
  if c <> 0 then raise exception 'FALLA RLS: comercial pudo modificar una factura'; end if;
  ok := ok + 1;

  execute 'reset role';

  ---------------------------------------------------------------- Abonos
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role', 'authenticated')::text, true);
  insert into factura_abonos (factura_id, fecha, monto, metodo) values (fac, current_date, 600000, 'transferencia');
  begin
    insert into factura_abonos (factura_id, fecha, monto, metodo) values (fac, current_date, 500000, 'transferencia');
    raise exception 'FALLA ABONOS: se aceptó un abono mayor que el saldo';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    insert into factura_abonos (factura_id, fecha, monto, metodo) values (fac, current_date, 0, 'transferencia');
    raise exception 'FALLA ABONOS: se aceptó un abono en cero';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  select saldo into c from v_cartera_facturas where id = fac;
  if c <> 400000 then raise exception 'FALLA ABONOS: el saldo quedó en % (esperado 400.000)', c; end if;
  ok := ok + 1;

  ---------------------------------------------------------------- Reservas de menaje
  select id into men from menaje_catalogo where activo and stock_total > 0 order by stock_total limit 1;
  insert into menaje_reservas (evento_id, fecha_inicio, fecha_fin, estado) values (ev, current_date + 40, current_date + 41, 'borrador') returning id into res;
  begin
    insert into menaje_reserva_items (reserva_id, menaje_id, cantidad)
    select res, men, stock_total + 1 from menaje_catalogo where id = men;
    raise exception 'FALLA RESERVAS: se reservó más que el inventario';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  insert into menaje_reserva_items (reserva_id, menaje_id, cantidad) values (res, men, 1);
  ok := ok + 1;

  ---------------------------------------------------------------- Aprobaciones
  perform set_config('request.jwt.claims', json_build_object('sub', u_com, 'role', 'authenticated')::text, true);
  apr := fn_solicitar_aprobacion('descuento', 'evento', ev, '[E2E] descuento de prueba', '{}'::jsonb, '{}'::jsonb);
  begin
    perform fn_resolver_aprobacion(apr, 'aprobada', 'yo mismo');
    raise exception 'FALLA APROBACIONES: un comercial aprobó su propia solicitud';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  ok := ok + 1;

  ---------------------------------------------------------------- Máquina de estados del evento
  perform set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  begin
    perform fn_cambiar_estado_evento(ev, 'facturado', '[E2E]');
    raise exception 'FALLA ESTADOS: un evento tentativo pasó directo a facturado';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  perform fn_cambiar_estado_evento(ev, 'confirmado', '[E2E]');
  if (select estado from eventos where id = ev) <> 'confirmado' then raise exception 'FALLA ESTADOS: tentativo → confirmado no se aplicó'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_bod, 'role', 'authenticated')::text, true);
  begin
    perform fn_cambiar_estado_evento(ev, 'cancelado', '[E2E]');
    raise exception 'FALLA ESTADOS: bodega canceló un evento';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  ok := ok + 1;

  raise exception 'RESULTADO OK: % de 9 grupos de pruebas pasaron (datos de prueba deshechos)', ok;
end $$;
