import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import {
  listPersonal,
  listEventoPersonal,
  updateEventoPersonal,
  removeEventoPersonal,
} from "@/integrations/supabase/apiPersonal";
import { asignarCupo, listBandejaCupos, type CupoBandeja } from "@/integrations/supabase/apiCupos";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DollarSign, Plus, Trash2, Users, AlertTriangle, CheckCircle, Save, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { calcularPagoPersonal, getModalidadCobroLabel, requiereRegistroHoras } from "@/lib/calcularPagoPersonal";
import { horasEntre } from "@/lib/horasTurno";
import { formatCOP } from "@/lib/formato";
import { cn } from "@/lib/utils";
import type { Personal, PersonalAsignado } from "@/types/database";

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
  // E10: se asigna siempre a un cupo (cargo cotizado), igual que en Asignación de personal.
  const [cupos, setCupos] = useState<CupoBandeja[]>([]);
  const [cupoSel, setCupoSel] = useState<string>("");
  const [loading, setLoading] = useState(true);


  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventoId]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [catalog, assigned, cuposDia] = await Promise.all([
        listPersonal(),
        listEventoPersonal(eventoId),
        listBandejaCupos(fechaEvento, fechaEvento).catch(() => [] as CupoBandeja[]),
      ]);
      setCatalogo(catalog);
      setAsignados(assigned);
      setCupos(cuposDia.filter((c) => c.evento_id === eventoId));
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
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

  const cuposLibres = useMemo(
    () => cupos.map((c) => ({ ...c, libres: c.cantidad - c.asignados.length })).filter((c) => c.libres > 0),
    [cupos]
  );

  const handleAdd = async () => {
    if (!selectToAdd || !cupoSel) return;
    try {
      const persona = catalogo.find(p => p.id === selectToAdd);
      if (!persona) return;
      // Por el cupo: toma el horario del cargo y deja el pago para la liquidación (una sola fórmula).
      await asignarCupo(cupoSel, [persona.id]);
      setSelectToAdd("");
      setCupoSel("");
      await fetchData();
      onChanged?.();
      toast({ title: "Personal asignado", description: `${persona.nombre_completo} agregado al evento.` });
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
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
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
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

  // silencioso = guardado automático al salir de un campo (sin aviso en cada campo).
  const handleSaveRow = async (row: PersonalAsignado, silencioso = false) => {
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
      if (!silencioso) toast({ title: "Guardado", description: `${row.nombre_completo}: cambios aplicados.` });
    } catch (err) {
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" });
      await fetchData();
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-foreground">Personal asignado</h2>
          <p className="text-[13px] text-muted-foreground">Empleados, horas trabajadas y pagos por evento.</p>
        </div>
        <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">{asignados.length} asignados</span>
      </div>

      {/* Add personnel */}
      {cuposLibres.length === 0 && !loading ? (
        <p className="text-[13px] text-muted-foreground">
          {cupos.length === 0 ? "Este evento no tiene cargos cotizados." : "Todos los cargos cotizados están completos."} Para un cargo extra,
          créalo en <Link to="/personal/asignacion" className="underline underline-offset-2">Asignación de personal</Link>.
        </p>
      ) : (
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={cupoSel} onValueChange={setCupoSel}>
          <SelectTrigger className="h-10 sm:w-64">
            <SelectValue placeholder="Cargo" />
          </SelectTrigger>
          <SelectContent>
            {cuposLibres.map((c) => (
              <SelectItem key={c.cupo_id} value={c.cupo_id}>
                {c.cargo} · {c.hora_inicio?.slice(0, 5) ?? "—"}–{c.hora_fin?.slice(0, 5) ?? "—"} · {c.libres} libre{c.libres === 1 ? "" : "s"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={selectToAdd} onValueChange={setSelectToAdd}>
          <SelectTrigger className="h-10 flex-1">
            <SelectValue placeholder="Selecciona personal para asignar al evento" />
          </SelectTrigger>
          <SelectContent>
            {noAsignadosCatalog.length === 0 ? (
              <div className="px-4 py-3 text-center text-sm text-muted-foreground">Sin candidatos disponibles</div>
            ) : (
              noAsignadosCatalog.map(p => (
                <SelectItem key={p.id} value={p.id}>
                  {p.nombre_completo} — {p.rol} · {formatCOP(p.tarifa)} ({getModalidadCobroLabel(p.modalidad_cobro)})
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        <Button onClick={handleAdd} disabled={!selectToAdd || !cupoSel} size="sm" className="h-10">
          <Plus className="mr-1.5 h-4 w-4" />
          Asignar
        </Button>
      </div>
      )}

      {/* Celular: una fila apilada por persona (la tabla es para computador) */}
      <ul className="divide-y divide-border border-y border-border md:hidden">
        {loading ? (
          <li className="py-8 text-center text-[13px] text-muted-foreground">Cargando personal…</li>
        ) : asignados.length === 0 ? (
          <li className="py-10 text-center">
            <p className="text-[14px] font-medium text-foreground">Sin personal asignado</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Comienza asignando empleados a este evento.</p>
          </li>
        ) : (
          asignados.map((p) => {
            const bloqueado = p.estado_pago === "pagado";
            return (
              <li key={p.evento_personal_id} className="space-y-3 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14px] font-medium text-foreground">{p.nombre_completo}</p>
                    <p className="text-[12px] tabular-nums text-muted-foreground">
                      {p.rol} · {getModalidadCobroLabel(p.modalidad_cobro)} · {formatCOP(p.tarifa)}
                      {p.modalidad_cobro === "por_hora" ? "/h" : ""}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-muted-foreground">
                    <span className={cn("h-1.5 w-1.5 rounded-full", bloqueado ? "bg-primary" : "bg-muted-foreground/50")} aria-hidden />
                    {bloqueado ? "Pagado" : "Pendiente"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[12px] text-muted-foreground">
                    Inicio
                    <Input type="time" className="h-11" value={p.hora_inicio ?? ""} disabled={bloqueado}
                      onChange={(e) => handleHoraRangoChange(p, "hora_inicio", e.target.value)}
                    onBlur={() => handleSaveRow(p, true)} />
                  </label>
                  <label className="space-y-1 text-[12px] text-muted-foreground">
                    Fin
                    <Input type="time" className="h-11" value={p.hora_fin ?? ""} disabled={bloqueado}
                      onChange={(e) => handleHoraRangoChange(p, "hora_fin", e.target.value)}
                    onBlur={() => handleSaveRow(p, true)} />
                  </label>
                  <label className="space-y-1 text-[12px] text-muted-foreground">
                    Horas
                    <Input type="number" min={0} step={0.5} inputMode="decimal" className="h-11 tabular-nums"
                      value={p.horas_trabajadas ?? (requiereRegistroHoras(p.modalidad_cobro) ? "" : 0)}
                      placeholder={requiereRegistroHoras(p.modalidad_cobro) ? "Requeridas" : "Opcional"}
                      disabled={bloqueado}
                      onChange={(e) => handleHorasChange(p.evento_personal_id!, Number(e.target.value), p)}
                    onBlur={() => handleSaveRow(p, true)} />
                  </label>
                  <label className="space-y-1 text-[12px] text-muted-foreground">
                    Pago{!requiereRegistroHoras(p.modalidad_cobro) ? " (tarifa fija)" : ""}
                    <Input type="number" min={0} step={1000} inputMode="numeric" className="h-11 tabular-nums"
                      value={p.pago_calculado ?? 0} disabled={bloqueado}
                      onChange={(e) => handleUpdateRow(p.evento_personal_id!, { pago_calculado: Number(e.target.value) })}
                    onBlur={() => handleSaveRow(p, true)} />
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" className="h-11 text-muted-foreground hover:text-destructive" disabled={bloqueado}
                    onClick={() => handleRemove(p.evento_personal_id!)} aria-label={`Quitar a ${p.nombre_completo}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                  <Button variant="outline" className="h-11" disabled={bloqueado} onClick={() => handleSaveRow(p)}>
                    <Save className="mr-1.5 h-4 w-4" />
                    Guardar
                  </Button>
                </div>
              </li>
            );
          })
        )}
      </ul>

      {/* Computador: tabla */}
      <div className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow className="border-border hover:bg-transparent">
            <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Empleado</TableHead>
            <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Rol</TableHead>
            <TableHead className="h-9 text-center text-[12px] font-medium text-muted-foreground">Inicio</TableHead>
            <TableHead className="h-9 text-center text-[12px] font-medium text-muted-foreground">Fin</TableHead>
            <TableHead className="h-9 text-center text-[12px] font-medium text-muted-foreground">Horas</TableHead>
            <TableHead className="h-9 text-right text-[12px] font-medium text-muted-foreground">Pago</TableHead>
            <TableHead className="h-9 text-[12px] font-medium text-muted-foreground">Estado</TableHead>
            <TableHead className="h-9 w-0"><span className="sr-only">Acciones</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRow className="border-border hover:bg-transparent">
              <TableCell colSpan={8} className="py-8 text-center text-[13px] text-muted-foreground">
                Cargando personal…
              </TableCell>
            </TableRow>
          ) : asignados.length === 0 ? (
            <TableRow className="border-border hover:bg-transparent">
              <TableCell colSpan={8} className="py-10 text-center">
                <Users className="mx-auto mb-2 h-5 w-5 text-muted-foreground" strokeWidth={1.5} />
                <p className="text-[14px] font-medium text-foreground">Sin personal asignado</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">Comienza asignando empleados a este evento.</p>
              </TableCell>
            </TableRow>
          ) : (
            asignados.map((p) => (
              <TableRow key={p.evento_personal_id} data-modalidad={p.modalidad_cobro} className="border-border">
                <TableCell className="py-2.5">
                  <div className="text-[13.5px] font-medium text-foreground">{p.nombre_completo}</div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span className="text-[12px] tabular-nums text-muted-foreground">
                      {getModalidadCobroLabel(p.modalidad_cobro)} · {formatCOP(p.tarifa)}{p.modalidad_cobro === 'por_hora' ? '/h' : ''}
                    </span>
                    {p.modalidad_cobro === 'jornada_hasta_10h' && Number(p.tarifa_hora_extra) > 0 && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3 w-3 cursor-help text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>Hora extra: {formatCOP(p.tarifa_hora_extra)}</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </div>
                </TableCell>
                <TableCell className="py-2.5 text-[13px] text-muted-foreground">{p.rol}</TableCell>
                <TableCell className="py-2.5 text-center">
                  <Input
                    aria-label={`Hora de inicio de ${p.nombre_completo}`}
                    type="time"
                    className="h-8 w-28 text-center"
                    value={p.hora_inicio ?? ""}
                    disabled={p.estado_pago === 'pagado'}
                    onChange={(e) => handleHoraRangoChange(p, "hora_inicio", e.target.value)}
                    onBlur={() => handleSaveRow(p, true)}
                  />
                </TableCell>
                <TableCell className="py-2.5 text-center">
                  <Input
                    aria-label={`Hora de fin de ${p.nombre_completo}`}
                    type="time"
                    className="h-8 w-28 text-center"
                    value={p.hora_fin ?? ""}
                    disabled={p.estado_pago === 'pagado'}
                    onChange={(e) => handleHoraRangoChange(p, "hora_fin", e.target.value)}
                    onBlur={() => handleSaveRow(p, true)}
                  />
                </TableCell>
                <TableCell className="py-2.5 text-center">
                  <Input
                    aria-label={`Horas trabajadas de ${p.nombre_completo}`}
                    type="number"
                    min={0}
                    step={0.5}
                    className={`h-8 w-20 text-center tabular-nums ${!requiereRegistroHoras(p.modalidad_cobro) ? 'opacity-60' : ''}`}
                    value={p.horas_trabajadas ?? (requiereRegistroHoras(p.modalidad_cobro) ? '' : 0)}
                    placeholder={requiereRegistroHoras(p.modalidad_cobro) ? 'Req.' : 'Opc.'}
                    disabled={p.estado_pago === 'pagado'}
                    onChange={(e) => handleHorasChange(p.evento_personal_id!, Number(e.target.value), p)}
                    onBlur={() => handleSaveRow(p, true)}
                  />
                </TableCell>
                <TableCell className="py-2.5 text-right">
                  <Input
                    aria-label={`Pago de ${p.nombre_completo}`}
                    type="number"
                    min={0}
                    step={1000}
                    className="ml-auto h-8 w-28 text-right tabular-nums"
                    value={p.pago_calculado ?? 0}
                    disabled={p.estado_pago === 'pagado'}
                    onChange={(e) => handleUpdateRow(p.evento_personal_id!, { pago_calculado: Number(e.target.value) })}
                    onBlur={() => handleSaveRow(p, true)}
                  />
                  {!requiereRegistroHoras(p.modalidad_cobro) && (
                    <div className="mr-1 mt-0.5 text-right text-[11px] text-muted-foreground">Tarifa fija</div>
                  )}
                </TableCell>
                <TableCell className="py-2.5">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-muted-foreground">
                    <span className={cn("h-1.5 w-1.5 rounded-full", p.estado_pago === "pagado" ? "bg-primary" : "bg-muted-foreground/50")} aria-hidden />
                    {p.estado_pago === "pagado" ? "Pagado" : "Pendiente"}
                  </span>
                </TableCell>
                <TableCell className="py-2.5 text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="sm" onClick={() => handleSaveRow(p)} disabled={p.estado_pago === 'pagado'} className="h-8">
                      <Save className="mr-1 h-3.5 w-3.5" />
                      Guardar
                    </Button>
                    <Button aria-label="Eliminar" variant="ghost" size="sm" onClick={() => handleRemove(p.evento_personal_id!)} disabled={p.estado_pago === 'pagado'} className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive">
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-[13px] text-muted-foreground">
            {[
              `${asignados.length} empleados`,
              ...(() => {
                const porHora = asignados.filter(p => p.modalidad_cobro === 'por_hora').length;
                const porJornada = asignados.filter(p => ['jornada_9h', 'jornada_10h', 'jornada_hasta_10h', 'jornada_nocturna'].includes(p.modalidad_cobro)).length;
                const porEvento = asignados.filter(p => p.modalidad_cobro === 'por_evento').length;
                return [
                  porHora > 0 ? `${porHora} por hora` : null,
                  porJornada > 0 ? `${porJornada} por jornada` : null,
                  porEvento > 0 ? `${porEvento} por evento` : null,
                ].filter(Boolean);
              })(),
            ].join(" · ")}
          </span>
          <span className="text-[13px] text-muted-foreground">
            Total calculado <span className="ml-1 text-[15px] font-semibold tabular-nums text-foreground">{formatCOP(totalCalculado)}</span>
          </span>
        </div>

        {estadoLiquidacion === "liquidado" ? (
          <span className="inline-flex items-center text-[13px] text-primary">
            <CheckCircle className="mr-1.5 h-4 w-4" />
            Personal pagado
          </span>
        ) : (
          <Button asChild size="sm" variant="outline" disabled={asignados.length === 0}>
            <Link to="/personal/liquidacion">
              <DollarSign className="mr-1.5 h-4 w-4" />
              Pagar en la liquidación quincenal
            </Link>
          </Button>
        )}
      </div>

      {(sinHoras.length > 0 || sinPagoExclusivo.length > 0) && (
        <div className="space-y-2 border-t border-border pt-4">
          {sinHoras.length > 0 && (
            <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
              <span>
                <span className="font-medium text-foreground">Horas requeridas.</span>{" "}
                {sinHoras.map(p => p.nombre_completo).join(', ')} — cobran por hora y necesitan horas definidas.
              </span>
            </p>
          )}
          {sinPagoExclusivo.length > 0 && (
            <p className="flex items-start gap-2 text-[13px] text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>
                <span className="font-medium">Sin pago calculado.</span>{" "}
                {sinPagoExclusivo.map(p => p.nombre_completo).join(', ')} — no tienen pago asignado.
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
