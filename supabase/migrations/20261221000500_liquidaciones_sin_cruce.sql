-- QA 21-dic, hallazgo 17 (decisión de JP): un periodo de liquidación no puede cruzarse con otro.
-- Las individuales ("Pagar este turno") quedan por fuera: pagan un solo turno.
create or replace function public.tg_liquidacion_sin_cruce()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare o record;
begin
  if new.individual then return new; end if;
  select l.desde, l.hasta, l.estado into o
    from public.liquidaciones l
   where l.id <> new.id and not l.individual and coalesce(l.estado, '') <> 'anulada'
     and daterange(l.desde, l.hasta, '[]') && daterange(new.desde, new.hasta, '[]')
   order by l.desde limit 1;
  if found then
    raise exception 'Ese periodo se cruza con la liquidación del % al % (%). Elige fechas que no se crucen; para un pago suelto usa "Pagar este turno".',
      to_char(o.desde, 'DD/MM'), to_char(o.hasta, 'DD/MM'), o.estado using errcode = '23P01';
  end if;
  return new;
end $$;
revoke execute on function public.tg_liquidacion_sin_cruce() from public, anon, authenticated;

drop trigger if exists liquidacion_sin_cruce on public.liquidaciones;
create trigger liquidacion_sin_cruce before insert or update of desde, hasta, individual on public.liquidaciones
  for each row execute function public.tg_liquidacion_sin_cruce();
