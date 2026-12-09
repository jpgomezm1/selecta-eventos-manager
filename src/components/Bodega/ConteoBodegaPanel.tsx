import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { comparacionConteos, estadoConteos, registrarConteoBodega } from "@/integrations/supabase/apiConteos";
import { conteoDetalle } from "@/integrations/supabase/apiConteos";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { perdidos } from "@/lib/colaConteos";
import { formatNumero } from "@/lib/formato";
import { cn } from "@/lib/utils";

const fechaHora = (s: string) => new Date(s).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });

/**
 * Conteo al llegar a bodega (F1.3.8): es el único conteo del regreso (el menaje
 * no se cuenta en el lugar del evento) y es la devolución oficial.
 */
export function ConteoBodegaPanel({ remisionId, puedeContar }: { remisionId: string; puedeContar: boolean }) {
  const qc = useQueryClient();
  const estado = useQuery({ queryKey: ["conteos-estado", remisionId], queryFn: () => estadoConteos(remisionId) });
  const comp = useQuery({ queryKey: ["conteos-comparacion", remisionId], queryFn: () => comparacionConteos(remisionId) });
  const det = useQuery({ queryKey: ["conteo-detalle", remisionId], queryFn: () => conteoDetalle(remisionId) });
  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState<Record<string, { buenos: string; rotos: string }>>({});
  const [quien, setQuien] = useState("");

  const guardar = useMutation({
    mutationFn: () =>
      registrarConteoBodega(
        remisionId,
        (det.data ?? []).map((i) => ({ menaje_id: i.menaje_id, buenos: Number(filas[i.menaje_id]?.buenos || 0), rotos: Number(filas[i.menaje_id]?.rotos || 0) })),
        quien
      ),
    onSuccess: (r) => {
      ["conteos-estado", "conteos-comparacion"].forEach((k) => qc.invalidateQueries({ queryKey: [k, remisionId] }));
      qc.invalidateQueries({ queryKey: ["menaje-catalogo"] });
      setAbierto(false);
      if (r.faltantes) toast.warning("Devolución registrada con faltantes: se avisó", { description: r.faltantes });
      else toast.success("Devolución registrada: todo volvió completo");
    },
    onError: (e) => toast.error("No se pudo guardar el conteo", { description: mensajeError(e) }),
  });

  if (estado.isLoading || comp.isLoading) return null;
  const bodega = estado.data?.bodega;
  const items = det.data ?? [];

  if (bodega) {
    const filasComp = comp.data ?? [];
    return (
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-foreground">Devolución</h2>
            <p className="text-[13px] text-muted-foreground">
              Contado en bodega por {bodega.contado_nombre} · {fechaHora(bodega.contado_at)}
            </p>
          </div>
        </div>
        <div>
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="h-9 px-1 text-[12px] font-medium text-muted-foreground">Ítem</TableHead>
                <TableHead className="h-9 px-1 text-right text-[12px] font-medium text-muted-foreground">Salió</TableHead>
                <TableHead className="h-9 px-1 text-right text-[12px] font-medium text-muted-foreground">Volvió (b/r/p)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filasComp.map((f) => (
                <TableRow key={f.menaje_id} className="border-border">
                  <TableCell className="px-1 py-2.5 text-[13px]">{f.nombre}</TableCell>
                  <TableCell className="px-1 py-2.5 text-right text-[13px] tabular-nums">{formatNumero(f.despachado)}</TableCell>
                  <TableCell className={cn("px-1 py-2.5 text-right text-[13px] tabular-nums", (f.bodega_rotos ?? 0) + (f.bodega_perdidos ?? 0) > 0 && "text-warning")}>
                    {f.bodega_buenos} / {f.bodega_rotos} / {f.bodega_perdidos}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-[12px] text-muted-foreground">b = buenos · r = rotos · p = perdidos. Lo roto y lo perdido ya se descontó del inventario.</p>
      </section>
    );
  }

  if (!puedeContar) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Falta el conteo al llegar a bodega.
      </p>
    );
  }

  if (!abierto) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-foreground">Devolución</h2>
          <p className="text-[13px] text-muted-foreground">
            Cuando el menaje llegue a bodega, cuéntalo: es la devolución oficial del evento.
          </p>
        </div>
        <Button className="h-11 w-full sm:h-10 sm:w-auto" onClick={() => setAbierto(true)}>
          <PackageCheck className="mr-2 h-4 w-4" />Contar al llegar
        </Button>
      </section>
    );
  }

  const valor = (id: string) => ({ buenos: filas[id]?.buenos ?? "", rotos: filas[id]?.rotos ?? "" });
  const contados = items.filter((i) => valor(i.menaje_id).buenos !== "").length;
  const excede = items.some((i) => Number(valor(i.menaje_id).buenos || 0) + Number(valor(i.menaje_id).rotos || 0) > i.despachado);
  const listo = contados === items.length && items.length > 0 && !excede && quien.trim();

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">Conteo al llegar a bodega</h2>
        <p className="text-[13px] text-muted-foreground">
          Cuenta lo que llegó. Esto registra la devolución y descuenta lo roto y lo perdido.
        </p>
      </div>
      <ul className="divide-y divide-border border-y border-border">
        {items.map((i) => {
          const v = valor(i.menaje_id);
          const per = v.buenos === "" ? null : perdidos({ despachado: i.despachado, buenos: Number(v.buenos), rotos: Number(v.rotos || 0) });
          return (
            <li key={i.menaje_id} className="grid grid-cols-2 items-center gap-2 px-1 py-3 text-sm sm:flex sm:flex-wrap sm:gap-3 sm:py-2">
              <span className="col-span-2 min-w-0 sm:flex-1">
                <span className="text-[15px] font-medium sm:text-sm sm:font-normal">{i.nombre}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  Salieron {formatNumero(i.despachado)}
                  {per ? <span className="text-warning"> · {per} perdidos</span> : null}
                </span>
              </span>
              <Button className="col-span-2 h-11 sm:col-span-1 sm:h-9" variant="outline" onClick={() => setFilas((x) => ({ ...x, [i.menaje_id]: { buenos: String(i.despachado), rotos: "" } }))}>
                <Check className="mr-1 h-3.5 w-3.5" />Todo llegó bien
              </Button>
              <Input aria-label={`Buenos de ${i.nombre}`} placeholder="Buenos" inputMode="numeric" className="h-11 text-right text-base tabular-nums sm:h-9 sm:w-20 sm:text-sm" value={v.buenos}
                onChange={(e) => setFilas((x) => ({ ...x, [i.menaje_id]: { ...v, buenos: e.target.value.replace(/\D/g, "") } }))} />
              <Input aria-label={`Rotos de ${i.nombre}`} placeholder="Rotos" inputMode="numeric" className="h-11 text-right text-base tabular-nums sm:h-9 sm:w-20 sm:text-sm" value={v.rotos}
                onChange={(e) => setFilas((x) => ({ ...x, [i.menaje_id]: { ...v, rotos: e.target.value.replace(/\D/g, "") } }))} />
            </li>
          );
        })}
      </ul>
      {excede && <p className="text-sm text-destructive">Hay ítems donde buenos y rotos suman más de lo que salió.</p>}
      <div className="max-w-sm space-y-1.5">
        <Label htmlFor="cb-quien">Quién cuenta *</Label>
        <Input id="cb-quien" className="h-11 text-base sm:h-10 sm:text-sm" value={quien} onChange={(e) => setQuien(e.target.value)} placeholder="Nombre completo" />
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" className="h-11 sm:h-10" onClick={() => setAbierto(false)}>Cancelar</Button>
        <Button
          className="h-11 sm:h-10"
          disabled={!listo || guardar.isPending}
          onClick={async () => {
            // Recorrido #102 · la confirmación resume lo que se va a registrar
            const n = (k: "buenos" | "rotos") => items.reduce((s, i) => s + Number(valor(i.menaje_id)[k] || 0), 0);
            const salio = items.reduce((s, i) => s + i.despachado, 0);
            const buenos = n("buenos"), rotos = n("rotos"), faltan = Math.max(salio - buenos - rotos, 0);
            if (await confirmar({
              title: "¿Registrar la devolución con este conteo?",
              description: `Salieron ${formatNumero(salio)}: vuelven ${formatNumero(buenos)} buenos, ${formatNumero(rotos)} rotos y faltan ${formatNumero(faltan)}. Lo roto y lo perdido se descuenta del inventario y se cobra al cierre. No se puede repetir.`,
              confirmText: "Registrar devolución",
            }))
              guardar.mutate();
          }}
        >
          {guardar.isPending ? "Guardando…" : "Registrar devolución"}
        </Button>
      </div>
    </section>
  );
}
