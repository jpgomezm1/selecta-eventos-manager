import { useState, useRef } from "react";
import * as XLSX from "xlsx";
import { Upload, FileSpreadsheet, XCircle, AlertTriangle, Save, X, Download } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { KPI, KPIFila } from "@/components/Layout/PageHeader";
import { EstadoPunto } from "@/components/Layout/EstadoPunto";
import { formatCOP } from "@/lib/formato";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TABLA } from "@/components/Layout/Segmentado";
import { cn } from "@/lib/utils";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { procesarFilaExcel, type PersonalExcelProcesado } from "@/lib/mapeoExcelPersonal";
import { getModalidadCobroLabel } from "@/lib/calcularPagoPersonal";

interface CargaMasivaPersonalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function CargaMasivaPersonal({ isOpen, onClose, onSuccess }: CargaMasivaPersonalProps) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [datosPreview, setDatosPreview] = useState<PersonalExcelProcesado[]>([]);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [erroresInsercion, setErroresInsercion] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleArchivoSeleccionado = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validar que sea un archivo Excel
    if (!file.name.match(/\.(xlsx|xls)$/)) {
      toast({
        title: "Archivo inválido",
        description: "Por favor selecciona un archivo Excel (.xlsx o .xls)",
        variant: "destructive",
      });
      return;
    }

    setArchivo(file);
    setCargando(true);

    try {
      // Leer el archivo
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];

      // Convertir a JSON
      const jsonData = XLSX.utils.sheet_to_json(worksheet);

      // Procesar cada fila
      const datosProcesados: PersonalExcelProcesado[] = [];

      jsonData.forEach((fila, index: number) => {
        const resultado = procesarFilaExcel(fila, index + 2); // +2 porque Excel empieza en 1 y hay header
        if (resultado) {
          datosProcesados.push(resultado);
        }
      });

      // Detectar duplicados intra-archivo (misma cédula en varias filas).
      // La primera ocurrencia queda OK; las siguientes reciben el error con
      // referencia a la fila ganadora.
      const primeraOcurrencia = new Map<string, number>();
      datosProcesados.forEach((d) => {
        if (!d.numero_cedula) return;
        const cedulaKey = String(d.numero_cedula).trim();
        if (!cedulaKey) return;
        const previa = primeraOcurrencia.get(cedulaKey);
        if (previa === undefined) {
          primeraOcurrencia.set(cedulaKey, d.fila_excel);
        } else {
          d.errores = [...(d.errores ?? []), `Cédula duplicada en el archivo (ya aparece en fila ${previa})`];
        }
      });

      // Detectar cédulas que ya existen en DB. Consultamos solo las que pasaron
      // la validación previa para no hacer ruido con filas inválidas.
      const cedulasValidasParaCheck = datosProcesados
        .filter((d) => (!d.errores || d.errores.length === 0) && d.numero_cedula)
        .map((d) => String(d.numero_cedula).trim());

      if (cedulasValidasParaCheck.length > 0) {
        const { data: existentes, error: checkError } = await supabase
          .from("personal")
          .select("numero_cedula, nombre_completo")
          .in("numero_cedula", cedulasValidasParaCheck);

        if (checkError) {
          // No bloqueamos el preview — el check de DB es preventivo. El INSERT
          // posterior seguirá tropezando con el UNIQUE si hay choque real.
          console.warn("No se pudo consultar cédulas existentes:", checkError);
        } else {
          const mapaExistentes = new Map<string, string>(
            (existentes ?? []).map((e) => [String(e.numero_cedula).trim(), e.nombre_completo])
          );
          datosProcesados.forEach((d) => {
            if (d.errores && d.errores.length > 0) return; // ya inválida
            const cedulaKey = String(d.numero_cedula).trim();
            const existingName = mapaExistentes.get(cedulaKey);
            if (existingName) {
              d.errores = [`Cédula ya existe en el sistema (${existingName})`];
            }
          });
        }
      }

      setDatosPreview(datosProcesados);

      // Mostrar resumen
      const validos = datosProcesados.filter(d => !d.errores || d.errores.length === 0).length;
      const invalidos = datosProcesados.length - validos;

      toast({
        title: "Archivo procesado",
        description: `${validos} registros válidos, ${invalidos} con errores`,
      });

    } catch (error) {
      console.error("Error al procesar archivo:", error);
      toast({
        title: "Error",
        description: "No se pudo procesar el archivo Excel",
        variant: "destructive",
      });
    } finally {
      setCargando(false);
    }
  };

  const handleGuardarTodos = async () => {
    // Filtrar solo los válidos
    const datosValidos = datosPreview.filter(d => !d.errores || d.errores.length === 0);

    if (datosValidos.length === 0) {
      toast({
        title: "No hay datos válidos",
        description: "Corrige los errores antes de guardar",
        variant: "destructive",
      });
      return;
    }

    setGuardando(true);

    try {
      let exitosos = 0;
      let fallidos = 0;
      const erroresDetalle: string[] = [];

      // Insertar uno por uno (para manejar duplicados)
      for (const dato of datosValidos) {
        try {
          const { error } = await supabase
            .from("personal")
            .insert({
              nombre_completo: dato.nombre_completo,
              numero_cedula: dato.numero_cedula,
              rol: dato.rol,
              tarifa: dato.tarifa,
              modalidad_cobro: dato.modalidad_cobro,
              tarifa_hora_extra: null,
            });

          if (error) {
            if (error.code === "23505") {
              // Cédula duplicada
              erroresDetalle.push(`Fila ${dato.fila_excel}: Cédula ${dato.numero_cedula} ya existe`);
            } else {
              erroresDetalle.push(`Fila ${dato.fila_excel}: ${error.message}`);
            }
            fallidos++;
          } else {
            exitosos++;
          }
        } catch (err) {
          console.error("Error insertando:", err);
          fallidos++;
        }
      }

      // Persistir errores en estado para renderizarlos en el dialog.
      setErroresInsercion(erroresDetalle);

      if (exitosos > 0) {
        toast({
          title: fallidos > 0 ? "⚠️ Carga parcial" : "✅ Carga completada",
          description: `${exitosos} guardados${fallidos > 0 ? `, ${fallidos} fallaron (ver detalle)` : ''}`,
          variant: fallidos > 0 ? "destructive" : undefined,
        });

        if (fallidos === 0) {
          onSuccess();
          handleCerrar();
        } else {
          // Refrescar la tabla detrás del dialog pero dejar el dialog abierto
          // para que el usuario vea los errores y decida corregir el Excel.
          onSuccess();
        }
      } else {
        toast({
          title: "Error al guardar",
          description: "No se pudo guardar ningún registro. Revisa el detalle abajo.",
          variant: "destructive",
        });
      }

    } catch (error) {
      console.error("Error guardando datos:", error);
      toast({
        title: "Error",
        description: "Error al guardar los datos en la base de datos",
        variant: "destructive",
      });
    } finally {
      setGuardando(false);
    }
  };

  const handleCerrar = () => {
    setArchivo(null);
    setDatosPreview([]);
    setErroresInsercion([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onClose();
  };

  const descargarPlantilla = () => {
    // Crear datos de ejemplo
    const plantilla = [
      {
        ID: 1,
        NOMBRE: "Juan Pérez García",
        CEDULA: "12345678",
        ROL: "MESERO",
        "PRESTA SERVICIOS POR": "HORA",
        VALOR: "$ 23.000"
      },
      {
        ID: 2,
        NOMBRE: "María López Sánchez",
        CEDULA: "87654321",
        ROL: "COCINA",
        "PRESTA SERVICIOS POR": "JORNADA 10 HORAS",
        VALOR: "$ 180.000"
      },
      {
        ID: 3,
        NOMBRE: "Carlos Rodríguez Martínez",
        CEDULA: "11223344",
        ROL: "COORDINACION EN HORARIO NO LABORAL",
        "PRESTA SERVICIOS POR": "POR EVENTO",
        VALOR: "$ 250.000"
      }
    ];

    // Crear workbook
    const ws = XLSX.utils.json_to_sheet(plantilla);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Personal");

    // Descargar
    XLSX.writeFile(wb, "plantilla_personal.xlsx");

    toast({
      title: "Plantilla descargada",
      description: "Usa este archivo como ejemplo para tu carga masiva",
    });
  };

  const datosValidos = datosPreview.filter(d => !d.errores || d.errores.length === 0);
  const datosInvalidos = datosPreview.filter(d => d.errores && d.errores.length > 0);

  return (
    <Dialog open={isOpen} onOpenChange={handleCerrar}>
      <DialogContent className="max-w-6xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <FileSpreadsheet className="h-5 w-5 text-primary" strokeWidth={1.75} />
            <span>Carga masiva de personal</span>
          </DialogTitle>
          <DialogDescription>
            Sube un archivo Excel (.xlsx) con los datos del personal. Máximo 200 registros por archivo.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-auto space-y-6">
          {/* Botón de descarga de plantilla */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div>
              <h3 className="text-[15px] font-semibold text-foreground">¿Primera vez?</h3>
              <p className="text-[13px] text-muted-foreground">
                Descarga la plantilla de ejemplo para ver el formato correcto
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={descargarPlantilla}>
              <Download className="h-4 w-4 mr-2" />
              Descargar plantilla
            </Button>
          </div>

          {/* Zona de carga */}
          <section>
              <h3 className="mb-2 text-[15px] font-semibold text-foreground">1. Selecciona el archivo Excel</h3>
              <div className="rounded-md border border-dashed border-input p-8 text-center transition-colors hover:border-primary">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleArchivoSeleccionado}
                  className="hidden"
                  id="excel-upload"
                />
                <label
                  htmlFor="excel-upload"
                  className="cursor-pointer flex flex-col items-center space-y-3"
                >
                  <Upload className="h-6 w-6 text-muted-foreground" strokeWidth={1.5} />
                  <div>
                    <p className="text-[14px] font-medium text-foreground">
                      {archivo ? archivo.name : 'Haz clic para seleccionar archivo'}
                    </p>
                    <p className="text-sm text-muted-foreground mt-1">
                      o arrastra y suelta aquí
                    </p>
                  </div>
                </label>
              </div>

              {cargando && (
                <div className="mt-4 flex flex-col items-center gap-3">
                  <div className="h-8 w-8 animate-pulse rounded-full bg-muted/70" />
                  <p className="text-sm text-muted-foreground">Procesando archivo…</p>
                </div>
              )}
          </section>

          {/* Preview de datos */}
          {datosPreview.length > 0 && (
            <>
              {/* Resumen */}
              <section className="space-y-4">
                <h3 className="text-[15px] font-semibold text-foreground">2. Revisa los datos</h3>
                <KPIFila>
                  <KPI kicker="Total registros" value={datosPreview.length} />
                  <KPI kicker="Válidos" value={datosValidos.length} tone="primary" />
                  <KPI kicker="Con errores" value={datosInvalidos.length} tone={datosInvalidos.length ? "destructive" : "neutral"} />
                </KPIFila>

              {/* Tabla de preview */}
                  <ScrollArea className="h-[400px]">
                    <Table>
                      <TableHeader>
                        <TableRow className={TABLA.filaCabecera}>
                          <TableHead className={cn(TABLA.th, "w-12")}>Fila</TableHead>
                          <TableHead className={TABLA.th}>Estado</TableHead>
                          <TableHead className={TABLA.th}>Nombre</TableHead>
                          <TableHead className={TABLA.th}>Cédula</TableHead>
                          <TableHead className={TABLA.th}>Rol</TableHead>
                          <TableHead className={TABLA.th}>Modalidad</TableHead>
                          <TableHead className={cn(TABLA.th, "text-right")}>Tarifa</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {datosPreview.map((dato, index) => {
                          const tieneErrores = dato.errores && dato.errores.length > 0;
                          return (
                            <TableRow key={index} className="border-border">
                              <TableCell className={cn(TABLA.td, "font-mono text-xs")}>{dato.fila_excel}</TableCell>
                              <TableCell className={TABLA.td}>
                                {tieneErrores ? (
                                  <EstadoPunto tono="destructive">Error</EstadoPunto>
                                ) : (
                                  <EstadoPunto tono="primary">OK</EstadoPunto>
                                )}
                              </TableCell>
                              <TableCell className={cn(TABLA.td, "font-medium")}>
                                {dato.nombre_completo}
                                {tieneErrores && (
                                  <div className="text-xs text-destructive mt-1">
                                    {dato.errores?.map((err, i) => (
                                      <div key={i}>• {err}</div>
                                    ))}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className={cn(TABLA.td, "font-mono")}>{dato.numero_cedula}</TableCell>
                              <TableCell className={TABLA.td}>
                                <span className="text-[13px]">{dato.rol}</span>
                              </TableCell>
                              <TableCell className={TABLA.td}>
                                <span className="text-xs">{getModalidadCobroLabel(dato.modalidad_cobro)}</span>
                              </TableCell>
                              <TableCell className={cn(TABLA.td, "text-right font-semibold")}>
                                {formatCOP(dato.tarifa)}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </ScrollArea>
              </section>

              {/* Advertencias */}
              {datosInvalidos.length > 0 && (
                <div className="border-l-2 border-warning py-1 pl-4">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
                      <div>
                        <h4 className="font-semibold text-warning">Atención</h4>
                        <p className="mt-0.5 text-[13px] text-muted-foreground">
                          Hay {datosInvalidos.length} registro(s) con errores que no se guardarán.
                          Solo se guardarán los {datosValidos.length} registros válidos.
                        </p>
                      </div>
                    </div>
                </div>
              )}

              {/* Errores al guardar (se producen si algo se escapa del check
                  previo, ej. race con otro usuario creando en paralelo). */}
              {erroresInsercion.length > 0 && (
                <div className="border-l-2 border-destructive py-1 pl-4">
                    <h4 className="flex items-center gap-2 text-[15px] font-semibold text-destructive">
                      <XCircle className="h-4 w-4" strokeWidth={1.75} />
                      Errores al guardar ({erroresInsercion.length})
                    </h4>
                    <ul className="mt-1 list-inside list-disc space-y-1 text-[13px] text-destructive">
                      {erroresInsercion.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                </div>
              )}
            </>
          )}
        </div>

        {/* Botones de acción */}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button
            variant="ghost"
            onClick={handleCerrar}
            disabled={guardando}
          >
            <X className="h-4 w-4 mr-2" />
            Cancelar
          </Button>

          {datosPreview.length > 0 && datosValidos.length > 0 && (
            <Button
              onClick={handleGuardarTodos}
              disabled={guardando}
            >
              {guardando ? (
                <>
                  <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin mr-2"></div>
                  Guardando...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Guardar {datosValidos.length} registros
                </>
              )}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}