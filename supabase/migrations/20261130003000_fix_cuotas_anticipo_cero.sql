-- fn_generar_cuotas_evento creaba la cuota de anticipo aunque diera $0 (cliente
-- con pct_anticipo = 0 o total mínimo) y el check monto > 0 rompía la creación
-- del evento. Ahora el anticipo de $0 no genera cuota; el saldo sí.
do $mig$
declare v_def text;
begin
  select pg_get_functiondef('public.fn_generar_cuotas_evento(uuid)'::regprocedure) into v_def;
  if position('if v_anticipo > 0 then' in v_def) > 0 then return; end if;
  v_def := replace(v_def,
    E'      v_anticipo := round(v_total * v_pct / 100);\n      insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)\n      values (p_evento_id, ''anticipo'', v_anticipo, v_f_anticipo);\n      if v_total - v_anticipo > 0 then\n        insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)\n        values (p_evento_id, ''saldo'', v_total - v_anticipo, v_f_saldo);\n        n := 2;\n      else\n        n := 1;\n      end if;',
    E'      v_anticipo := round(v_total * v_pct / 100);\n      -- Anticipo de $0 (cliente con 0 % o total mínimo): no hay cuota de anticipo.\n      if v_anticipo > 0 then\n        insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)\n        values (p_evento_id, ''anticipo'', v_anticipo, v_f_anticipo);\n        n := 1;\n      end if;\n      if v_total - v_anticipo > 0 then\n        insert into public.evento_cuotas (evento_id, tipo, monto, fecha_limite)\n        values (p_evento_id, ''saldo'', v_total - v_anticipo, v_f_saldo);\n        n := n + 1;\n      end if;');
  if position('if v_anticipo > 0 then' in v_def) = 0 then
    raise exception 'No se encontró el bloque del anticipo en fn_generar_cuotas_evento';
  end if;
  execute v_def;
end
$mig$;
