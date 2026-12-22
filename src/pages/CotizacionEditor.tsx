import { contar, formatCOP, formatFecha, formatFechaLarga } from "@/lib/formato";
import { MODO_IVA_LABEL, type ModoIva } from "@/lib/impuestos";
import { esPlantilla, PLANTILLA_INFO, PLANTILLAS, plantillaPorTipoEvento, type Plantilla } from "@/lib/propuestaPlantillas";
import { propuestaDesdeBorrador, type CotizacionPropuesta } from "@/lib/vistaPreviaPropuesta";
import { setPlantillaPropuesta, getEventoDeVersion, getPlatosVendibles } from "@/integrations/supabase/apiCotizador";
import { PedidosClientePanel } from "@/components/Cotizador/PedidosClientePanel";
import { ReunionesCliente } from "@/components/Clientes/ReunionesCliente";
import { VistaPreviaPropuesta } from "@/components/Cotizador/VistaPreviaPropuesta";
import { FotosPropuestaDialog } from "@/components/Cotizador/FotosPropuestaDialog";
import { resolverPlantilla } from "@/lib/propuestaPlantillas";
import { SolicitarPrecioEspecial, SolicitarPrecioEspecialItem } from "@/components/Aprobaciones/SolicitarPrecioEspecial";
import { ACCESO } from "@/types/roles";
import { useCan } from "@/hooks/useCan";
import { PruebaMenuPanel } from "@/components/PruebaMenu/PruebaMenuPanel";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { Link, useParams, useNavigate } from "react-router-dom";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useState, type ReactNode } from "react";
import { useToast } from "@/components/ui/use-toast";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowLeft,
  ArrowRight,
  Plus,
  FileText,
  Check,
  Pencil,
  Trash2,
  ShieldCheck,
  MapPin,
  Building2,
  Phone,
  Mail,
  User,
  IdCard,
  Briefcase,
  Share2,
  Copy,
  Eye,
  MoreHorizontal,
  Receipt,
  LayoutTemplate,
  Images,
  FileDown,
} from "lucide-react";
import { descargarPropuestaPDF } from "@/integrations/supabase/apiPropuestaPdf";
import { cn } from "@/lib/utils";
import type { CotizacionItemsState } from "@/types/cotizador";
import { ResumenCotizacionReadOnly } from "@/components/Cotizador/ResumenCotizacionReadOnly";
import { LugaresSelector } from "@/components/Cotizador/LugaresSelector";
import { ApprovalDialog, type FaltantesAprobacion } from "@/components/Cotizador/ApprovalDialog";
import { PedirAprobacionDialog } from "@/components/Aprobaciones/PedirAprobacionDialog";
import { bloqueoQueSePide, type PedidoAprobacion } from "@/lib/bloqueosAprobacion";
import { CotizacionChecklist } from "@/components/Cotizador/CotizacionChecklist";
import { ShareDialog } from "@/components/Cotizador/ShareDialog";
import { AuditTimeline } from "@/components/Cotizador/AuditTimeline";
import { totalPersonal } from "@/lib/cotizacionPersonal";
import { totalTerceros } from "@/lib/terceros";

/** Etapas de la cotización en el orden en que avanza. */
const ETAPAS = ["Pendiente", "Enviada", "Aceptada por el cliente", "Aprobada"] as const;

/** El modo de IVA en pocas palabras, para la línea bajo el valor. */
const IVA_CORTO: Record<ModoIva, string> = {
  sumado_visible: "IVA sumado y visible",
  sumado_indicado: "+ IVA indicado",
  incluido: "IVA incluido",
  no_aplica: "Sin IVA",
};

export default function CotizacionEditorPage() {
  const can = useCan();
  const esAdmin = can(["admin"]);
  const puedeEditar = can(ACCESO.cotizacionesEditar);
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [active, setActive] = useState<string | null>(null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  // A5 · cotización vencida: se ofrece pedir la aprobación para aprobarla así.
  const [pedido, setPedido] = useState<PedidoAprobacion | null>(null);
  const [approvalVersionId, setApprovalVersionId] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [previaAbierta, setPreviaAbierta] = useState(false);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const [fotosAbierto, setFotosAbierto] = useState(false);
  const [renamingVersionId, setRenamingVersionId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["cotizacion", id],
    queryFn: () => getCotizacionDetalle(id!),
    enabled: !!id,
  });

  const versionDefinitivaId = data?.versiones.find((v) => v.is_definitiva)?.id ?? null;
  const { data: eventoVinculado } = useQuery({
    queryKey: ["evento-de-version", versionDefinitivaId],
    queryFn: () => getEventoDeVersion(versionDefinitivaId!),
    enabled: !!versionDefinitivaId,
  });
  const eventoId = eventoVinculado?.id ?? null;
  const eventoCancelado = eventoVinculado?.estado === "cancelado";

  // Solo para la vista previa: la categoría de cada plato agrupa la carta como en la propuesta.
  const { data: platosCatalogo } = useQuery({
    queryKey: ["platosCatalogo"],
    queryFn: getPlatosVendibles,
    enabled: previaAbierta,
  });

  const { mutate: marcarDef, isPending: aprobando } = useMutation({
    mutationFn: async ({ version_id, faltantes }: { version_id: string; faltantes: FaltantesAprobacion }) => {
      // Lo que faltaba (cliente, comercial) se guarda antes de aprobar (A6).
      const cambios: Record<string, string> = {};
      if (faltantes.clienteId) cambios.cliente_id = faltantes.clienteId;
      if (faltantes.comercialId) {
        cambios.comercial_id = faltantes.comercialId;
        if (faltantes.comercialNombre) cambios.comercial_encargado = faltantes.comercialNombre;
      }
      if (Object.keys(cambios).length > 0) {
        const { error } = await supabase.from("cotizaciones").update(cambios).eq("id", id!);
        if (error) throw error;
      }
      await setVersionDefinitiva(id!, version_id);
    },
    onSuccess: async () => {
      toast({
        title: "Cotización aprobada",
        description: "Se creó el evento a partir de la opción aprobada.",
      });
      setApprovalDialogOpen(false);
      setApprovalVersionId(null);
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
    },
    onError: (e) => {
      const msg = mensajeError(e);
      const b = bloqueoQueSePide(msg, id!);
      if (b) {
        setApprovalDialogOpen(false);
        return setPedido({ ...b, bloqueo: msg });
      }
      toast({ title: "Error", description: msg, variant: "destructive" });
    },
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
        (clonedItems.menaje ?? []).reduce((a, m) => a + m.precio_alquiler * m.cantidad, 0) +
        totalTerceros(clonedItems);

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

  const { cotizacion: cotizacionBase, versiones, lugares } = data;
  const cotizacion = cotizacionBase as CotizacionPropuesta & { motivo_rechazo?: string | null };
  // QA2 #39 · abre en la opción aprobada o, si no, en la que aceptó el cliente; no siempre en la A.
  const activeId =
    active ??
    versiones.find((v) => v.is_definitiva)?.id ??
    versiones.find((v) => v.id === cotizacion.aceptada_version_id)?.id ??
    versiones[0]?.id;
  const isAprobada = cotizacion.estado === "Cotización Aprobada";
  const isRechazada = cotizacion.estado === "Rechazada";
  const versionDefinitiva = versiones.find((v) => v.is_definitiva);
  const versionAceptada = versiones.find((v) => v.id === cotizacion.aceptada_version_id);

  // Etapa actual: aprobada > aceptada por el cliente desde el enlace > enviada > pendiente.
  const etapa = isAprobada ? 3 : cotizacion.aceptada_at ? 2 : cotizacion.estado === "Enviada" ? 1 : 0;

  const totalDe = (v: (typeof versiones)[number]) => Number(v.total_override ?? v.total) || 0;
  const totales = versiones.map(totalDe);
  const minimo = totales.length ? Math.min(...totales) : 0;
  const maximo = totales.length ? Math.max(...totales) : 0;

  const clienteNombre = cotizacion.cliente?.nombre || cotizacion.cliente_nombre;
  const fechaEvento = cotizacion.fecha_evento_estimada ? capitalizar(formatFechaLarga(cotizacion.fecha_evento_estimada)) : null;

  const modoIva = (cotizacion.modo_iva ?? "sumado_indicado") as ModoIva;
  const plantillaAutomatica = plantillaPorTipoEvento(cotizacion.tipo_evento);
  const plantillaValor = esPlantilla(cotizacion.plantilla_propuesta) ? cotizacion.plantilla_propuesta : "auto";

  const cambiarIva = async (v: string) => {
    const { error } = await supabase.from("cotizaciones").update({ modo_iva: v }).eq("id", cotizacion.id);
    if (error) toast({ title: "No se pudo cambiar el IVA", description: mensajeError(error), variant: "destructive" });
    else {
      toast({ title: "IVA actualizado", description: MODO_IVA_LABEL[v as ModoIva] });
      qc.invalidateQueries();
    }
  };

  const cambiarPlantilla = async (v: string) => {
    try {
      await setPlantillaPropuesta(cotizacion.id, v === "auto" ? null : v);
      toast({
        title: "Plantilla de la propuesta actualizada",
        description: v === "auto" ? `Automática: ${PLANTILLA_INFO[plantillaAutomatica].nombre}` : PLANTILLA_INFO[v as Plantilla].nombre,
      });
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
    } catch (e) {
      toast({ title: "No se pudo cambiar la plantilla", description: mensajeError(e), variant: "destructive" });
    }
  };

  const pedirEliminar = async (v: { id: string; nombre_opcion: string }) => {
    const ok = await confirmar({
      title: `¿Eliminar la ${v.nombre_opcion}?`,
      description: "Se eliminan la opción y todos sus ítems. Esta acción no se puede deshacer.",
      confirmText: "Eliminar",
      destructive: true,
    });
    if (ok) eliminarVersion(v.id);
  };

  const pedirAprobar = (versionId: string) => {
    setApprovalVersionId(versionId);
    setApprovalDialogOpen(true);
  };

  // Vista previa con lo guardado: la propuesta tal como la abre el cliente.
  const datosPrevia = previaAbierta
    ? propuestaDesdeBorrador({
        cotizacionId: cotizacion.id,
        nombre: cotizacion.nombre_cotizacion,
        clienteNombre,
        lugarPagado: (cotizacion as { lugar_pagado_por_cliente?: boolean | null }).lugar_pagado_por_cliente,
        invitados: cotizacion.numero_invitados,
        fechaEvento: cotizacion.fecha_evento_estimada,
        horaInicio: cotizacion.hora_inicio,
        horaFin: cotizacion.hora_fin,
        horaMontajeInicio: cotizacion.hora_montaje_inicio,
        horaMontajeFin: cotizacion.hora_montaje_fin,
        comercial: cotizacion.comercial_encargado,
        tipoEvento: cotizacion.tipo_evento,
        plantilla: cotizacion.plantilla_propuesta,
        imagenPortada: cotizacion.imagen_portada,
        imagenSeccion: cotizacion.imagen_seccion,
        modoIva: cotizacion.modo_iva,
        ivaPct: cotizacion.iva_pct,
        venceAt: cotizacion.vence_at,
        fechaEnvio: cotizacion.fecha_envio,
        creadaEn: cotizacion.created_at,
        lugares: lugares ?? [],
        ubicacion: cotizacion.ubicacion_evento,
        opciones: versiones.map((v) => ({ id: v.id, nombre_opcion: v.nombre_opcion, items: v.items, total_override: v.total_override })),
        categoriasPlato: Object.fromEntries((platosCatalogo ?? []).map((p) => [p.id, p.categoria])),
      })
    : null;

  return (
    <div className="space-y-7">
      <div className="-mt-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => nav("/cotizaciones")}
          className="-ml-2 h-7 gap-1.5 text-[11.5px] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          Cotizaciones
        </Button>
      </div>

      {/* Encabezado: nombre y datos en una línea; etapas; una acción principal; valor a la derecha. */}
      <header className="space-y-5 border-b border-border pb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 space-y-2">
            <h1
              className="break-words font-serif text-[30px] leading-[1.1] tracking-[-0.02em] text-foreground md:text-[38px]"
              title={cotizacion.nombre_cotizacion}
            >
              {cotizacion.nombre_cotizacion}
            </h1>
            <p className="text-[13px] text-muted-foreground">
              {[
                clienteNombre || "Sin cliente",
                `${cotizacion.numero_invitados} invitados`,
                fechaEvento ?? "Sin fecha de evento",
                cotizacion.vence_at ? `Vigente hasta ${formatFecha(cotizacion.vence_at)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>

          {versiones.length > 0 && (
            <div className="shrink-0 md:text-right">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {versionDefinitiva ? "Valor aprobado" : versiones.length > 1 ? "Rango" : "Valor"}
              </p>
              <p className="font-serif text-[28px] leading-none tracking-tight tabular-nums text-foreground md:text-[34px]">
                {versionDefinitiva
                  ? formatCOP(totalDe(versionDefinitiva))
                  : minimo === maximo
                    ? formatCOP(minimo)
                    : `${formatCOP(minimo)} – ${formatCOP(maximo)}`}
              </p>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                {versiones.length} {versiones.length === 1 ? "opción" : "opciones"} · {IVA_CORTO[modoIva] ?? "IVA"}
              </p>
            </div>
          )}
        </div>

        {isRechazada ? (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            Cotización rechazada{cotizacion.motivo_rechazo ? ` · ${cotizacion.motivo_rechazo}` : ""}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <LineaEstados
              actual={etapa}
              hechas={[true, !!cotizacion.fecha_envio, !!cotizacion.aceptada_at, isAprobada]}
            />
            {eventoCancelado && (
              <span className="rounded-full border border-destructive/30 bg-destructive/5 px-2.5 py-1 text-[12.5px] font-medium text-destructive">
                El evento se canceló
              </span>
            )}
            {isAprobada && eventoId && (
              <Link
                to={`/eventos/${eventoId}`}
                className="inline-flex items-center gap-1 text-[13px] font-medium text-primary underline-offset-4 hover:underline"
              >
                Ver el evento
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            )}
          </div>
        )}
        {cotizacion.aceptada_at && !isAprobada && (
          <p className="text-[12.5px] text-muted-foreground">
            El cliente aceptó {versionAceptada ? `la ${versionAceptada.nombre_opcion}` : "la propuesta"} desde el enlace el{" "}
            {formatFecha(cotizacion.aceptada_at)}. Falta aprobarla aquí para crear el evento.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setShareDialogOpen(true)}>
            <Share2 className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
            Compartir con el cliente
          </Button>
          {/* QA2 #25 · el PDF estaba solo en el menú de la lista de cotizaciones. */}
          <Button
            size="sm"
            variant="outline"
            disabled={descargandoPdf}
            onClick={async () => {
              setDescargandoPdf(true);
              try {
                await descargarPropuestaPDF(data!);
              } catch (e) {
                toast({ title: "No se pudo generar el PDF", description: mensajeError(e), variant: "destructive" });
              } finally {
                setDescargandoPdf(false);
              }
            }}
          >
            <FileDown className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
            {descargandoPdf ? "Generando…" : "Descargar PDF"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label="Más acciones de la cotización" className="h-9 w-9 p-0">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuItem onSelect={() => setPreviaAbierta(true)}>
                <Eye className="mr-2 h-4 w-4" />
                Ver como el cliente
              </DropdownMenuItem>
              {puedeEditar && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <Receipt className="mr-2 h-4 w-4" />
                      IVA en la propuesta
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-64">
                      <DropdownMenuLabel className="text-[12px] font-normal text-muted-foreground">Cómo ve el IVA el cliente</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={modoIva} onValueChange={cambiarIva}>
                        {(Object.keys(MODO_IVA_LABEL) as ModoIva[]).map((m) => (
                          <DropdownMenuRadioItem key={m} value={m}>
                            {MODO_IVA_LABEL[m]}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <LayoutTemplate className="mr-2 h-4 w-4" />
                      Plantilla de la propuesta
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-72">
                      <DropdownMenuRadioGroup value={plantillaValor} onValueChange={cambiarPlantilla}>
                        <DropdownMenuRadioItem value="auto">
                          Automática ({PLANTILLA_INFO[plantillaAutomatica].nombre})
                        </DropdownMenuRadioItem>
                        {PLANTILLAS.map((p) => (
                          <DropdownMenuRadioItem key={p} value={p} className="items-start">
                            <span className="flex flex-col">
                              <span>{PLANTILLA_INFO[p].nombre}</span>
                              <span className="text-[12px] text-muted-foreground">{PLANTILLA_INFO[p].descripcion}</span>
                            </span>
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuItem onSelect={() => setFotosAbierto(true)}>
                    <Images className="mr-2 h-4 w-4" />
                    Fotos de la propuesta
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* Opciones A/B/C */}
        <div className="min-w-0 space-y-12">
          <Tabs value={activeId ?? ""} onValueChange={setActive} className="w-full">
            <div className="flex items-end gap-2 border-b border-border">
              <TabsList className="flex h-auto min-w-0 flex-1 justify-start gap-0 overflow-x-auto rounded-none bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {versiones.map((v) => (
                  <TabsTrigger
                    key={v.id}
                    value={v.id}
                    className="-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-none border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none"
                  >
                    {v.is_definitiva && <Check className="h-3.5 w-3.5 text-primary" strokeWidth={2.25} aria-label="Aprobada" />}
                    {v.nombre_opcion}
                    <span className="font-normal tabular-nums text-muted-foreground">{formatCOP(totalDe(v))}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
              {!isAprobada && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => agregarVersion()}
                  disabled={creandoVersion}
                  className="mb-1 h-8 shrink-0 gap-1 px-2 text-[13px] text-muted-foreground hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden sm:inline">{creandoVersion ? "Creando…" : "Añadir opción"}</span>
                  <span className="sr-only sm:hidden">Añadir opción</span>
                </Button>
              )}
            </div>

            {versiones.map((v) => {
              const conteo = [
                v.items.platos.length && contar(v.items.platos.length, "plato"),
                v.items.personal.length && `${v.items.personal.length} de personal`,
                v.items.transportes.length && contar(v.items.transportes.length, "transporte"),
                (v.items.menaje ?? []).length && `${(v.items.menaje ?? []).length} de menaje`,
              ].filter(Boolean);
              const aceptadaPorCliente = cotizacion.aceptada_version_id === v.id;
              return (
                <TabsContent key={v.id} value={v.id} className="mt-6 space-y-6">
                  {/* Línea de la opción: nombre, estado y acciones */}
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      {renamingVersionId === v.id ? (
                        <Input
                          autoFocus
                          aria-label="Nombre de la opción"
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
                          className="h-9 w-full max-w-xs text-[15px] font-semibold"
                        />
                      ) : (
                        <h2 className="text-[15px] font-semibold text-foreground">{v.nombre_opcion}</h2>
                      )}
                      <p className="text-[13px] text-muted-foreground">
                        {[
                          v.is_definitiva ? "Opción aprobada" : aceptadaPorCliente ? "Aceptada por el cliente" : "En revisión",
                          conteo.length ? conteo.join(" · ") : "Sin ítems",
                        ].join(" · ")}
                      </p>
                    </div>

                    {!v.is_definitiva && (
                      <div className="flex flex-wrap items-center gap-2">
                        {/* F0.4.7 · sin ser admin, el precio especial se pide */}
                        {!esAdmin && puedeEditar && (
                          <SolicitarPrecioEspecial variante="estado" versionId={v.id} nombreOpcion={v.nombre_opcion} totalActual={totalDe(v)} />
                        )}
                        {aceptadaPorCliente && !isAprobada && (
                          <Button size="sm" onClick={() => pedirAprobar(v.id)}>
                            <ShieldCheck className="mr-1.5 h-4 w-4" strokeWidth={1.75} />
                            Aprobar
                          </Button>
                        )}
                        <Button
                          variant={aceptadaPorCliente && !isAprobada ? "outline" : "default"}
                          size="sm"
                          onClick={() => nav(`/cotizaciones/${id}/editar/${v.id}`)}
                        >
                          <Pencil className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.75} />
                          Editar
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" aria-label={`Más acciones de ${v.nombre_opcion}`} className="h-9 w-9 p-0">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            {!aceptadaPorCliente && (
                              <DropdownMenuItem onSelect={() => pedirAprobar(v.id)}>
                                <ShieldCheck className="mr-2 h-4 w-4" />
                                Aprobar esta opción
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onSelect={() => startRenaming(v.id, v.nombre_opcion)}>
                              <Pencil className="mr-2 h-4 w-4" />
                              Renombrar
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={duplicandoVersion} onSelect={() => duplicarVersion(v)}>
                              <Copy className="mr-2 h-4 w-4" />
                              {duplicandoVersion ? "Duplicando…" : "Duplicar"}
                            </DropdownMenuItem>
                            {!esAdmin && puedeEditar && <SolicitarPrecioEspecialItem versionId={v.id} />}
                            {versiones.length > 1 && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  disabled={eliminandoVersion}
                                  onSelect={() => pedirEliminar(v)}
                                  className="text-destructive focus:text-destructive"
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Eliminar
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </div>

                  <ResumenCotizacionReadOnly
                    invitados={cotizacion.numero_invitados}
                    items={v.items}
                    total={Number(v.total)}
                    totalOverride={v.total_override ?? null}
                    subtotales={{
                      platos: v.items.platos.reduce((a, p) => a + p.precio_unitario * p.cantidad, 0),
                      personal: totalPersonal(v.items.personal),
                      transportes: v.items.transportes.reduce((a, t) => a + t.tarifa_unitaria * t.cantidad, 0),
                      menaje: (v.items.menaje ?? []).reduce((a, m) => a + m.precio_alquiler * m.cantidad, 0),
                    }}
                    versionName={v.nombre_opcion}
                  />
                </TabsContent>
              );
            })}
          </Tabs>

          {id && <AuditTimeline cotizacionId={id} />}
        </div>

        {/* Columna lateral: secciones separadas por líneas, sin tarjetas */}
        <aside className="space-y-8 xl:border-l xl:border-border xl:pl-8">
          {(cotizacion.cliente || cotizacion.cliente_nombre) && (
            <Bloque titulo="Cliente">
              <div className="space-y-1.5 text-[13px]">
                <p className="flex items-center gap-2 font-medium text-foreground">
                  {cotizacion.cliente?.tipo === "empresa" ? (
                    <Building2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <User className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                  )}
                  {clienteNombre}
                  {cotizacion.cliente?.tipo && (
                    <span className="font-normal text-muted-foreground">
                      · {cotizacion.cliente.tipo === "empresa" ? "Empresa" : "Persona"}
                    </span>
                  )}
                </p>
                {cotizacion.cliente?.tipo === "persona_natural" && cotizacion.cliente?.cedula && (
                  <Dato icono={IdCard}>CC {cotizacion.cliente.cedula}</Dato>
                )}
                {cotizacion.cliente?.tipo === "empresa" && cotizacion.cliente?.empresa && (
                  <Dato icono={Building2}>{cotizacion.cliente.empresa}</Dato>
                )}
                {(cotizacion.cliente?.telefono || cotizacion.contacto_telefono) && (
                  <Dato icono={Phone}>{cotizacion.cliente?.telefono || cotizacion.contacto_telefono}</Dato>
                )}
                {(cotizacion.cliente?.correo || cotizacion.contacto_correo) && (
                  <Dato icono={Mail}>{cotizacion.cliente?.correo || cotizacion.contacto_correo}</Dato>
                )}
              </div>

              {cotizacion.contacto && (
                <div className="mt-4 space-y-1.5 border-t border-border pt-4 text-[13px]">
                  <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">Contacto</p>
                  <p className="flex items-center gap-2 font-medium text-foreground">
                    <User className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                    {cotizacion.contacto.nombre}
                  </p>
                  {cotizacion.contacto.cargo && <Dato icono={Briefcase}>{cotizacion.contacto.cargo}</Dato>}
                  {cotizacion.contacto.telefono && <Dato icono={Phone}>{cotizacion.contacto.telefono}</Dato>}
                  {cotizacion.contacto.correo && <Dato icono={Mail}>{cotizacion.contacto.correo}</Dato>}
                </div>
              )}
            </Bloque>
          )}

          {/* Prueba de menú (opcional): revisa inventario de cocina y pide a Compras lo que falte */}
          <div className="border-t border-border pt-6 first:border-t-0 first:pt-0">
            <PruebaMenuPanel
              cotizacionId={cotizacion.id}
              versiones={versiones.map((v) => ({ id: v.id, nombre_opcion: v.nombre_opcion, is_definitiva: v.is_definitiva }))}
              compacto
            />
          </div>

          {/* Reuniones con el cliente (transcripts + resumen de la IA); viven en el cliente */}
          {puedeEditar && (cotizacion as { cliente_id?: string | null }).cliente_id && (
            <div className="border-t border-border pt-6 first:border-t-0 first:pt-0">
              <ReunionesCliente clienteId={(cotizacion as { cliente_id?: string | null }).cliente_id!} cotizacionId={cotizacion.id} compacto />
            </div>
          )}

          {/* Pedidos de cambio que mandó el cliente desde el enlace */}
          {puedeEditar && (
            <div className="border-t border-border pt-6 first:border-t-0 first:pt-0">
              <PedidosClientePanel
                cotizacionId={cotizacion.id}
                versiones={versiones.map((v) => ({ id: v.id, nombre_opcion: v.nombre_opcion }))}
              />
            </div>
          )}

          {lugares && lugares.length > 0 && (
            <Bloque
              titulo={
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                  Ubicaciones
                </span>
              }
            >
              <LugaresSelector lugares={lugares} onChange={() => {}} readOnly />
            </Bloque>
          )}

          {isAprobada && versionDefinitiva && (
            <div className="border-t border-border pt-6 first:border-t-0 first:pt-0">
              <CotizacionChecklist cotizacionVersionId={versionDefinitiva.id} />
            </div>
          )}
        </aside>
      </div>

      <PedirAprobacionDialog pedido={pedido} onClose={() => setPedido(null)} />

      {/* Approval Dialog */}
      {approvalVersionId && (
        <ApprovalDialog
          open={approvalDialogOpen}
          onOpenChange={setApprovalDialogOpen}
          versionName={versiones.find((v) => v.id === approvalVersionId)?.nombre_opcion ?? ""}
          versionTotal={(() => {
            const v = versiones.find((x) => x.id === approvalVersionId);
            return v ? totalDe(v) : 0;
          })()}
          items={versiones.find((v) => v.id === approvalVersionId)?.items}
          onConfirm={(faltantes) => marcarDef({ version_id: approvalVersionId, faltantes })}
          clienteId={(cotizacion as { cliente_id?: string | null }).cliente_id}
          comercialId={(cotizacion as { comercial_id?: string | null }).comercial_id}
          opcionAceptadaDistinta={
            cotizacion.aceptada_version_id && cotizacion.aceptada_version_id !== approvalVersionId
              ? (versiones.find((v) => v.id === cotizacion.aceptada_version_id)?.nombre_opcion ?? "otra opción")
              : null
          }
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

      <FotosPropuestaDialog
        open={fotosAbierto}
        onOpenChange={setFotosAbierto}
        cotizacionId={cotizacion.id}
        plantilla={resolverPlantilla(cotizacion.plantilla_propuesta, cotizacion.tipo_evento)}
        actuales={{ imagen_portada: cotizacion.imagen_portada, imagen_seccion: cotizacion.imagen_seccion }}
        onGuardado={() => qc.invalidateQueries({ queryKey: ["cotizacion", id] })}
      />
      <VistaPreviaPropuesta
        abierta={previaAbierta}
        onAbiertaChange={setPreviaAbierta}
        datos={datosPrevia}
        condicionesDe={{ cotizacionId: cotizacion.id }}
        indiceInicial={Math.max(0, versiones.findIndex((v) => v.id === activeId))}
      />
    </div>
  );
}

/* ============= helpers ============= */

function capitalizar(t: string): string {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Etapas de la cotización con la actual resaltada (mismo patrón que la ficha del evento). */
/**
 * QA2 #20 · una etapa por la que no se pasó (aprobar sin enviar, aprobar sin que el cliente
 * aceptara por el enlace) no se marca con ✓: queda tachada y lo dice al pasar el cursor.
 */
function LineaEstados({ actual, hechas }: { actual: number; hechas: boolean[] }) {
  return (
    <ol className="flex items-center gap-1 overflow-x-auto pb-1 text-[12.5px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Etapas de la cotización">
      {ETAPAS.map((e, i) => {
        const aqui = i === actual;
        const hecho = i < actual && hechas[i] !== false;
        const saltada = i < actual && hechas[i] === false;
        return (
          <li key={e} className="flex shrink-0 items-center gap-1" aria-current={aqui ? "step" : undefined}>
            {i > 0 && <span className={cn("h-px w-4 sm:w-6", i <= actual ? "bg-primary/50" : "bg-border")} aria-hidden />}
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-1",
                aqui && "bg-primary font-medium text-primary-foreground",
                hecho && "text-primary",
                !aqui && !hecho && "text-muted-foreground",
                saltada && "line-through decoration-muted-foreground/60"
              )}
              title={saltada ? (i === 1 ? "No se registró el envío al cliente" : "El cliente no la aceptó desde el enlace") : undefined}
            >
              {hecho && <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden />}
              {e}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Sección de la columna lateral: título y contenido, separada por una línea fina. */
function Bloque({ titulo, children }: { titulo: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-6 first:border-t-0 first:pt-0">
      <h2 className="text-[15px] font-semibold text-foreground">{titulo}</h2>
      {children}
    </section>
  );
}

function Dato({ icono: Icono, children }: { icono: typeof Phone; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <Icono className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
