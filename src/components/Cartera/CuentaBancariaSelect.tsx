import { useQuery } from "@tanstack/react-query";
import { listarCuentas } from "@/integrations/supabase/apiConciliacion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const SIN_CUENTA = "__sin__";

/**
 * Recorrido #22 · a qué cuenta del banco entró un pago (lo usa la conciliación).
 * Si solo hay una cuenta activa, viene puesta.
 */
export function CuentaBancariaSelect({
  value,
  onChange,
  id,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  id?: string;
}) {
  const { data: cuentas = [] } = useQuery({ queryKey: ["cuentas-bancarias"], queryFn: listarCuentas, staleTime: 5 * 60_000 });
  const activas = cuentas.filter((c) => c.activo);
  if (value == null && activas.length === 1) queueMicrotask(() => onChange(activas[0].id));
  return (
    <Select value={value ?? SIN_CUENTA} onValueChange={(v) => onChange(v === SIN_CUENTA ? null : v)}>
      <SelectTrigger id={id} aria-label="Cuenta bancaria" className="h-10">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={SIN_CUENTA}>{activas.length ? "Sin indicar" : "No hay cuentas registradas"}</SelectItem>
        {activas.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.banco} · {c.numero}
            {c.nombre ? ` (${c.nombre})` : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
