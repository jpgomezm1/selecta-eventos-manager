import { mensajeError } from "@/lib/errores";
import { cantidadInicialMenaje } from "@/lib/menajeSugerido";
import { useMemo, useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/use-toast";

import {
  getCotizacionDetalle,
  updateVersionCotizacion,
  savePersonalAsignaciones,
  loadPersonalAsignaciones,
  getPlatosVendibles,
  getTransporteTarifas,
  getPersonalCostosCatalogo,
  getEventoIdDeVersion,
} from "@/integrations/supabase/apiCotizador";
import { menajeCatalogoList } from "@/integrations/supabase/apiMenaje";
import { aplicarMenajeIncluido } from "@/lib/menajeIncluido";
import { MenajeIncluidoSwitch } from "@/components/Cotizador/MenajeIncluidoSwitch";

import type {
  CotizacionItemsState,
  PlatoCatalogo,
  PersonalCosto,
  TransporteTarifa,
  PersonalAsignacion,
} from "@/types/cotizador";
import type { MenajeCatalogo } from "@/types/menaje";

import { CotizadorStepper } from "@/components/Cotizador/CotizadorStepper";
import { PlatosSelector } from "@/components/Cotizador/PlatosSelector";
import { PersonalSelector } from "@/components/Cotizador/PersonalSelector";
import { TransporteSelector } from "@/components/Cotizador/TransporteSelector";
import { TransporteCalculado, AvisoTransporteDesactualizado } from "@/components/Cotizador/TransporteCalculado";
import { entradasDesdeCotizacion, faltaMotivoTransporte } from "@/lib/transporteCotizacion";
import { MenajeSelector } from "@/components/Cotizador/MenajeSelector";
import { TercerosEditor } from "@/components/Cotizador/TercerosEditor";
import { avisosCotizacion } from "@/lib/validacionCotizacion";
import { confirmar } from "@/lib/confirmar";
import { hoyISO } from "@/lib/formato";
import { totalTerceros } from "@/lib/terceros";
import { ResumenCotizacion } from "@/components/Cotizador/ResumenCotizacion";
import { BotonVistaPrevia, VistaPreviaPropuesta } from "@/components/Cotizador/VistaPreviaPropuesta";
import { propuestaDesdeBorrador, type CotizacionPropuesta } from "@/lib/vistaPreviaPropuesta";
import { PageHeader } from "@/components/Layout/PageHeader";
import { useAuth } from "@/hooks/useAuth";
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

import {
  ArrowLeft,
  ArrowRight,
  Utensils,
  Users,
  Truck,
  Package,
  CheckCircle2,
  FileText,
  Pencil,
  Eye,
} from "lucide-react";
import { nombrePersonal, precioPorPersona, subtotalPersonal, totalPersonal } from "@/lib/cotizacionPersonal";
import { useRecargoPersonal } from "@/hooks/useRecargoPersonal";
import { horasJornadaEvento } from "@/lib/horasTurno";
import { cobraPorHora } from "@/lib/cotizacionPersonal";

export default function VersionEditorWizard() {
  const { id, versionId } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [currentStep, setCurrentStep] = useState(1);
  const [editingItems, setEditingItems] = useState<CotizacionItemsState>({
    platos: [],
    personal: [],
    transportes: [],
    menaje: [],
  });
  const [versionName, setVersionName] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [totalOverride, setTotalOverride] = useState<number | null>(null);
  const [zeroConfirmOpen, setZeroConfirmOpen] = useState(false);

  const { roles } = useAuth();
  const isAdmin = roles.includes("admin");

  // Si admin guarda con override=0, primero pedir confirmación explícita.
  // Cualquier otro valor (incluido NULL) guarda directo.
  const handleGuardar = async () => {
    // QA2 #27 · cantidades fuera de proporción o fecha pasada: se pregunta antes de guardar.
    const avisos = avisosCotizacion({
      items: [editingItems],
      invitados: Number(data?.cotizacion.numero_invitados) || 0,
      fecha: data?.cotizacion.fecha_evento_estimada ?? null,
      hoy: hoyISO(),
    });
    if (avisos.length > 0) {
      const ok = await confirmar({ title: "¿Guardar así?", description: avisos.join(" "), confirmText: "Guardar igual" });
      if (!ok) return;
    }
    if (totalOverride === 0) {
      setZeroConfirmOpen(true);
      return;
    }
    guardar();
  };

  // Load cotizacion data
  const { data, isLoading, error } = useQuery({
    queryKey: ["cotizacion", id],
    queryFn: () => getCotizacionDetalle(id!),
    enabled: !!id,
  });

  // Load catalogues
  // F0.2.9 · una versión con evento no se edita directo (el servidor también lo rechaza).
  const { data: eventoDeVersion } = useQuery({
    queryKey: ["evento-de-version", versionId],
    queryFn: () => getEventoIdDeVersion(versionId!),
    enabled: !!versionId,
  });

  const { data: platos } = useQuery({
    queryKey: ["platosCatalogo"],
    queryFn: getPlatosVendibles,
  });
  const { data: transportes } = useQuery({
    queryKey: ["transporteTarifas"],
    queryFn: getTransporteTarifas,
  });
  const { data: personalCostos } = useQuery({
    queryKey: ["personalCostosCatalogo"],
    queryFn: getPersonalCostosCatalogo,
  });
  const { data: menajeCatalogo } = useQuery({
    queryKey: ["menaje-catalogo"],
    queryFn: menajeCatalogoList,
  });

  // Initialize editing items from version data + asignaciones
  useEffect(() => {
    if (!data || !versionId || initialized) return;
    const version = data.versiones.find((v) => v.id === versionId);
    if (!version) return;

    const init = async () => {
      setVersionName(version.nombre_opcion);
      setTotalOverride(version.total_override ?? null);
      try {
        const asignaciones = await loadPersonalAsignaciones(versionId);
        const personalWithAsig = version.items.personal.map((p) => ({
          ...p,
          asignados: asignaciones[p.personal_costo_id] ?? [],
        }));
        setEditingItems({ ...version.items, personal: personalWithAsig });
      } catch {
        setEditingItems(version.items);
      }
      setInitialized(true);
    };
    init();
  }, [data, versionId, initialized]);

  const version = data?.versiones.find((v) => v.id === versionId);
  const invitados = data?.cotizacion.numero_invitados ?? 0;
  // Jornada del evento para cargos por hora (F0.2.1).
  const horasEvento = horasJornadaEvento({
    horaMontajeInicio: data?.cotizacion.hora_montaje_inicio ?? null,
    horaInicio: data?.cotizacion.hora_inicio ?? null,
    horaFin: data?.cotizacion.hora_fin ?? null,
  });

  // El lugar vive a nivel cotización (no versión); aplica a todas. El total
  // sugerido del Resumen DEBE incluirlo para que el override del admin sea
  // contra el monto que el cliente ve, no contra "items sin lugar".
  // Si el cliente paga el lugar directamente, no entra al total.
  const lugarPagadoPorCliente = !!(data?.cotizacion as { lugar_pagado_por_cliente?: boolean } | undefined)?.lugar_pagado_por_cliente;
  const lugarCosto = useMemo(() => {
    if (lugarPagadoPorCliente) return 0;
    const lugares = data?.lugares ?? [];
    const sel = lugares.find((l) => l.es_seleccionado) ?? lugares[0];
    return Number(sel?.precio_referencia ?? 0);
  }, [data?.lugares, lugarPagadoPorCliente]);

  // Subtotals
  // Recargo de ley del personal (noche, domingo, festivo), con la fecha y el horario de la cotización.
  const conRecargo = useRecargoPersonal(
    data?.cotizacion.fecha_evento_estimada,
    data?.cotizacion.hora_inicio,
    data?.cotizacion.hora_fin,
    useMemo(() => [editingItems], [editingItems]),
  );

  const calcSubtotales = (it: CotizacionItemsState) => {
    const platosTotal = it.platos.reduce((a, p) => a + p.precio_unitario * p.cantidad, 0);
    const personal = totalPersonal(conRecargo(it).personal);
    const transportesTotal = it.transportes.reduce((a, t) => a + t.tarifa_unitaria * t.cantidad, 0);
    const menaje = (it.menaje ?? []).reduce((a, m) => a + m.precio_alquiler * m.cantidad, 0);
    return {
      platos: platosTotal,
      personal,
      transportes: transportesTotal,
      menaje,
      terceros: totalTerceros(it),
      total: platosTotal + personal + transportesTotal + menaje + totalTerceros(it) + lugarCosto,
    };
  };


  // Lo que lleva la opción, para sugerir el personal según el menú.
  const menuPersonal = useMemo(() => {
    const catPlato = new Map((platos ?? []).map((p) => [p.id, p.categoria]));
    const catMenaje = new Map((menajeCatalogo ?? []).map((m) => [m.id, m.categoria]));
    return {
      platos: editingItems.platos.map((p) => ({ nombre: p.nombre, categoria: catPlato.get(p.plato_id) ?? null })),
      menaje: (editingItems.menaje ?? []).map((m) => ({ categoria: catMenaje.get(m.menaje_id) ?? null })),
    };
  }, [platos, menajeCatalogo, editingItems.platos, editingItems.menaje]);
  const subt = calcSubtotales(editingItems);

  // Vista previa: la propuesta con esta opción como está en pantalla (sin guardar)
  // y las demás opciones como están guardadas.
  const [previaAbierta, setPreviaAbierta] = useState(false);
  const categoriasPlato = useMemo(
    () => Object.fromEntries((platos ?? []).map((p) => [p.id, p.categoria])),
    [platos]
  );
  const datosPrevia = (() => {
    if (!previaAbierta || !data) return null;
    const c = data.cotizacion as CotizacionPropuesta;
    return propuestaDesdeBorrador({
      cotizacionId: c.id,
      nombre: c.nombre_cotizacion,
      clienteNombre: c.cliente?.nombre || c.cliente_nombre,
      lugarPagado: (c as { lugar_pagado_por_cliente?: boolean | null }).lugar_pagado_por_cliente,
      invitados: c.numero_invitados,
      fechaEvento: c.fecha_evento_estimada,
      horaInicio: c.hora_inicio,
      horaFin: c.hora_fin,
      horaMontajeInicio: c.hora_montaje_inicio,
      horaMontajeFin: c.hora_montaje_fin,
      comercial: c.comercial_encargado,
      tipoEvento: c.tipo_evento,
      plantilla: c.plantilla_propuesta,
      imagenPortada: c.imagen_portada,
      imagenSeccion: c.imagen_seccion,
      modoIva: c.modo_iva,
      ivaPct: c.iva_pct,
      venceAt: c.vence_at,
      fechaEnvio: c.fecha_envio,
      creadaEn: c.created_at,
      lugares: data.lugares ?? [],
      ubicacion: c.ubicacion_evento,
      opciones: data.versiones.map((v) =>
        v.id === versionId
          ? { id: v.id, nombre_opcion: versionName.trim() || v.nombre_opcion, items: editingItems, total_override: totalOverride }
          : { id: v.id, nombre_opcion: v.nombre_opcion, items: v.items, total_override: v.total_override }
      ),
      categoriasPlato,
    });
  })();

  // Item mutation helpers
  const mutate = (updater: (it: CotizacionItemsState) => CotizacionItemsState) => {
    setEditingItems((prev) => updater(prev));
  };

  // F2.4.7 · entradas del transporte calculado.
  const platosReventa = new Set((platos ?? []).filter((p) => p.es_reventa).map((p) => p.id));
  const entradasTransporte = entradasDesdeCotizacion({
    items: editingItems,
    platosReventa,
    fecha: data?.cotizacion.fecha_evento_estimada ?? null,
    horaInicio: data?.cotizacion.hora_inicio ?? null,
    horaFin: data?.cotizacion.hora_fin ?? null,
    horaMontaje: data?.cotizacion.hora_montaje_inicio ?? null,
    lugares: data?.lugares ?? [],
  });

  const addPlato = (plato: PlatoCatalogo) =>
    mutate((it) => {
      const idx = it.platos.findIndex((p) => p.plato_id === plato.id);
      if (idx >= 0) {
        const copy = [...it.platos];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
        return { ...it, platos: copy };
      }
      return {
        ...it,
        platos: [
          ...it.platos,
          { plato_id: plato.id, nombre: plato.nombre, precio_unitario: Number(plato.precio), cantidad: 1 },
        ],
      };
    });

  const addPersonal = (p: PersonalCosto) =>
    mutate((it) => {
      const idx = it.personal.findIndex((x) => x.personal_costo_id === p.id);
      if (idx >= 0) {
        const copy = [...it.personal];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
        return { ...it, personal: copy };
      }
      return {
        ...it,
        personal: [
          ...it.personal,
          {
            personal_costo_id: p.id,
            rol: p.rol,
            tarifa_estimada_por_persona: Number(p.tarifa) || 0,
            cantidad: 1,
            modalidad_cobro: p.modalidad_cobro,
            horas: cobraPorHora(p.modalidad_cobro) ? horasEvento : null,
          },
        ],
      };
    });

  const addTransporte = (t: TransporteTarifa) =>
    mutate((it) => {
      const idx = it.transportes.findIndex((x) => x.transporte_id === t.id);
      if (idx >= 0) {
        const copy = [...it.transportes];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
        return { ...it, transportes: copy };
      }
      return {
        ...it,
        transportes: [
          ...it.transportes,
          { transporte_id: t.id, lugar: t.lugar, tarifa_unitaria: Number(t.tarifa), cantidad: 1 },
        ],
      };
    });

  const addMenaje = (m: MenajeCatalogo) =>
    mutate((it) => {
      const menaje = it.menaje ?? [];
      const idx = menaje.findIndex((x) => x.menaje_id === m.id);
      if (idx >= 0) {
        const copy = [...menaje];
        copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
        return { ...it, menaje: copy };
      }
      return {
        ...it,
        menaje: [
          ...menaje,
          { menaje_id: m.id, nombre: m.nombre, precio_alquiler: it.menaje_incluido ? 0 : Number(m.precio_alquiler), cantidad: cantidadInicialMenaje(m.categoria, invitados) },
        ],
      };
    });

  const cambiarMenajeIncluido = (incluido: boolean) =>
    mutate((it) =>
      aplicarMenajeIncluido(it, incluido, (id) =>
        Number((menajeCatalogo ?? []).find((x) => x.id === id)?.precio_alquiler ?? 0)
      )
    );

  const updateQty = (tipo: keyof CotizacionItemsState, itemId: string, qty: number) =>
    mutate((it) => {
      if (qty <= 0) {
        // Remove item when quantity reaches 0
        if (tipo === "platos") return { ...it, platos: it.platos.filter((x) => x.plato_id !== itemId) };
        if (tipo === "personal") return { ...it, personal: it.personal.filter((x) => x.personal_costo_id !== itemId) };
        if (tipo === "menaje") return { ...it, menaje: (it.menaje ?? []).filter((x) => x.menaje_id !== itemId) };
        return { ...it, transportes: it.transportes.filter((x) => x.transporte_id !== itemId) };
      }
      if (tipo === "platos")
        return { ...it, platos: it.platos.map((x) => (x.plato_id === itemId ? { ...x, cantidad: qty } : x)) };
      if (tipo === "personal")
        return { ...it, personal: it.personal.map((x) => (x.personal_costo_id === itemId ? { ...x, cantidad: qty } : x)) };
      if (tipo === "menaje")
        return { ...it, menaje: (it.menaje ?? []).map((x) => (x.menaje_id === itemId ? { ...x, cantidad: qty } : x)) };
      return { ...it, transportes: it.transportes.map((x) => (x.transporte_id === itemId ? { ...x, cantidad: qty } : x)) };
    });

  const removeItem = (tipo: keyof CotizacionItemsState, itemId: string) =>
    mutate((it) => {
      if (tipo === "platos") return { ...it, platos: it.platos.filter((x) => x.plato_id !== itemId) };
      if (tipo === "personal") return { ...it, personal: it.personal.filter((x) => x.personal_costo_id !== itemId) };
      if (tipo === "menaje") return { ...it, menaje: (it.menaje ?? []).filter((x) => x.menaje_id !== itemId) };
      return { ...it, transportes: it.transportes.filter((x) => x.transporte_id !== itemId) };
    });

  const toggleAsignacion = (costoId: string, persona: PersonalAsignacion) =>
    mutate((it) => ({
      ...it,
      personal: it.personal.map((p) => {
        if (p.personal_costo_id !== costoId) return p;
        const current = p.asignados ?? [];
        const exists = current.some((a) => a.personal_id === persona.personal_id);
        return {
          ...p,
          asignados: exists
            ? current.filter((a) => a.personal_id !== persona.personal_id)
            : [...current, persona],
        };
      }),
    }));

  // Save mutation
  const { mutate: guardar, isPending: guardando } = useMutation({
    mutationFn: async () => {
      if (faltaMotivoTransporte(editingItems.transportes)) {
        throw new Error("Hay una tarifa de transporte calculada que se cambió sin escribir el motivo (paso Transporte).");
      }
      await updateVersionCotizacion(
        id!,
        versionId!,
        editingItems,
        versionName.trim() || undefined,
        { totalOverride }
      );
      await savePersonalAsignaciones(versionId!, editingItems.personal);
    },
    onSuccess: () => {
      toast({
        title: "Cambios guardados",
        description: "La opción se actualizó.",
      });
      qc.invalidateQueries({ queryKey: ["cotizacion", id] });
      nav(`/cotizaciones/${id}`);
    },
    onError: (e) =>
      toast({ title: "Error", description: mensajeError(e), variant: "destructive" }),
  });

  // Navigation
  // F0.7.12 · quien hace scroll es <main> (AppLayout), no la ventana.
  const scrollToTop = () =>
    (document.querySelector("main") ?? window).scrollTo({ top: 0, behavior: "smooth" });
  const goNext = () => {
    setCurrentStep((s) => Math.min(s + 1, 5));
    scrollToTop();
  };
  const goPrev = () => {
    setCurrentStep((s) => Math.max(s - 1, 1));
    scrollToTop();
  };
  const goToStep = (step: number) => {
    setCurrentStep(step);
    scrollToTop();
  };

  // Stepper steps (5 steps, no "Información del Evento")
  const steps = useMemo(
    () => [
      {
        index: 1,
        label: "Menu y Platos",
        icon: Utensils,
        isComplete: editingItems.platos.length > 0,
        isSkippable: true,
        itemCount: editingItems.platos.length,
      },
      {
        index: 2,
        label: "Personal",
        icon: Users,
        isComplete: editingItems.personal.length > 0,
        isSkippable: true,
        itemCount: editingItems.personal.length,
      },
      {
        index: 3,
        label: "Menaje",
        icon: Package,
        isComplete: (editingItems.menaje ?? []).length > 0,
        isSkippable: true,
        itemCount: (editingItems.menaje ?? []).length,
      },
      {
        index: 4,
        label: "Transporte",
        icon: Truck,
        isComplete: editingItems.transportes.length > 0,
        isSkippable: true,
        itemCount: editingItems.transportes.length,
      },
      {
        index: 5,
        label: "Resumen",
        icon: CheckCircle2,
        isComplete: false,
        isSkippable: false,
      },
    ],
    [editingItems]
  );

  // Loading state
  if (isLoading || !initialized) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-8 h-8 rounded-full bg-muted/70 animate-pulse" />
          <p className="text-sm text-muted-foreground">Cargando opción…</p>
        </div>
      </div>
    );
  }

  if (error || !data || !version) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center space-y-4 text-center">
          <FileText className="h-8 w-8 text-destructive" strokeWidth={1.5} />
          <h3 className="text-lg font-semibold text-foreground">Error al cargar</h3>
          <p className="text-sm text-muted-foreground">No se pudo cargar esta opción de la cotización</p>
          <Button onClick={() => nav(`/cotizaciones/${id}`)} variant="outline">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Volver a la cotización
          </Button>
        </div>
      </div>
    );
  }

  if (eventoDeVersion) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center space-y-4">
        <FileText className="mx-auto h-8 w-8 text-warning" strokeWidth={1.5} />
        <h3 className="text-lg font-semibold text-foreground">Esta opción ya tiene un evento en marcha</h3>
        <p className="text-sm text-muted-foreground">
          Fue aprobada y cocina, compras y bodega ya trabajan con ella. Editarla aquí no cambiaría el
          evento y dejaría a las áreas con datos viejos. Los cambios de un evento aprobado se piden a
          Catalina o Sandra.
        </p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => nav(`/cotizaciones/${id}`)} variant="outline">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Volver a la cotización
          </Button>
          <Button onClick={() => nav(`/eventos/${eventoDeVersion}`)}>Ver el evento</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-28 space-y-6">
      {/* Header */}
      <PageHeader
        kicker={`Editar opción · ${data.cotizacion.nombre_cotizacion}`}
        title={
          editingName ? (
            <Input
              autoFocus
              value={versionName}
              onChange={(e) => setVersionName(e.target.value)}
              onBlur={() => setEditingName(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") setEditingName(false);
              }}
              className="font-serif text-[28px] md:text-[34px] h-12 max-w-md border-primary"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingName(true)}
              aria-label="Editar nombre de la opción"
              className="group inline-flex items-center gap-2 text-left transition-colors hover:text-primary"
            >
              {versionName || version.nombre_opcion}
              <Pencil className="h-4 w-4 text-muted-foreground group-hover:text-primary" strokeWidth={1.75} />
            </button>
          )
        }
        description={`${invitados} invitados · ajusta los items por categoría`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" onClick={() => nav(`/cotizaciones/${id}`)} size="sm">
              <ArrowLeft className="h-4 w-4 mr-1" />
              Volver a cotización
            </Button>
            <BotonVistaPrevia onClick={() => setPreviaAbierta(true)} />
          </div>
        }
        size="md"
        className="mb-8"
      />

      {/* Stepper */}
      <CotizadorStepper steps={steps} currentStep={currentStep} onStepClick={goToStep} />

      <div className="mt-8">
        {/* Step 1: Platos */}
        {currentStep === 1 && (
          <PlatosSelector
            data={platos ?? []}
            onAdd={addPlato}
            itemsSeleccionados={editingItems.platos.map((p) => ({
              plato_id: p.plato_id,
              cantidad: p.cantidad,
            }))}
            onQtyChange={(itemId, qty) => updateQty("platos", itemId, qty)}
          />
        )}

        {/* Step 2: Personal */}
        {currentStep === 2 && (
          <PersonalSelector
            data={personalCostos ?? []}
            onAdd={addPersonal}
            itemsSeleccionados={editingItems.personal.map((p) => ({
              personal_costo_id: p.personal_costo_id,
              cantidad: p.cantidad,
              asignados: p.asignados,
              horas: p.horas,
              recargo: p.recargo,
              recargo_detalle: p.recargo_detalle,
            }))}
            onQtyChange={(itemId, qty) => updateQty("personal", itemId, qty)}
            horasEvento={horasEvento}
            onHorasChange={(itemId, horas) =>
              mutate((it) => ({
                ...it,
                personal: it.personal.map((x) =>
                  x.personal_costo_id === itemId ? { ...x, horas, horas_manual: horas != null } : x
                ),
              }))
            }
            invitados={invitados}
            menu={menuPersonal}
            onToggleAsignacion={toggleAsignacion}
          />
        )}

        {/* Step 3: Menaje */}
        {currentStep === 3 && (
          <>
          <MenajeIncluidoSwitch incluido={editingItems.menaje_incluido === true} onChange={cambiarMenajeIncluido} />
          <MenajeSelector
            data={menajeCatalogo ?? []}
            onAdd={addMenaje}
            itemsSeleccionados={(editingItems.menaje ?? []).map((m) => ({
              menaje_id: m.menaje_id,
              cantidad: m.cantidad,
            }))}
            onQtyChange={(itemId, qty) => updateQty("menaje", itemId, qty)}
            fechaEvento={data.cotizacion.fecha_evento_estimada}
          />
          </>
        )}

        {/* Step 4 (después del menaje, recorrido #12): Transporte */}
        {currentStep === 4 && (
          <TransporteCalculado
            entradas={entradasTransporte}
            items={editingItems.transportes}
            onCambiar={(fn) => mutate((it) => ({ ...it, transportes: fn(it.transportes) }))}
            respaldo={
              <TransporteSelector
                data={transportes ?? []}
                onAdd={addTransporte}
                itemsSeleccionados={editingItems.transportes.map((t) => ({
                  transporte_id: t.transporte_id,
                  cantidad: t.cantidad,
                }))}
                onQtyChange={(itemId, qty) => updateQty("transportes", itemId, qty)}
              />
            }
          />
        )}

        {/* Step 5: Resumen */}
        {currentStep === 5 && (
          <TercerosEditor
            terceros={editingItems.terceros ?? []}
            onChange={(terceros) => mutate((it) => ({ ...it, terceros }))}
          />
        )}
        {currentStep === 5 && <AvisoTransporteDesactualizado entradas={entradasTransporte} items={editingItems.transportes} onIr={() => setCurrentStep(4)} />}
        {currentStep === 5 && (
          <ResumenCotizacion
            invitados={invitados}
            items={conRecargo(editingItems)}
            total={subt.total}
            subtotales={{
              platos: subt.platos,
              personal: subt.personal,
              transportes: subt.transportes,
              menaje: subt.menaje,
            }}
            lugarCosto={lugarCosto}
            onQtyChange={(tipo, itemId, qty) => updateQty(tipo, itemId, qty)}
            onRemove={(tipo, itemId) => removeItem(tipo, itemId)}
            totalOverride={totalOverride}
            onTotalOverrideChange={isAdmin ? setTotalOverride : undefined}
            onGuardar={handleGuardar}
            guardando={guardando}
            fullWidth
          />
        )}
      </div>

      {/* Floating bottom bar (steps 1-4) */}
      {currentStep < 5 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 bg-card border-t border-border shadow-[var(--shadow-elegant)] lg:left-[var(--ancho-menu,0px)]">
          <div className="mx-auto max-w-[1400px] px-5 py-3 lg:px-10 flex flex-wrap items-center justify-between gap-3">
            {/* Left: Back button */}
            <Button
              variant="outline"
              onClick={goPrev}
              disabled={currentStep === 1}
              size="sm"
              className="h-9"
            >
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              Anterior
            </Button>

            {/* Center: Summary badges + total */}
            <div className="flex items-center space-x-3 overflow-x-auto mx-4">
              <div className="hidden sm:flex items-center space-x-2">
                {editingItems.platos.length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {editingItems.platos.length} platos
                  </Badge>
                )}
                {editingItems.personal.length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {editingItems.personal.length} personal
                  </Badge>
                )}
                {editingItems.transportes.length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {editingItems.transportes.length} transportes
                  </Badge>
                )}
                {(editingItems.menaje ?? []).length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {(editingItems.menaje ?? []).length} menaje
                  </Badge>
                )}
              </div>
              <span className="font-mono text-lg font-semibold text-primary tabular-nums whitespace-nowrap">
                $ {subt.total.toLocaleString("es-CO")}
              </span>
            </div>

            {/* Right: Skip + Next buttons */}
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                onClick={goNext}
                size="sm"
                className="h-9 text-muted-foreground hover:text-foreground hidden sm:flex"
              >
                Saltar
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPreviaAbierta(true)}
                aria-label="Vista previa"
                className="h-9 px-2 text-muted-foreground hover:text-foreground sm:hidden"
              >
                <Eye className="h-4 w-4" strokeWidth={1.75} />
              </Button>
              <Button onClick={goNext} size="sm" className="h-9">
                Siguiente
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </div>
          </div>
        </div>
      )}

      <VistaPreviaPropuesta
        abierta={previaAbierta}
        onAbiertaChange={setPreviaAbierta}
        datos={datosPrevia}
        condicionesDe={{ cotizacionId: data.cotizacion.id }}
        indiceInicial={Math.max(0, data.versiones.findIndex((v) => v.id === versionId))}
      />

      <AlertDialog
        open={zeroConfirmOpen}
        onOpenChange={(open) => {
          setZeroConfirmOpen(open);
          // Al cancelar el dialog, revertimos el override $0 al valor que tenía
          // la versión en BD para que no quede un estado volátil que se pierda.
          if (!open) {
            setTotalOverride(version?.total_override ?? null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar total $0</AlertDialogTitle>
            <AlertDialogDescription>
              El total de esta opción quedó en <strong>$0</strong>. El cliente
              verá una propuesta sin costo y la cotización se guardará así.
              Esta acción se puede revertir desde el editor pero queda
              registrada en el historial de cambios.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setZeroConfirmOpen(false);
                guardar();
              }}
            >
              Confirmar y guardar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
