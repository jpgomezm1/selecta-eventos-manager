import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Segmentado, TABLA } from "@/components/Layout/Segmentado";
import { EstadoPunto, type TonoEstado } from "@/components/Layout/EstadoPunto";
import { cn } from "@/lib/utils";
import { RIESGO_LABEL, type EstadoRiesgo, type ResumenCartera } from "@/types/cartera";
import { money, pct } from "./formato";

/**
 * Matriz de cartera por edades — la hoja «Cartera por Edades» de su planilla,
 * con la de «Riesgo Crítico» como un filtro en vez de una pestaña aparte: son
 * la misma tabla, y tenerlas separadas obliga a cruzar dos vistas a mano.
 *
 * El estado de riesgo lo calcula el SQL (`fn_cartera_resumen`), no este
 * componente: si la regla vive en la pantalla, un export o un PDF la contradice.
 */

interface Props {
  resumen: ResumenCartera;
}

const TONO_RIESGO: Record<EstadoRiesgo, TonoEstado> = {
  SANO: "primary",
  VIGILANCIA: "warning",
  CRITICO: "destructive",
};

type Filtro = "todos" | EstadoRiesgo;

export default function MatrizEdades({ resumen }: Props) {
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");

  const conteos = useMemo(() => {
    const c = { todos: resumen.por_cliente.length, SANO: 0, VIGILANCIA: 0, CRITICO: 0 };
    for (const f of resumen.por_cliente) c[f.estado_riesgo] += 1;
    return c;
  }, [resumen]);

  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return resumen.por_cliente.filter((f) => {
      if (filtro !== "todos" && f.estado_riesgo !== filtro) return false;
      if (!q) return true;
      return (
        f.nombre.toLowerCase().includes(q) ||
        (f.documento ?? "").toLowerCase().includes(q)
      );
    });
  }, [resumen, busqueda, filtro]);

  const totalFiltrado = filas.reduce((s, f) => s + f.total, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar cliente o NIT…"
            className="h-9 pl-9"
          />
        </div>
        <Segmentado
          ariaLabel="Riesgo"
          valor={filtro}
          onChange={setFiltro}
          opciones={(["todos", "CRITICO", "VIGILANCIA", "SANO"] as const).map((f) => ({
            valor: f,
            label: f === "todos" ? "Todos" : RIESGO_LABEL[f],
            conteo: conteos[f],
          }))}
        />
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className={TABLA.filaCabecera}>
              <TableHead className={TABLA.th}>Cliente</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Total</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Corriente</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>Hasta 60</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>61–90</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>&gt; 90</TableHead>
              <TableHead className={cn(TABLA.th, "text-right")}>% vencido</TableHead>
              <TableHead className={TABLA.th}>Riesgo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((f) => (
              <TableRow key={f.cliente_id}>
                <TableCell className={TABLA.td}>
                  <div className="max-w-[22rem] truncate font-medium">{f.nombre}</div>
                  <div className="text-xs text-muted-foreground">
                    {f.documento ?? "sin documento"} · {f.emisora}
                  </div>
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right font-semibold tabular-nums")}>{money(f.total)}</TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums text-muted-foreground")}>
                  {f.corriente > 0 ? money(f.corriente) : "—"}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums")}>
                  {f.t31_60 > 0 ? money(f.t31_60) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums")}>
                  {f.t61_90 > 0 ? money(f.t61_90) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums text-destructive")}>
                  {f.t_mas_90 > 0 ? money(f.t_mas_90) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className={cn(TABLA.td, "text-right tabular-nums")}>{pct(f.pct_vencido)}</TableCell>
                <TableCell className={TABLA.td}>
                  <EstadoPunto tono={TONO_RIESGO[f.estado_riesgo]}>{RIESGO_LABEL[f.estado_riesgo]}</EstadoPunto>
                </TableCell>
              </TableRow>
            ))}
            {filas.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  Ningún cliente coincide con el filtro.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {filas.length > 0 && (
        <p className="text-[13px] tabular-nums text-muted-foreground">
          {filas.length} {filas.length === 1 ? "cliente" : "clientes"} · {money(totalFiltrado)}
          {filtro !== "todos" && ` de ${money(resumen.totales.cartera_total)} totales`}
        </p>
      )}

      {filas.length > 0 && filtro === "todos" && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => setFiltro("CRITICO")}
        >
          Ver solo los {conteos.CRITICO} en riesgo crítico
        </Button>
      )}
    </div>
  );
}
