import { confirmar } from "@/lib/confirmar";
import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import {
  listPersonal,
  listEventoPersonal,
  addEventoPersonal,
  updateEventoPersonal,
  removeEventoPersonal,
} from "@/integrations/supabase/apiPersonal";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { DollarSign, Plus, Trash2, Users, Clock, AlertTriangle, CheckCircle, Save, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { LiquidacionDialog } from "@/components/Forms/LiquidacionDialog";
import { calcularPagoPersonal, getModalidadCobroLabel, requiereRegistroHoras } from "@/lib/calcularPagoPersonal";
import { horasEntre } from "@/lib/horasTurno";
import { PanelHeader } from "@/components/Layout/PageHeader";
import type { Personal, PersonalAsignado, EventoConPersonal } from "@/types/database";

type Props = {
  eventoId: string;
  fechaEvento: string;
  estadoLiquidacion: "pendiente" | "liquidado";
  nombreEvento: string;
  ubicacion: string;
  onChanged?: () => void;
};

export default function PersonalPanel({ eventoId, fechaEvento, estadoLiquidacion, nombreEvento, ubicacion, onChanged }: Props) {
  const { toast } = useToast();
  const [catalogo, setCatalogo] = useState<Personal[]>([]);
  const [asignados, setAsignados] = useState<PersonalAsignado[]>([]);
  const [selectToAdd, setSelectToAdd] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const [liquidacionEvento, setLiquidacionEvento] = useState<EventoConPersonal | null>(null);
  const [isLiquidacionOpen, setIsLiquidacionOpen] = useState(false);

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventoId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [catalog, assigned] = await Promise.all([
        listPersonal(),
        listEventoPersonal(eventoId),
      ]);
      setCatalogo(catalog);
      setAsignados(assigned);
    } catch (err) {
      toast({ title: "Error", description: err.message ?? "No se pudo cargar personal.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const noAsignadosCatalog = useMemo(
    () => catalogo.filter(p => !asignados.some(a => a.id === p.id)),
    [catalogo, asignados]
  );

  const totalCalculado = useMemo(
    () => asignados.reduce((acc, p) => acc + (Number(p.pago_calculado) || 0), 0),
    [asignados]
  );

  const sinHoras = useMemo(
    () => asignados.filter(p => requiereRegistroHoras(p.modalidad_cobro) && (!p.horas_trabajadas || p.horas_trabajadas <= 0)),
    [asignados]
  );

  const sinPagoExclusivo = useMemo(
    () => asignados.filter(p =>
      (!p.pago_calculado || Number(p.pago_calculado) <= 0) &&
      !(requiereRegistroHoras(p.modalidad_cobro) && (!p.horas_trabajadas || p.horas_trabajadas <= 0))
    ),
    [asignados]
  );

  const handleAdd = async () => {
    if (!selectToAdd) return;
    try {
      const persona = catalogo.find(p => p.id === selectToAdd);
      if (!persona) return;
      // Pre-calculate pago for fixed-rate workers (jornada, por_evento)
      const tarifa = Number(persona.tarifa) || 0;
      const pagoInicial = !requiereRegistroHoras(persona.modalidad_cobro) && tarifa > 0
        ? calcularPagoPersonal(persona.modalidad_cobro, tarifa)
        : null;
      await addEventoPersonal({
        evento_id: eventoId,
        personal_id: persona.id,
        estado_pago: "pendiente",
        ...(pagoInicial != null ? { pago_calculado: pagoInicial } : {}),
      });
      setSelectToAdd("");
      await fetchData();
      onChanged?.();
      toast({ title: "Personal asignado", description: `${persona.nombre_completo} agregado al evento.` });
    } catch (err) {
      toast({ title: "Error", description: err.message ?? "No se pudo asignar.", variant: "destructive" });
    }
  };

  const handleRemove = async (evento_personal_id: string) => {
    const persona = asignados.find((a) => a.evento_personal_id === evento_personal_id);
    const ok = await confirmar({
      title: `¿Quitar a ${persona?.nombre_completo ?? "esta persona"} del evento?`,
      description: "Se borran sus horas y su pago calculado para este evento.",
      confirmText: "Quitar",
      destructive: true,
    });
    if (!ok) return;
    try {
      await removeEventoPersonal(evento_personal_id);
      await fetchData();
      onChanged?.();
    } catch (err) {
      toast({ title: "Error", description: err.message ?? "No se pudo eliminar.", variant: "destructive" });
    }
  };

  const handleUpdateRow = (id: string, patch: Partial<PersonalAsignado>) => {
    setAsignados(prev => prev.map(p => (p.evento_personal_id === id ? { ...p, ...patch } : p)));
  };

  const handleHorasChange = (epId: string, horas: number, person: PersonalAsignado) => {
    const tarifa = Number(person.tarifa) || 0;
    const tarifaExtra = Number(person.tarifa_hora_extra) || 0;
    try {
      const pago = calcularPagoPersonal(person.modalidad_cobro, tarifa, horas, tarifaExtra);
      handleUpdateRow(epId, { horas_trabajadas: horas, pago_calculado: pago });
    } catch (err) {
      toast({
        title: "No se pudo calcular el pago",
        description: err instanceof Error ? err.message : "Error desconocido",
        variant: "destructive",
      });
      handleUpdateRow(epId, { horas_trabajadas: horas });
    }
  };

  // Cada cambio de hora recalcula horas y pago desde cero. Antes, si el rango
  // quedaba incompleto o cruzaba la medianoche, se conservaban las horas y el
  // pago anteriores (un turno de 17:00 a 02:00 quedaba pagado como 6 h).
  const handleHoraRangoChange = (
    p: PersonalAsignado,
    field: "hora_inicio" | "hora_fin",
    value: string
  ) => {
    const epId = p.evento_personal_id!;
    const inicio = field === "hora_inicio" ? value : p.hora_inicio;
    const fin = field === "hora_fin" ? value : p.hora_fin;

    if (!requiereRegistroHoras(p.modalidad_cobro)) {
      handleUpdateRow(epId, { [field]: value, horas_trabajadas: horasEntre(inicio, fin) });
      return;
    }

    const horas = horasEntre(inicio, fin);
    if (horas == null) {
      handleUpdateRow(epId, { [field]: value, horas_trabajadas: null, pago_calculado: null });
      return;
    }
    const tarifa = Number(p.tarifa) || 0;
    const tarifaExtra = Number(p.tarifa_hora_extra) || 0;
    try {
      const pago = calcularPagoPersonal(p.modalidad_cobro, tarifa, horas, tarifaExtra);
      handleUpdateRow(epId, { [field]: value, horas_trabajadas: horas, pago_calculado: pago });
    } catch (err) {
      toast({
        title: "No se pudo calcular el pago",
        description: err instanceof Error ? err.message : "Error desconocido",
        variant: "destructive",
      });
      handleUpdateRow(epId, { [field]: value, horas_trabajadas: horas, pago_calculado: null });
    }
  };

  const handleSaveRow = async (row: PersonalAsignado) => {
    if (!row.evento_personal_id) return;
    try {
      await updateEventoPersonal(row.evento_personal_id, {
        hora_inicio: row.hora_inicio || null,
        hora_fin: row.hora_fin || null,
        horas_trabajadas: row.horas_trabajadas != null ? Number(row.horas_trabajadas) : null,
        pago_calculado: row.pago_calculado != null ? Number(row.pago_calculado) : null,
        estado_pago: row.estado_pago || "pendiente",
        fecha_pago: row.fecha_pago || null,
        metodo_pago: row.metodo_pago || null,
        notas_pago: row.notas_pago || null,
      });
      toast({ title: "Guardado", description: `${row.nombre_completo}: cambios aplicados.` });
    } catch (err) {
      toast({ title: "Error", description: err.message ?? "No se pudo guardar.", variant: "destructive" });
      await fetchData();
    }
  };

  const handleLiquidar = () => {
    // Only require hours for workers paid by hour or jornada_hasta_10h
    const sinHoras = asignados.filter(p =>
      requiereRegistroHoras(p.modalidad_cobro) && (!p.horas_trabajadas || p.horas_trabajadas <= 0)
    );
    if (sinHoras.length > 0) {
      toast({
        title: "Información faltante",
        description: `${sinHoras.length} empleado(s) con cobro por hora no tienen horas definidas.`,
        variant: "destructive",
      });
      return;
    }
    // Check that all workers have a pago_calculado > 0
    const sinPago = asignados.filter(p => !p.pago_calculado || Number(p.pago_calculado) <= 0);
    if (sinPago.length > 0) {
      toast({
        title: "Pago faltante",
        description: `${sinPago.length} empleado(s) no tienen pago calculado.`,
        variant: "destructive",
      });
      return;
    }
    const evento: EventoConPersonal = {
      id: eventoId,
      nombre_evento: nombreEvento,
      ubicacion: ubicacion,
      fecha_evento: fechaEvento,
      descripcion: null,
      estado_liquidacion: estadoLiquidacion,
      personal: asignados,
      costo_total: totalCalculado,
    } as EventoConPersonal;
    setLiquidacionEvento(evento);
    setIsLiquidacionOpen(true);
  };

  return (
    <Card>
      <div className="p-5 border-b border-border">
        <PanelHeader
          kicker="Operación"
          title="Personal asignado"
          description="Empleados, horas trabajadas y pagos por evento."
          actions={
            <Badge variant="outline" className="font-normal">
              {asignados.length} asignados
            </Badge>
          }
        />
      </div>

      <div className="p-4 space-y-4">
        {/* Add personnel */}
        <div className="flex gap-3">
          <Select value={selectToAdd} onValueChange={setSelectToAdd}>
            <SelectTrigger className="flex-1 h-10">
              <SelectValue placeholder="Selecciona personal para asignar al evento" />
            </SelectTrigger>
            <SelectContent>
              {noAsignadosCatalog.length === 0 ? (
                <div className="px-4 py-3 text-sm text-muted-foreground text-center">Sin candidatos disponibles</div>
              ) : (
                noAsignadosCatalog.map(p => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nombre_completo} — {p.rol} · ${(Number(p.tarifa) || 0).toLocaleString("es-CO")} ({getModalidadCobroLabel(p.modalidad_cobro)})
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          <Button onClick={handleAdd} disabled={!selectToAdd} size="sm" className="h-10">
            <Plus className="h-4 w-4 mr-2" />
            Asignar
          </Button>
        </div>

        {/* Table */}
        <div className="border border-border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="kicker text-muted-foreground">Empleado</TableHead>
                <TableHead className="kicker text-muted-foreground">Rol</TableHead>
                <TableHead className="text-center kicker text-muted-foreground">Inicio</TableHead>
                <TableHead className="text-center kicker text-muted-foreground">Fin</TableHead>
                <TableHead className="text-center kicker text-muted-foreground">Horas</TableHead>
                <TableHead className="text-right kicker text-muted-foreground">Pago</TableHead>
                <TableHead className="text-center kicker text-muted-foreground">Estado</TableHead>
                <TableHead className="text-right kicker text-muted-foreground">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    <div className="flex items-center justify-center gap-3">
                      <div className="h-5 w-5 animate-pulse rounded-full bg-muted/70" />
                      <span className="italic text-muted-foreground">Cargando personal…</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : asignados.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-12">
                    <Users className="h-8 w-8 mx-auto text-muted-foreground/60 mb-3" strokeWidth={1.5} />
                    <p className="font-serif text-[18px] text-foreground">Sin personal asignado</p>
                    <p className="mt-1 text-sm text-muted-foreground">Comienza asignando empleados a este evento.</p>
                  </TableCell>
                </TableRow>
              ) : (
                asignados.map((p) => (
                  <TableRow key={p.evento_personal_id} data-modalidad={p.modalidad_cobro}>
                    <TableCell>
                      <div>
                        <div className="font-medium text-foreground">{p.nombre_completo}</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-xs text-muted-foreground">
                            {getModalidadCobroLabel(p.modalidad_cobro)} · ${(Number(p.tarifa) || 0).toLocaleString("es-CO")}{p.modalidad_cobro === 'por_hora' ? '/h' : ''}
                          </span>
                          {p.modalidad_cobro === 'jornada_hasta_10h' && Number(p.tarifa_hora_extra) > 0 && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3 w-3 text-muted-foreground/70 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>Hora extra: ${Number(p.tarifa_hora_extra).toLocaleString("es-CO")}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-normal">{p.rol}</Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <Input
                        type="time"
                        className="w-28 text-center h-8"
                        value={p.hora_inicio ?? ""}
                        disabled={p.estado_pago === 'pagado'}
                        onChange={(e) => handleHoraRangoChange(p, "hora_inicio", e.target.value)}
                      />
                    </TableCell>
                    <TableCell className="text-center">
                      <Input
                        type="time"
                        className="w-28 text-center h-8"
                        value={p.hora_fin ?? ""}
                        disabled={p.estado_pago === 'pagado'}
                        onChange={(e) => handleHoraRangoChange(p, "hora_fin", e.target.value)}
                      />
                    </TableCell>
                    <TableCell className="text-center">
                      <Input
                        type="number"
                        min={0}
                        step={0.5}
                        className={`w-20 text-center h-8 ${!requiereRegistroHoras(p.modalidad_cobro) ? 'opacity-60' : ''}`}
                        value={p.horas_trabajadas ?? (requiereRegistroHoras(p.modalidad_cobro) ? '' : 0)}
                        placeholder={requiereRegistroHoras(p.modalidad_cobro) ? 'Req.' : 'Opc.'}
                        disabled={p.estado_pago === 'pagado'}
                        onChange={(e) => handleHorasChange(p.evento_personal_id!, Number(e.target.value), p)}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div>
                        <Input
                          type="number"
                          min={0}
                          step={1000}
                          className="w-28 text-right h-8 ml-auto"
                          value={p.pago_calculado ?? 0}
                          disabled={p.estado_pago === 'pagado'}
                          onChange={(e) => handleUpdateRow(p.evento_personal_id!, { pago_calculado: Number(e.target.value) })}
                        />
                        {!requiereRegistroHoras(p.modalidad_cobro) && (
                          <div className="text-[10px] text-muted-foreground text-right mt-0.5 mr-1 uppercase tracking-wide">Tarifa fija</div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <Select
                        value={p.estado_pago ?? "pendiente"}
                        disabled={p.estado_pago === 'pagado'}
                        onValueChange={(v) => handleUpdateRow(p.evento_personal_id!, { estado_pago: v as PersonalAsignado["estado_pago"] })}
                      >
                        <SelectTrigger className="w-28 mx-auto h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pendiente">Pendiente</SelectItem>
                          <SelectItem value="pagado">Pagado</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" onClick={() => handleSaveRow(p)} disabled={p.estado_pago === 'pagado'} className="h-8">
                          <Save className="h-3 w-3 mr-1" />
                          Guardar
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleRemove(p.evento_personal_id!)} disabled={p.estado_pago === 'pagado'} className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Summary & liquidation */}
        <div className="bg-muted/40 rounded-lg p-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <div className="text-center">
                <div className="text-xl font-semibold text-foreground">{asignados.length}</div>
                <div className="text-xs text-muted-foreground">Empleados</div>
              </div>
              <div className="w-px h-10 bg-slate-200" />
              {(() => {
                const porHora = asignados.filter(p => p.modalidad_cobro === 'por_hora').length;
                const porJornada = asignados.filter(p => ['jornada_9h', 'jornada_10h', 'jornada_hasta_10h', 'jornada_nocturna'].includes(p.modalidad_cobro)).length;
                const porEvento = asignados.filter(p => p.modalidad_cobro === 'por_evento').length;
                return (
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    {porHora > 0 && <span>{porHora} por hora</span>}
                    {porJornada > 0 && <span>{porJornada} por jornada</span>}
                    {porEvento > 0 && <span>{porEvento} por evento</span>}
                  </div>
                );
              })()}
              <div className="w-px h-10 bg-slate-200" />
              <div className="text-center">
                <div className="kicker text-muted-foreground">Total calculado</div>
                <div className="text-xl font-semibold text-primary tabular-nums">${totalCalculado.toLocaleString("es-CO")}</div>
              </div>
            </div>

            <Button
              onClick={handleLiquidar}
              disabled={estadoLiquidacion === "liquidado" || asignados.length === 0}
              size="sm"
            >
              {estadoLiquidacion === "liquidado" ? (
                <>
                  <CheckCircle className="h-4 w-4 mr-2" />
                  Evento Liquidado
                </>
              ) : (
                <>
                  <DollarSign className="h-4 w-4 mr-2" />
                  Procesar Liquidación
                </>
              )}
            </Button>
          </div>

          {sinHoras.length > 0 && (
            <div className="mt-3 p-3 bg-muted/40 rounded-md border border-border flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-warning flex-shrink-0 mt-0.5" strokeWidth={1.75} />
              <div>
                <p className="text-sm font-medium text-foreground">Horas requeridas</p>
                <p className="text-xs text-muted-foreground">
                  {sinHoras.map(p => p.nombre_completo).join(', ')} — cobran por hora y necesitan horas definidas.
                </p>
              </div>
            </div>
          )}

          {sinPagoExclusivo.length > 0 && (
            <div className="mt-3 p-3 bg-destructive/5 rounded-md border border-destructive/20 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive flex-shrink-0 mt-0.5" strokeWidth={1.75} />
              <div>
                <p className="text-sm font-medium text-destructive">Sin pago calculado</p>
                <p className="text-xs text-destructive/80">
                  {sinPagoExclusivo.map(p => p.nombre_completo).join(', ')} — no tienen pago asignado.
                </p>
              </div>
            </div>
          )}
        </div>

        {liquidacionEvento && (
          <LiquidacionDialog
            evento={liquidacionEvento}
            isOpen={isLiquidacionOpen}
            onClose={() => {
              setIsLiquidacionOpen(false);
              setLiquidacionEvento(null);
            }}
            onLiquidationComplete={() => { fetchData(); onChanged?.(); }}
          />
        )}
      </div>
    </Card>
  );
}
