import { formatFecha } from "@/lib/formato";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MODO_IVA_LABEL, type ModoIva } from "@/lib/impuestos";
import { esPlantilla, PLANTILLA_INFO, PLANTILLAS, plantillaPorTipoEvento, type Plantilla } from "@/lib/propuestaPlantillas";
import { setPlantillaPropuesta } from "@/integrations/supabase/apiCotizador";
import { PedidosClientePanel } from "@/components/Cotizador/PedidosClientePanel";
import { SolicitarPrecioEspecial } from "@/components/Aprobaciones/SolicitarPrecioEspecial";
import { ACCESO } from "@/types/roles";
import { useCan } from "@/hooks/useCan";
import { mensajeError } from "@/lib/errores";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { nextOpcionLetra } from "@/lib/cotizadorOpciones";
import {
  getCotizacionDetalle,
  addVersionToCotizacion,
  setVersionDefinitiva,
  deleteVersionCotizacion,
  savePersonalAsignaciones,
  loadPersonalAsignaciones,
} from "@/integrations/supabase/apiCotizador";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useState } from "react";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowLeft,
  Plus,
  FileText,
  CheckCircle,
  Clock,
  Edit,
  Pencil,
  Trash2,
  ShieldCheck,
  MapPin,
  Building2,
  Phone,
  Mail,
  ExternalLink,
  User,
  IdCard,
  Briefcase,
  Share2,
  Copy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { CotizacionItemsState } from "@/types/cotizador";
import { ResumenCotizacionReadOnly } from "@/components/Cotizador/ResumenCotizacionReadOnly";
import { LugaresSelector } from "@/components/Cotizador/LugaresSelector";
import { ApprovalDialog } from "@/components/Cotizador/ApprovalDialog";
import { CotizacionChecklist } from "@/components/Cotizador/CotizacionChecklist";
import { ShareDialog } from "@/components/Cotizador/ShareDialog";
import { AuditTimeline } from "@/components/Cotizador/AuditTimeline";
import { formatLocalDate } from "@/lib/dateLocal";
import { nombrePersonal, precioPorPersona, subtotalPersonal, totalPersonal } from "@/lib/cotizacionPersonal";

export default function CotizacionEditorPage() {
  const can = useCan();
  const esAdmin = can(["admin"]);
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [active, setActive] = useState<string | null>(null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [approvalVersionId, setApprovalVersionId] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [renamingVersionId, setRenamingVersionId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["cotizacion", id],
    queryFn: () => getCotizacionDetalle(id!),
    enabled: !!id,
  });

  const { mutate: marcarDef, isPending: aprobando } = useMutation({
    mutationFn: (version_id: string) => setVersionDefinitiva(id!, version_id),
    onSuccess: async () => {
      toast({
        title: "Cotización aprobada",
        description: "Se creó el evento a partir de la opción aprobada.",
      });
      setApprovalDialogOpen(false);
      setApprovalVersionId(null);
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
    },
    onError: (e) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const startRenaming = (versionId: string, currentName: string) => {
    setRenamingVersionId(versionId);
    setRenamingValue(currentName);
  };

  const { mutate: saveRename } = useMutation({
    mutationFn: async () => {
      const name = renamingValue.trim();
      if (!name || !renamingVersionId) return;
      const { error } = await supabase
        .from("cotizacion_versiones")
        .update({ nombre_opcion: name })
        .eq("id", renamingVersionId);
      if (error) throw error;
    },
    onSuccess: () => {
      setRenamingVersionId(null);
      setRenamingValue("");
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
    },
    onError: (e) =>
      toast({ title: "Error al renombrar", description: mensajeError(e), variant: "destructive" }),
  });

  const cancelRenaming = () => {
    setRenamingVersionId(null);
    setRenamingValue("");
  };

  const [versionToDelete, setVersionToDelete] = useState<{ id: string; nombre: string } | null>(null);

  const { mutate: agregarVersion, isPending: creandoVersion } = useMutation({
    mutationFn: async () => {
      const nextIndex = (data?.versiones?.length ?? 0) + 1;
      const letra = nextOpcionLetra(nextIndex);
      return addVersionToCotizacion(id!, {
        nombre_opcion: `Opción ${letra}`,
        version_index: nextIndex,
        total: 0,
        estado: "Pendiente por Aprobación",
        items: { platos: [], personal: [], transportes: [], menaje: [] },
      });
    },
    onSuccess: (result) => {
      toast({
        title: "Nueva opción creada",
        description: "Se agregó una nueva opción lista para personalizar.",
      });
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
      nav(`/cotizaciones/${id}/editar/${result.id}`);
    },
    onError: (e) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  const { mutate: duplicarVersion, isPending: duplicandoVersion } = useMutation({
    mutationFn: async (sourceVersion: typeof versiones[0]) => {
      const nextIndex = (data?.versiones?.length ?? 0) + 1;

      // Deep clone items
      const clonedItems: CotizacionItemsState = JSON.parse(JSON.stringify(sourceVersion.items));

      // Calcular total
      const total =
        clonedItems.platos.reduce((a, p) => a + p.precio_unitario * p.cantidad, 0) +
        totalPersonal(clonedItems.personal) +
        clonedItems.transportes.reduce((a, t) => a + t.tarifa_unitaria * t.cantidad, 0) +
        (clonedItems.menaje ?? []).reduce((a, m) => a + m.precio_alquiler * m.cantidad, 0);

      // Crear nueva versión con items clonados
      const result = await addVersionToCotizacion(id!, {
        nombre_opcion: `${sourceVersion.nombre_opcion} - Copia`,
        version_index: nextIndex,
        total,
        estado: "Pendiente por Aprobación",
        items: clonedItems,
      });

      // Clonar asignaciones de personal
      try {
        const asignaciones = await loadPersonalAsignaciones(sourceVersion.id);
        if (Object.values(asignaciones).some(arr => arr.length > 0)) {
          const personalWithAsig = clonedItems.personal.map(p => ({
            ...p,
            asignados: asignaciones[p.personal_costo_id] ?? [],
          }));
          await savePersonalAsignaciones(result.id, personalWithAsig);
        }
      } catch {
        // Asignaciones son opcionales — no fallar si no se pueden copiar
      }

      return { id: result.id, clonedItems };
    },
    onSuccess: (result, sourceVersion) => {
      toast({
        title: "Opción duplicada",
        description: `Se creó una copia de "${sourceVersion.nombre_opcion}"`,
      });
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
      nav(`/cotizaciones/${id}/editar/${result.id}`);
    },
    onError: (e) =>
      toast({ title: "Error al duplicar", description: mensajeError(e), variant: "destructive" }),
  });

  const { mutate: eliminarVersion, isPending: eliminandoVersion } = useMutation({
    mutationFn: (versionId: string) => deleteVersionCotizacion(versionId),
    onSuccess: () => {
      toast({
        title: "Opción eliminada",
        description: "La opción ha sido eliminada exitosamente.",
      });
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
    },
    onError: (e) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-muted/70 animate-pulse" />
          <p className="text-sm text-muted-foreground">Cargando cotización...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center space-y-4 text-center">
          <FileText className="h-8 w-8 text-destructive" strokeWidth={1.5} />
          <h3 className="font-serif text-lg text-foreground">Error al cargar</h3>
          <p className="text-sm text-muted-foreground">No se pudo obtener la información de la cotización</p>
          <Button onClick={() => nav("/cotizaciones")} variant="outline">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Volver a cotizaciones
          </Button>
        </div>
      </div>
    );
  }

  const { cotizacion, versiones, lugares } = data;
  const activeId = active ?? versiones[0]?.id;
  const current = versiones.find((v) => v.id === activeId) ?? versiones[0];
  const isAprobada = cotizacion.estado === "Cotización Aprobada";
  const versionDefinitiva = versiones.find((v) => v.is_definitiva);

  // Get estado badge config
  const getStatusConfig = (estado: string) => {
    const configs: Record<string, { cls: string; label: string }> = {
      "Pendiente por Aprobación": {
        cls: "text-warning border-warning-soft",
        label: "Pendiente",
      },
      Enviada: {
        cls: "text-accent-foreground border-accent",
        label: "Enviada",
      },
      "Cotización Aprobada": {
        cls: "text-primary border-primary/40",
        label: "Aprobada",
      },
      Rechazada: {
        cls: "text-destructive border-destructive/40",
        label: "Rechazada",
      },
    };
    return configs[estado] || configs["Pendiente por Aprobación"];
  };

  const statusConfig = getStatusConfig(cotizacion.estado);

  return (
    <div className="space-y-6">
      {/* Approved banner */}
      {isAprobada && versionDefinitiva && (
        <div className="p-4 bg-primary/5 border border-primary/30 rounded-md flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ShieldCheck className="h-5 w-5 text-primary shrink-0" strokeWidth={1.75} />
            <div className="min-w-0">
              <span className="font-semibold text-foreground">Cotización aprobada</span>
              <span className="text-muted-foreground text-sm ml-2">
                ({versionDefinitiva.nombre_opcion})
              </span>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const { data: ev } = await supabase
                .from("eventos")
                .select("id")
                .eq("cotizacion_version_id", versionDefinitiva.id)
                .maybeSingle();
              if (ev?.id) nav(`/eventos/${ev.id}`);
            }}
          >
            Ver evento
            <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
          </Button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <Button variant="ghost" onClick={() => nav("/cotizaciones")} size="sm">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Volver
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShareDialogOpen(true)}
          >
            <Share2 className="h-4 w-4 mr-1.5" strokeWidth={1.75} />
            Compartir
          </Button>
          {can(ACCESO.cotizacionesEditar) && (
            <Select
              value={(cotizacion as { modo_iva?: string }).modo_iva ?? "sumado_indicado"}
              onValueChange={async (v) => {
                const { error } = await supabase.from("cotizaciones").update({ modo_iva: v }).eq("id", cotizacion.id);
                if (error) toast({ title: "No se pudo cambiar el IVA", description: mensajeError(error), variant: "destructive" });
                else {
                  toast({ title: "IVA actualizado", description: MODO_IVA_LABEL[v as ModoIva] });
                  qc.invalidateQueries();
                }
              }}
            >
              <SelectTrigger aria-label="IVA en la propuesta" className="h-9 w-auto gap-2 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(MODO_IVA_LABEL) as ModoIva[]).map((m) => (
                  <SelectItem key={m} value={m}>{MODO_IVA_LABEL[m]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {can(ACCESO.cotizacionesEditar) && (() => {
            const c = cotizacion as { plantilla_propuesta?: string | null; tipo_evento?: string | null };
            const automatica = plantillaPorTipoEvento(c.tipo_evento);
            return (
              <Select
                value={esPlantilla(c.plantilla_propuesta) ? c.plantilla_propuesta : "auto"}
                onValueChange={async (v) => {
                  try {
                    await setPlantillaPropuesta(cotizacion.id, v === "auto" ? null : v);
                    toast({
                      title: "Plantilla de la propuesta actualizada",
                      description: v === "auto" ? `Automática: ${PLANTILLA_INFO[automatica].nombre}` : PLANTILLA_INFO[v as Plantilla].nombre,
                    });
                    qc.invalidateQueries({ queryKey: ["cotizacion", id] });
                  } catch (e) {
                    toast({ title: "No se pudo cambiar la plantilla", description: mensajeError(e), variant: "destructive" });
                  }
                }}
              >
                <SelectTrigger aria-label="Plantilla de la propuesta" className="h-9 w-auto gap-2 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Plantilla automática ({PLANTILLA_INFO[automatica].nombre})</SelectItem>
                  {PLANTILLAS.map((p) => (
                    <SelectItem key={p} value={p}>
                      Plantilla {PLANTILLA_INFO[p].nombre} · {PLANTILLA_INFO[p].descripcion}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            );
          })()}
          <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
              <h1
                className="font-serif text-2xl text-foreground truncate min-w-0 max-w-full"
                title={cotizacion.nombre_cotizacion}
              >
                {cotizacion.nombre_cotizacion}
              </h1>
              <Badge variant="outline" className={cn("font-normal shrink-0", statusConfig.cls)}>
                {statusConfig.label}
              </Badge>
              {/* F1.1.9 · el cliente aceptó desde el enlace */}
              {(cotizacion as { aceptada_at?: string | null }).aceptada_at && (
                <Badge variant="outline" className="shrink-0 border-primary/40 bg-primary/5 font-normal text-primary">
                  Aceptada por el cliente el {formatFecha((cotizacion as { aceptada_at?: string }).aceptada_at!)}
                </Badge>
              )}
              {(cotizacion as { vence_at?: string | null }).vence_at && (
                <span className="text-xs text-muted-foreground">
                  Vigente hasta {formatFecha((cotizacion as { vence_at?: string }).vence_at!)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-sm text-muted-foreground">
              {cotizacion.cliente?.nombre && <span className="truncate max-w-full">{cotizacion.cliente.nombre}</span>}
              {!cotizacion.cliente?.nombre && cotizacion.cliente_nombre && (
                <span className="truncate max-w-full">{cotizacion.cliente_nombre}</span>
              )}
              <span className="tabular-nums">{cotizacion.numero_invitados} invitados</span>
              {cotizacion.fecha_evento_estimada && (
                <span>
                  {formatLocalDate(cotizacion.fecha_evento_estimada, "es-ES")}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        {/* Main content - 3 columns */}
        <div className="xl:col-span-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="font-serif text-lg text-foreground">
                Opciones de cotización
              </CardTitle>
              {!isAprobada && (
                <Button
                  onClick={() => agregarVersion()}
                  disabled={creandoVersion}
                  size="sm"
                >
                  {creandoVersion ? (
                    <>
                      <div className="w-4 h-4 rounded-full bg-primary-foreground/30 animate-pulse mr-2" />
                      Creando...
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4 mr-1" strokeWidth={1.75} />
                      Añadir opción
                    </>
                  )}
                </Button>
              )}
            </CardHeader>

            <CardContent className="p-6">
              <Tabs
                value={activeId ?? ""}
                onValueChange={setActive}
                className="w-full"
              >
                {/* Version tabs */}
                <TabsList className="flex overflow-x-auto gap-1 mb-6">
                  {versiones.map((v) => {
                    // total efectivo: override del admin si existe (es lo que ven cliente/PDF/cabecera)
                    const vTotal = Number(v.total_override ?? v.total) || 0;

                    return (
                      <TabsTrigger
                        key={v.id}
                        value={v.id}
                        className="flex items-center gap-2 whitespace-nowrap px-4 py-2 font-medium"
                      >
                        {v.is_definitiva ? (
                          <CheckCircle className="h-4 w-4 text-primary" strokeWidth={1.75} />
                        ) : (
                          <Clock className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                        )}
                        <span>{v.nombre_opcion}</span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-xs font-normal tabular-nums ml-1",
                            v.is_definitiva && "text-primary border-primary/40"
                          )}
                        >
                          ${vTotal.toLocaleString("es-CO")}
                        </Badge>
                      </TabsTrigger>
                    );
                  })}
                </TabsList>

                {versiones.map((v) => (
                  <TabsContent key={v.id} value={v.id} className="mt-0 space-y-6">
                    {/* Version header with actions */}
                    <div className="p-5 bg-muted/40 rounded-md border border-border">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {v.is_definitiva ? (
                            <CheckCircle className="h-5 w-5 text-primary shrink-0" strokeWidth={1.75} />
                          ) : (
                            <Clock className="h-5 w-5 text-muted-foreground shrink-0" strokeWidth={1.75} />
                          )}
                          <div>
                            {renamingVersionId === v.id ? (
                              <Input
                                autoFocus
                                value={renamingValue}
                                onChange={(e) => setRenamingValue(e.target.value)}
                                onBlur={() => {
                                  if (renamingValue.trim()) saveRename();
                                  else cancelRenaming();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && renamingValue.trim()) saveRename();
                                  if (e.key === "Escape") cancelRenaming();
                                }}
                                className="font-serif text-lg h-9 w-64 border-primary"
                              />
                            ) : (
                              <h3
                                className="font-serif text-lg text-foreground cursor-pointer hover:text-primary transition-colors group/name flex items-center gap-1.5"
                                onClick={() => !v.is_definitiva && startRenaming(v.id, v.nombre_opcion)}
                              >
                                {v.nombre_opcion}
                                {!v.is_definitiva && (
                                  <Pencil className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover/name:opacity-100 transition-opacity" strokeWidth={1.75} />
                                )}
                              </h3>
                            )}
                            <p className="kicker text-muted-foreground mt-0.5">
                              {v.is_definitiva
                                ? "Opción aprobada"
                                : "En proceso de revisión"}
                            </p>
                          </div>
                        </div>

                        {/* Action buttons */}
                        {!v.is_definitiva && (
                          <div className="flex flex-wrap items-center gap-2">
                            {/* F0.4.7 · sin ser admin, el precio especial se pide */}
                            {!esAdmin && can(ACCESO.cotizacionesEditar) && (
                              <SolicitarPrecioEspecial versionId={v.id} nombreOpcion={v.nombre_opcion} totalActual={Number(v.total_override ?? v.total) || 0} />
                            )}
                            <Button
                              onClick={() => nav(`/cotizaciones/${id}/editar/${v.id}`)}
                              size="sm"
                            >
                              <Edit className="h-4 w-4 mr-1.5" />
                              Editar
                            </Button>

                            <Button
                              onClick={() => duplicarVersion(v)}
                              variant="outline"
                              size="sm"
                              disabled={duplicandoVersion}
                              title="Duplicar esta opción"
                            >
                              {duplicandoVersion ? (
                                <div className="w-4 h-4 rounded-full bg-muted/70 animate-pulse" />
                              ) : (
                                <Copy className="h-4 w-4" strokeWidth={1.75} />
                              )}
                            </Button>

                            {data?.versiones && data.versiones.length > 1 && (
                              <Button aria-label="Eliminar"
                                onClick={() =>
                                  setVersionToDelete({ id: v.id, nombre: v.nombre_opcion })
                                }
                                variant="outline"
                                size="sm"
                                disabled={eliminandoVersion}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}

                            <Button
                              onClick={() => {
                                setApprovalVersionId(v.id);
                                setApprovalDialogOpen(true);
                              }}
                              size="sm"
                            >
                              <ShieldCheck className="h-4 w-4 mr-1.5" strokeWidth={1.75} />
                              Aprobar
                            </Button>
                          </div>
                        )}
                      </div>

                      {/* Stats row */}
                      <div className="flex items-center gap-2 mt-4 flex-wrap">
                        <Badge variant="outline" className="font-normal tabular-nums bg-card">
                          <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                          {v.items.platos.length} platos
                        </Badge>
                        <Badge variant="outline" className="font-normal tabular-nums bg-card">
                          <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                          {v.items.personal.length} personal
                        </Badge>
                        <Badge variant="outline" className="font-normal tabular-nums bg-card">
                          <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                          {v.items.transportes.length} transportes
                        </Badge>
                        <Badge variant="outline" className="font-normal tabular-nums bg-card">
                          <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                          {(v.items.menaje ?? []).length} menaje
                        </Badge>
                      </div>
                    </div>

                    {/* Version content */}
                    <div>
                      <ResumenCotizacionReadOnly
                        invitados={cotizacion.numero_invitados}
                        items={v.items}
                        total={Number(v.total)}
                        subtotales={{
                          platos: v.items.platos.reduce(
                            (a, p) => a + p.precio_unitario * p.cantidad,
                            0
                          ),
                          personal: totalPersonal(v.items.personal),
                          transportes: v.items.transportes.reduce(
                            (a, t) => a + t.tarifa_unitaria * t.cantidad,
                            0
                          ),
                          menaje: (v.items.menaje ?? []).reduce(
                            (a, m) => a + m.precio_alquiler * m.cantidad,
                            0
                          ),
                        }}
                        versionName={v.nombre_opcion}
                      />
                    </div>
                  </TabsContent>
                ))}
              </Tabs>
            </CardContent>
          </Card>

          {id && <AuditTimeline cotizacionId={id} />}
        </div>

        {/* Sidebar - 1 column */}
        <div className="xl:col-span-1">
          <div className="sticky top-8 space-y-4">
            {/* Estado general */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="kicker text-muted-foreground">
                  Estado
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center justify-between p-3 bg-muted/40 rounded-md">
                  <span className="text-muted-foreground text-sm">Estado</span>
                  <Badge variant="outline" className={cn("font-normal", statusConfig.cls)}>
                    {statusConfig.label}
                  </Badge>
                </div>
                <div className="flex items-center justify-between p-3 bg-muted/40 rounded-md">
                  <span className="text-muted-foreground text-sm">Opciones</span>
                  <span className="font-semibold text-foreground tabular-nums">{versiones.length}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-muted/40 rounded-md">
                  <span className="text-muted-foreground text-sm">Rango</span>
                  <div className="text-right text-sm tabular-nums">
                    <span className="font-semibold text-foreground">
                      ${Math.min(...versiones.map((v) => Number(v.total_override ?? v.total))).toLocaleString("es-CO")}
                    </span>
                    <span className="text-muted-foreground/60 mx-1">–</span>
                    <span className="font-semibold text-foreground">
                      ${Math.max(...versiones.map((v) => Number(v.total_override ?? v.total))).toLocaleString("es-CO")}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Client info */}
            {(cotizacion.cliente || cotizacion.cliente_nombre) && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="kicker text-muted-foreground">
                    Cliente
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex items-center gap-2 text-sm">
                    {cotizacion.cliente?.tipo === 'empresa' ? (
                      <Building2 className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                    ) : (
                      <User className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                    )}
                    <span className="font-medium text-foreground">
                      {cotizacion.cliente?.nombre || cotizacion.cliente_nombre}
                    </span>
                    {cotizacion.cliente?.tipo && (
                      <Badge variant="outline" className="text-xs font-normal">
                        {cotizacion.cliente.tipo === 'empresa' ? 'Empresa' : 'Persona'}
                      </Badge>
                    )}
                  </div>
                  {cotizacion.cliente?.tipo === 'persona_natural' && cotizacion.cliente?.cedula && (
                    <div className="flex items-center gap-2 text-sm">
                      <IdCard className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                      <span className="text-muted-foreground">CC: {cotizacion.cliente.cedula}</span>
                    </div>
                  )}
                  {cotizacion.cliente?.tipo === 'empresa' && cotizacion.cliente?.empresa && (
                    <div className="flex items-center gap-2 text-sm">
                      <Building2 className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                      <span className="text-muted-foreground">{cotizacion.cliente.empresa}</span>
                    </div>
                  )}
                  {(cotizacion.cliente?.telefono || cotizacion.contacto_telefono) && (
                    <div className="flex items-center gap-2 text-sm">
                      <Phone className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                      <span className="text-muted-foreground">
                        {cotizacion.cliente?.telefono || cotizacion.contacto_telefono}
                      </span>
                    </div>
                  )}
                  {(cotizacion.cliente?.correo || cotizacion.contacto_correo) && (
                    <div className="flex items-center gap-2 text-sm">
                      <Mail className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                      <span className="text-muted-foreground">
                        {cotizacion.cliente?.correo || cotizacion.contacto_correo}
                      </span>
                    </div>
                  )}

                  {/* Contacto info */}
                  {cotizacion.contacto && (
                    <div className="mt-3 pt-3 border-t border-border">
                      <p className="kicker text-muted-foreground mb-2">Contacto</p>
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-sm">
                          <User className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                          <span className="font-medium text-foreground">{cotizacion.contacto.nombre}</span>
                        </div>
                        {cotizacion.contacto.cargo && (
                          <div className="flex items-center gap-2 text-sm">
                            <Briefcase className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            <span className="text-muted-foreground">{cotizacion.contacto.cargo}</span>
                          </div>
                        )}
                        {cotizacion.contacto.telefono && (
                          <div className="flex items-center gap-2 text-sm">
                            <Phone className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            <span className="text-muted-foreground">{cotizacion.contacto.telefono}</span>
                          </div>
                        )}
                        {cotizacion.contacto.correo && (
                          <div className="flex items-center gap-2 text-sm">
                            <Mail className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                            <span className="text-muted-foreground">{cotizacion.contacto.correo}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Pedidos de cambio que mandó el cliente desde el enlace */}
            {can(ACCESO.cotizacionesEditar) && (
              <PedidosClientePanel
                cotizacionId={cotizacion.id}
                versiones={versiones.map((v) => ({ id: v.id, nombre_opcion: v.nombre_opcion }))}
              />
            )}

            {/* Lugares */}
            {lugares && lugares.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="kicker text-muted-foreground flex items-center gap-1.5">
                    <MapPin className="h-3 w-3" strokeWidth={1.75} />
                    Ubicaciones
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <LugaresSelector
                    lugares={lugares}
                    onChange={() => {}}
                    readOnly
                  />
                </CardContent>
              </Card>
            )}

            {/* Checklist (if approved) */}
            {isAprobada && versionDefinitiva && (
              <CotizacionChecklist
                cotizacionVersionId={versionDefinitiva.id}
              />
            )}
          </div>
        </div>
      </div>

      {/* Approval Dialog */}
      {approvalVersionId && (
        <ApprovalDialog
          open={approvalDialogOpen}
          onOpenChange={setApprovalDialogOpen}
          versionName={
            versiones.find((v) => v.id === approvalVersionId)?.nombre_opcion ?? ""
          }
          versionTotal={(() => {
            const v = versiones.find((x) => x.id === approvalVersionId);
            return Number(v?.total_override ?? v?.total ?? 0);
          })()}
          items={versiones.find((v) => v.id === approvalVersionId)?.items}
          onConfirm={() => marcarDef(approvalVersionId)}
          isPending={aprobando}
        />
      )}

      {/* Share Dialog */}
      <ShareDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        cotizacionId={id!}
        cotizacionName={cotizacion.nombre_cotizacion}
        versiones={versiones.map(v => ({ id: v.id, nombre_opcion: v.nombre_opcion }))}
      />

      {/* Confirm delete version */}
      <AlertDialog open={!!versionToDelete} onOpenChange={(o) => !o && setVersionToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar opción</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará la versión "{versionToDelete?.nombre}" y todos sus items. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (versionToDelete) {
                  eliminarVersion(versionToDelete.id);
                  setVersionToDelete(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
