import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Download, FileText, CheckCircle, Clock, Star, Sparkles } from "lucide-react";

interface CotizacionVersion {
  id: string;
  nombre_opcion: string;
  is_definitiva: boolean;
  total: number;
  total_override?: number | null;
  items: {
    platos: Array<{ nombre: string; precio_unitario: number; cantidad: number }>;
    personal: Array<{ rol: string; tarifa_estimada_por_persona: number; cantidad: number; horas?: number | null }>;
    transportes: Array<{ lugar: string; tarifa_unitaria: number; cantidad: number }>;
  };
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  versiones: CotizacionVersion[];
  cotizacionName: string;
  onDownload: (selectedVersions: string[]) => void;
  isGenerating: boolean;
}

export default function CotizacionPDFModal({
  isOpen,
  onClose,
  versiones,
  cotizacionName,
  onDownload,
  isGenerating
}: Props) {
  const [selectedVersions, setSelectedVersions] = useState<string[]>([]);

  const toggleVersion = (versionId: string) => {
    setSelectedVersions(prev =>
      prev.includes(versionId)
        ? prev.filter(id => id !== versionId)
        : [...prev, versionId]
    );
  };

  const selectAll = () => {
    setSelectedVersions(versiones.map(v => v.id));
  };

  const clearAll = () => {
    setSelectedVersions([]);
  };

  const handleDownload = () => {
    if (selectedVersions.length > 0) {
      onDownload(selectedVersions);
    }
  };

  // Total efectivo de la versión (override del admin si existe, si no el total
  // persistido, que ya incluye menaje y lugar). Es el mismo número que sale en
  // el PDF — antes se recalculaba aquí sin menaje ni override y podía diferir.
  const calculateTotal = (version: CotizacionVersion) => {
    return Number(version.total_override ?? version.total) || 0;
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden">
        <DialogHeader className="space-y-4 pb-6">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-muted rounded-lg">
              <FileText className="h-5 w-5 text-slate-700" />
            </div>
            <div>
              <DialogTitle className="text-xl font-semibold text-slate-900">
                Generar Propuesta Selecta
              </DialogTitle>
              <p className="text-slate-600 font-medium">{cotizacionName}</p>
            </div>
          </div>

          {/* Controles de selección */}
          <div className="flex items-center justify-between p-4 bg-muted/40 rounded-2xl border border-slate-200">
            <div className="flex items-center space-x-4">
              <Button
                variant="outline"
                size="sm"
                onClick={selectAll}
                className="rounded-xl"
              >
                <CheckCircle className="h-4 w-4 mr-2" />
                Seleccionar todas
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={clearAll}
                className="rounded-xl"
              >
                Limpiar selección
              </Button>
            </div>
            <div className="text-sm text-slate-600 font-medium">
              {selectedVersions.length} de {versiones.length} opciones seleccionadas
            </div>
          </div>
        </DialogHeader>

        {/* Lista de versiones */}
        <div className="flex-1 overflow-y-auto space-y-4 max-h-[50vh] pr-2">
          {versiones.map((version) => {
            const isSelected = selectedVersions.includes(version.id);
            const total = calculateTotal(version);

            return (
              <Card
                key={version.id}
                className={`transition-all cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-blue-500 bg-blue-50 border-blue-200'
                    : 'hover:shadow-md border-slate-200'
                }`}
                onClick={() => toggleVersion(version.id)}
              >
                <CardContent className="p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center space-x-4">
                      <Checkbox
                        checked={isSelected}
                        onChange={() => toggleVersion(version.id)}
                        className="scale-125"
                      />

                      <div className="flex items-center space-x-3">
                        {version.is_definitiva ? (
                          <div className="p-2 bg-green-100 rounded-lg">
                            <Star className="h-5 w-5 text-green-600" />
                          </div>
                        ) : (
                          <div className="p-2 bg-orange-100 rounded-lg">
                            <Clock className="h-5 w-5 text-orange-600" />
                          </div>
                        )}

                        <div>
                          <h3 className="text-lg font-bold text-slate-800">
                            {version.nombre_opcion}
                          </h3>
                          {version.is_definitiva && (
                            <Badge className="bg-green-50 text-green-700 border-green-200">
                              <Sparkles className="h-3 w-3 mr-1" />
                              Definitiva
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-emerald-600 font-bold text-xl">
                        {new Intl.NumberFormat('es-CO', {
                          style: 'currency',
                          currency: 'COP',
                          minimumFractionDigits: 0
                        }).format(total)}
                      </div>
                      <p className="text-sm text-slate-600">Total de la opción</p>
                    </div>
                  </div>

                  <Separator className="my-4" />

                  {/* Estadísticas de la versión */}
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-center p-3 bg-orange-50 rounded-xl border border-orange-200">
                      <div className="font-bold text-orange-800">{version.items.platos.length}</div>
                      <div className="text-xs text-orange-600">Platos</div>
                    </div>
                    <div className="text-center p-3 bg-blue-50 rounded-xl border border-blue-200">
                      <div className="font-bold text-blue-800">{version.items.personal.length}</div>
                      <div className="text-xs text-blue-600">Personal</div>
                    </div>
                    <div className="text-center p-3 bg-green-50 rounded-xl border border-green-200">
                      <div className="font-bold text-green-800">{version.items.transportes.length}</div>
                      <div className="text-xs text-green-600">Transportes</div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {/* Footer con botones */}
        <div className="flex items-center justify-between pt-6 border-t border-slate-200">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isGenerating}
            className="rounded-xl px-6"
          >
            Cancelar
          </Button>

          <div className="flex items-center space-x-4">
            <div className="text-sm text-slate-600">
              Total de opciones seleccionadas: <span className="font-bold text-slate-800">{selectedVersions.length}</span>
            </div>

            <Button
              onClick={handleDownload}
              disabled={selectedVersions.length === 0 || isGenerating}
              className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl px-8 py-2"
            >
              {isGenerating ? (
                <>
                  <div className="animate-spin w-4 h-4 border-2 border-white/30 border-t-white rounded-full mr-2" />
                  Generando PDF...
                </>
              ) : (
                <>
                  <Download className="h-4 w-4 mr-2" />
                  Generar Propuesta
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}