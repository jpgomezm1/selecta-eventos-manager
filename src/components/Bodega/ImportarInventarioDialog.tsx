import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { importarInventario } from "@/integrations/supabase/apiMenaje";
import { mensajeError } from "@/lib/errores";
import {
  COLUMNAS_PLANTILLA,
  EJEMPLO_PLANTILLA,
  leerFilasInventario,
  type FilaInventario,
} from "@/lib/importarInventario";
import { TIPOS_BODEGA } from "@/types/menaje";

function descargarPlantilla() {
  const wb = XLSX.utils.book_new();
  const hoja = XLSX.utils.json_to_sheet([EJEMPLO_PLANTILLA], { header: [...COLUMNAS_PLANTILLA] });
  hoja["!cols"] = COLUMNAS_PLANTILLA.map((c) => ({ wch: Math.max(14, c.length + 2) }));
  XLSX.utils.book_append_sheet(wb, hoja, "Inventario");
  const ayuda = XLSX.utils.aoa_to_sheet([
    ["Columna", "Qué va"],
    ["Nombre", "Obligatorio. Si ya existe en la app, se actualiza en vez de duplicarse."],
    ["Tipo", TIPOS_BODEGA.map((t) => t.label).join(", ") + ". Vacío = Menaje."],
    ["Cantidad total", "Obligatorio. Unidades que hay en bodega (entero)."],
    ["Precio alquiler / Costo reposición", "En pesos. Vacío no cambia lo que ya estaba."],
    ["Embalaje / Unidades por embalaje", "Ej: canasta de 25 copas."],
    ["Volumen y peso del embalaje", "Para calcular el transporte. Decimales con coma o punto."],
    ["Días de lavado", "Vacío = el parámetro general (24 h)."],
  ]);
  ayuda["!cols"] = [{ wch: 34 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, ayuda, "Cómo llenarla");
  XLSX.writeFile(wb, "plantilla-inventario-bodega.xlsx");
}

/** Carga masiva del inventario de bodega desde Excel (F1.3.2). */
export function ImportarInventarioDialog() {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [archivo, setArchivo] = useState("");
  const [validas, setValidas] = useState<FilaInventario[]>([]);
  const [errores, setErrores] = useState<Array<{ fila: number; mensaje: string }>>([]);

  const leer = async (file: File) => {
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const hoja = wb.Sheets[wb.SheetNames[0]];
      const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(hoja, { defval: "" });
      const r = leerFilasInventario(filas);
      setArchivo(file.name);
      setValidas(r.validas);
      setErrores(r.errores);
    } catch (e) {
      toast.error("No se pudo leer el archivo", { description: mensajeError(e) });
    }
  };

  const importar = useMutation({
    mutationFn: () => importarInventario(validas),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["menaje-catalogo"] });
      toast.success(`Inventario importado: ${r.creados} nuevos, ${r.actualizados} actualizados`);
      setAbierto(false);
      setArchivo("");
      setValidas([]);
      setErrores([]);
    },
    onError: (e) => toast.error("No se pudo importar", { description: mensajeError(e) }),
  });

  return (
    <>
      <Button variant="outline" onClick={() => setAbierto(true)}>
        <FileSpreadsheet className="mr-2 h-4 w-4" />
        Importar Excel
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Importar inventario de bodega</DialogTitle>
            <DialogDescription>
              Descarga la plantilla, llénala y súbela. Lo que ya existe por nombre se actualiza; lo nuevo se crea.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={descargarPlantilla}>
              <Download className="mr-2 h-4 w-4" />
              Descargar plantilla
            </Button>
            <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
              <Upload className="mr-2 h-4 w-4" />
              Elegir archivo
            </Button>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              aria-label="Archivo de inventario"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) leer(f);
                e.target.value = "";
              }}
            />
          </div>

          {archivo && (
            <div className="space-y-2 text-sm" role="status">
              <p>
                <span className="font-medium">{archivo}</span>: {validas.length}{" "}
                {validas.length === 1 ? "fila lista" : "filas listas"}
                {errores.length > 0 && `, ${errores.length} con error`}.
              </p>
              {errores.length > 0 && (
                <ul className="max-h-40 divide-y divide-border overflow-y-auto border-y border-border text-xs [&>li]:py-1.5">
                  {errores.map((e) => (
                    <li key={e.fila}>
                      Fila {e.fila}: {e.mensaje}
                    </li>
                  ))}
                </ul>
              )}
              {errores.length > 0 && validas.length > 0 && (
                <p className="text-xs text-muted-foreground">Puedes importar las filas listas y corregir las otras después.</p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setAbierto(false)}>
              Cancelar
            </Button>
            <Button disabled={validas.length === 0 || importar.isPending} onClick={() => importar.mutate()}>
              {importar.isPending ? "Importando…" : `Importar ${validas.length || ""}`.trim()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
