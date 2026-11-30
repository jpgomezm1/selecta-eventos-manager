import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Check, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
 * Conteo al llegar a bodega (F1.3.8): a ciegas (no muestra lo contado en el
 * sitio) y es la devolución oficial. Después muestra la comparación.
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
      if (r.diferencias) toast.warning("Conteo guardado con diferencias frente al sitio: se avisó", { description: r.diferencias });
      else if (r.faltantes) toast.warning("Devolución registrada con faltantes: se avisó", { description: r.faltantes });
      else toast.success("Devolución registrada: todo volvió completo");
    },
    onError: (e) => toast.error("No se pudo guardar el conteo", { description: mensajeError(e) }),
  });

  if (estado.isLoading || comp.isLoading) return null;
  const sitio = estado.data?.sitio;
  const bodega = estado.data?.bodega;
  const items = det.data ?? [];

  if (bodega) {
    const filasComp = comp.data ?? [];
    const conDif = filasComp.filter((f) => f.diferencia).length;
    return (
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="kicker text-muted-foreground">Devolución</p>
            <p className="text-sm">
              Contado en bodega por {bodega.contado_nombre} · {fechaHora(bodega.contado_at)}
              {sitio ? ` · en el sitio por ${sitio.contado_nombre}` : " · sin conteo en el sitio"}
            </p>
          </div>
          {conDif > 0 && (
            <span className="inline-flex items-center gap-1 text-sm text-warning">
              <AlertTriangle className="h-4 w-4" />
              {conDif} {conDif === 1 ? "diferencia" : "diferencias"} con el sitio
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ítem</TableHead>
                <TableHead className="text-right">Salió</TableHead>
                <TableHead className="text-right">Sitio (b/r/p)</TableHead>
                <TableHead className="text-right">Bodega (b/r/p)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filasComp.map((f) => (
                <TableRow key={f.menaje_id} className={cn(f.diferencia && "bg-warning/10")}>
                  <TableCell>{f.nombre}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumero(f.despachado)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {f.sitio_buenos == null ? "—" : `${f.sitio_buenos} / ${f.sitio_rotos} / ${f.sitio_perdidos}`}
                  </TableCell>
                  <TableCell className={cn("text-right tabular-nums", (f.bodega_rotos ?? 0) + (f.bodega_perdidos ?? 0) > 0 && "text-warning")}>
                    {f.bodega_buenos} / {f.bodega_rotos} / {f.bodega_perdidos}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">b = buenos · r = rotos · p = perdidos. Lo roto y lo perdido ya se descontó del inventario.</p>
      </Card>
    );
  }

  if (!puedeContar) {
    return (
      <Card className="p-4 text-sm text-muted-foreground">
        {sitio ? `Contado en el sitio por ${sitio.contado_nombre}. ` : "Sin conteo en el sitio todavía. "}Falta el conteo al llegar a bodega.
      </Card>
    );
  }

  if (!abierto) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <p className="text-sm">
          {sitio
            ? `En el sitio contó ${sitio.contado_nombre} (${fechaHora(sitio.contado_at)}). Cuando llegue a bodega, cuéntalo de nuevo.`
            : "Todavía no hay conteo en el sitio. Puedes contar al llegar a bodega igual."}
        </p>
        <Button onClick={() => setAbierto(true)}>
          <PackageCheck className="mr-2 h-4 w-4" />Contar al llegar
        </Button>
      </Card>
    );
  }

  const valor = (id: string) => ({ buenos: filas[id]?.buenos ?? "", rotos: filas[id]?.rotos ?? "" });
  const contados = items.filter((i) => valor(i.menaje_id).buenos !== "").length;
  const excede = items.some((i) => Number(valor(i.menaje_id).buenos || 0) + Number(valor(i.menaje_id).rotos || 0) > i.despachado);
  const listo = contados === items.length && items.length > 0 && !excede && quien.trim();

  return (
    <Card className="space-y-4 p-4">
      <div>
        <p className="kicker text-muted-foreground">Conteo al llegar a bodega</p>
        <p className="text-sm text-muted-foreground">
          Cuenta lo que llegó sin mirar el conteo del sitio: al guardar se comparan. Esto registra la devolución y descuenta lo roto y lo perdido.
        </p>
      </div>
      <ul className="divide-y divide-border rounded-md border border-border">
        {items.map((i) => {
          const v = valor(i.menaje_id);
          const per = v.buenos === "" ? null : perdidos({ despachado: i.despachado, buenos: Number(v.buenos), rotos: Number(v.rotos || 0) });
          return (
            <li key={i.menaje_id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                {i.nombre}
                <span className="block text-xs text-muted-foreground tabular-nums">Salieron {formatNumero(i.despachado)}</span>
              </span>
              <Button size="sm" variant="outline" onClick={() => setFilas((x) => ({ ...x, [i.menaje_id]: { buenos: String(i.despachado), rotos: "" } }))}>
                <Check className="mr-1 h-3.5 w-3.5" />Completo
              </Button>
              <Input aria-label={`Buenos de ${i.nombre}`} placeholder="Buenos" inputMode="numeric" className="h-9 w-20 text-right tabular-nums" value={v.buenos}
                onChange={(e) => setFilas((x) => ({ ...x, [i.menaje_id]: { ...v, buenos: e.target.value.replace(/\D/g, "") } }))} />
              <Input aria-label={`Rotos de ${i.nombre}`} placeholder="Rotos" inputMode="numeric" className="h-9 w-20 text-right tabular-nums" value={v.rotos}
                onChange={(e) => setFilas((x) => ({ ...x, [i.menaje_id]: { ...v, rotos: e.target.value.replace(/\D/g, "") } }))} />
              <span className={cn("w-24 text-right text-xs tabular-nums", per ? "text-warning" : "text-muted-foreground")}>
                {per == null ? "" : `${per} perdidos`}
              </span>
            </li>
          );
        })}
      </ul>
      {excede && <p className="text-sm text-destructive">Hay ítems donde buenos y rotos suman más de lo que salió.</p>}
      <div className="max-w-sm space-y-1.5">
        <Label htmlFor="cb-quien">Quién cuenta *</Label>
        <Input id="cb-quien" value={quien} onChange={(e) => setQuien(e.target.value)} placeholder="Nombre completo" />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setAbierto(false)}>Cancelar</Button>
        <Button
          disabled={!listo || guardar.isPending}
          onClick={async () => {
            if (await confirmar({ title: "¿Registrar la devolución con este conteo?", description: "Lo roto y lo perdido se descuenta del inventario. No se puede repetir.", confirmText: "Registrar devolución" }))
              guardar.mutate();
          }}
        >
          {guardar.isPending ? "Guardando…" : "Registrar devolución"}
        </Button>
      </div>
    </Card>
  );
}
