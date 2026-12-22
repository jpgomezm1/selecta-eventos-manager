import { fechaLocal, formatCOP } from "@/lib/formato";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Download, Printer, FileText, ClipboardList } from "lucide-react";
import { RegistroPagoConEventos } from "@/types/database";
import { formatLocalDate } from "@/lib/dateLocal";

interface ComprobanteModalProps {
  isOpen: boolean;
  onClose: () => void;
  registroPago: RegistroPagoConEventos | null;
  empleadoNombre: string;
}

export function ComprobanteModal({ isOpen, onClose, registroPago, empleadoNombre }: ComprobanteModalProps) {
  if (!registroPago) return null;

  const tipoIcon = registroPago.tipo_liquidacion === 'evento' 
    ? <FileText className="h-5 w-5" />
    : <ClipboardList className="h-5 w-5" />;

  const tipoTexto = registroPago.tipo_liquidacion === 'evento' 
    ? 'Liquidación por Evento'
    : `Liquidación Múltiple (${registroPago.eventos.length} eventos)`;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            {tipoIcon}
            <span>Comprobante de Pago #{registroPago.numero_comprobante.split('-').pop()}</span>
          </DialogTitle>
          <DialogDescription>
            Registro oficial de liquidación
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Información del empleado y pago */}
          <section>
            <div>
              <h3 className="mb-2 text-[15px] font-semibold">Datos del Pago</h3>
            </div>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Empleado</p>
                  <p className="font-medium">{empleadoNombre}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Fecha de pago</p>
                  <p className="font-medium">{fechaLocal(registroPago.fecha_pago).toLocaleDateString('es-CO')}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Método de pago</p>
                  <p className="font-medium capitalize">{registroPago.metodo_pago}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Tipo</p>
                  <p className="font-medium">{tipoTexto}</p>
                </div>
              </div>
            </div>
          </section>

          {/* Detalle de eventos */}
          <section>
            <div>
              <h3 className="mb-2 text-[15px] font-semibold">
                {registroPago.tipo_liquidacion === 'evento' ? 'Detalle del Evento' : 'Detalle de Eventos'}
              </h3>
            </div>
            <div>
              <div className="divide-y divide-border border-y border-border">
                {registroPago.eventos.map((eventoDetalle, index) => (
                  <div key={eventoDetalle.id} className="px-2 py-3">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <h4 className="font-medium">{index + 1}. {eventoDetalle.evento.nombre_evento}</h4>
                        <p className="text-sm text-muted-foreground">
                          {formatLocalDate(eventoDetalle.evento.fecha_evento, 'es-CO')} - {eventoDetalle.evento.ubicacion}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-medium tabular-nums">{formatCOP(eventoDetalle.monto_evento)}</p>
                      </div>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>Horas trabajadas: {eventoDetalle.horas_trabajadas}h</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Resumen */}
          <section>
            <div>
              <h3 className="mb-2 text-[15px] font-semibold">Resumen</h3>
            </div>
            <div>
              <div className="space-y-2">
                {registroPago.tipo_liquidacion === 'multiple' && (
                  <>
                    <div className="flex justify-between">
                      <span>Total eventos:</span>
                      <span className="font-medium">{registroPago.eventos.length}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Total horas:</span>
                      <span className="font-medium">
                        {registroPago.eventos.reduce((sum, e) => sum + e.horas_trabajadas, 0).toLocaleString("es-CO", { maximumFractionDigits: 1 })} h
                      </span>
                    </div>
                  </>
                )}
                <Separator />
                <div className="flex justify-between text-[15px] font-semibold">
                  <span>Total pagado:</span>
                  <span className="tabular-nums">{formatCOP(registroPago.monto_total)}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Información adicional */}
          <section className="border-t border-border pt-4">
            <div>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">Liquidado por:</p>
                  <p className="font-medium">{registroPago.usuario_liquidador || 'Sistema'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">ID Transacción:</p>
                  <p className="font-medium font-mono">{registroPago.numero_comprobante}</p>
                </div>
              </div>
              {registroPago.notas && (
                <div className="mt-4">
                  <p className="text-muted-foreground">Notas:</p>
                  <p className="text-sm">{registroPago.notas}</p>
                </div>
              )}
            </div>
          </section>

          {/* Botones de acción */}
          <div className="flex justify-end space-x-2 pt-4">
            <Button variant="ghost" onClick={onClose}>
              Cerrar
            </Button>
            <Button variant="outline">
              <Printer className="h-4 w-4 mr-2" />
              Imprimir
            </Button>
            <Button variant="outline">
              <Download className="h-4 w-4 mr-2" />
              Exportar PDF
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}