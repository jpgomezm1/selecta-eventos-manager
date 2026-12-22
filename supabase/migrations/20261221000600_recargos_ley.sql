-- QA 21-dic, hallazgo 16 (decisión de JP): recargos encendidos con la ley colombiana.
-- Nocturno 35 % (19:00 a 06:00, Ley 2466 de 2025). Dominical y festivo 90 % desde el 1-jul-2026
-- (sube a 100 % el 1-jul-2027: cambiarlo ese día). La jornada nocturna ya incluye la noche: sin recargo nocturno.
update public.recargos_reglas set activo = true, updated_at = now() where tipo = 'nocturno' and modalidad_cobro <> 'jornada_nocturna';
update public.recargos_reglas set activo = false, updated_at = now() where tipo = 'nocturno' and modalidad_cobro = 'jornada_nocturna';
update public.recargos_reglas set pct = 90, activo = true, updated_at = now() where tipo in ('dominical', 'festivo');
