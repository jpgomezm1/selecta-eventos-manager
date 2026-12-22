import { cn } from "@/lib/utils";
import { getCostosPorPorcion } from "@/integrations/supabase/apiCotizador";
import { useParametro } from "@/hooks/useParametro";
import { margenAlimentos } from "@/lib/margenCotizacion";
import { precioConLista, listaVigente, type ItemTipo } from "@/lib/listasPrecio";
import { getListaDeCliente } from "@/integrations/supabase/apiListasPrecio";
import { MODO_IVA_LABEL, type ModoIva } from "@/lib/impuestos";
import { listEmpresasEmisoras } from "@/integrations/supabase/apiCartera";
import { ErrorCampo } from "@/components/ErrorCampo";
import { leerBorrador, guardarBorrador, borrarBorrador, type BorradorCotizador } from "@/lib/borradorCotizador";
import { listComerciales } from "@/integrations/supabase/apiUsuarios";
import { mensajeError } from "@/lib/errores";
import { confirmar } from "@/lib/confirmar";
import { fechaLocal, hoyISO } from "@/lib/formato";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { nextOpcionLetra } from "@/lib/cotizadorOpciones";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/use-toast";

import {
  getPlatosVendibles,
  getTransporteTarifas,
  getPersonalCostosCatalogo,
  createCotizacionWithVersions,
  savePersonalAsignaciones,
} from "@/integrations/supabase/apiCotizador";
import { menajeCatalogoList } from "@/integrations/supabase/apiMenaje";
import { aplicarMenajeIncluido } from "@/lib/menajeIncluido";
import { MenajeIncluidoSwitch } from "@/components/Cotizador/MenajeIncluidoSwitch";

import type {
  CotizacionWithVersionsDraft,
  CotizacionItemsState,
  PlatoCatalogo,
  PersonalCosto,
  TransporteTarifa,
  PersonalAsignacion,
} from "@/types/cotizador";
import type { MenajeCatalogo } from "@/types/menaje";

import { ResumenCotizacion } from "@/components/Cotizador/ResumenCotizacion";
import { BotonVistaPrevia, VistaPreviaPropuesta } from "@/components/Cotizador/VistaPreviaPropuesta";
import { propuestaDesdeBorrador } from "@/lib/vistaPreviaPropuesta";
import { CotizadorStepper } from "@/components/Cotizador/CotizadorStepper";
import { PlatosSelector } from "@/components/Cotizador/PlatosSelector";
import { PersonalSelector } from "@/components/Cotizador/PersonalSelector";
import { TransporteSelector } from "@/components/Cotizador/TransporteSelector";
import { TransporteCalculado, AvisoTransporteDesactualizado } from "@/components/Cotizador/TransporteCalculado";
import { entradasDesdeCotizacion, faltaMotivoTransporte } from "@/lib/transporteCotizacion";
import { MenajeSelector } from "@/components/Cotizador/MenajeSelector";
import { TercerosEditor } from "@/components/Cotizador/TercerosEditor";
import { avisosCotizacion } from "@/lib/validacionCotizacion";
import { totalTerceros } from "@/lib/terceros";
import { ClienteSelector } from "@/components/Cotizador/ClienteSelector";
import { ContactoSelector } from "@/components/Cotizador/ContactoSelector";
import { LugaresSelector } from "@/components/Cotizador/LugaresSelector";
import type { Cliente, ContactoCliente } from "@/integrations/supabase/apiClientes";
import type { LugarOption, Alcance } from "@/types/cotizador";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { cantidadInicialMenaje } from "@/lib/menajeSugerido";
import { useAuth } from "@/hooks/useAuth";
import { horasJornadaEvento } from "@/lib/horasTurno";
import { cobraPorHora, totalPersonal } from "@/lib/cotizacionPersonal";
import { useRecargoPersonal } from "@/hooks/useRecargoPersonal";

import {
  Users,
  Calendar,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  Copy,
  Clock,
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  Utensils,
  Truck,
  Package,
  CheckCircle2,
  Eye,
} from "lucide-react";

/** Ejemplo del nombre con el mes y el año de hoy (antes decía "Diciembre 2024"). */
const MES_EJEMPLO = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(new Date()).replace(/^./, (c) => c.toUpperCase()).replace(" de ", " ");

type FormValues = {
  nombre_cotizacion: string;
  cliente_nombre: string;
  numero_invitados: number;
  fecha_evento_estimada?: string;
  ubicacion_evento?: string;
  comercial_encargado: string;
  contacto_telefono?: string;
  contacto_correo?: string;
  hora_inicio?: string;
  hora_fin?: string;
  hora_montaje_inicio?: string;
  hora_montaje_fin?: string;
  cliente_id?: string | null;
};

type OpcionState = {
  key: string;
  nombre_opcion: string;
  items: CotizacionItemsState;
  /** Total manual asignado por admin para esta opción. NULL = usar total calculado. */
  total_override?: number | null;
};

export default function Cotizador() {
  const nav = useNavigate();
  const { toast } = useToast();
  const { roles, user } = useAuth();
  const usuarioId = user?.id;
  const isAdmin = roles.includes("admin");

  const { register, handleSubmit, watch, reset, setValue } = useForm<FormValues>({
    defaultValues: {
      nombre_cotizacion: "",
      cliente_nombre: "",
      numero_invitados: 50,
      fecha_evento_estimada: "",
      ubicacion_evento: "",
      comercial_encargado: "",
      contacto_telefono: "",
      contacto_correo: "",
      hora_inicio: "",
      hora_fin: "",
      hora_montaje_inicio: "",
      hora_montaje_fin: "",
    },
  });

  const invitados = watch("numero_invitados") || 0;
  const nombreCotizacion = watch("nombre_cotizacion");

  // Horas que se le cobran a cada cargo "por hora": montaje + evento (F0.2.1).
  const horaMontajeInicio = watch("hora_montaje_inicio");
  const horaInicio = watch("hora_inicio");
  const horaFin = watch("hora_fin");
  const horasEvento = horasJornadaEvento({ horaMontajeInicio, horaInicio, horaFin });

  // Wizard step
  const [currentStep, setCurrentStep] = useState(1);

  // Cliente selector state
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);
  const [selectedContacto, setSelectedContacto] = useState<ContactoCliente | null>(null);

  // Lugares state
  const [lugares, setLugares] = useState<LugarOption[]>([
    { nombre: "", es_seleccionado: true },
  ]);

  // Catálogos
  const { data: comerciales } = useQuery({ queryKey: ["comerciales"], queryFn: listComerciales });
  // Recorrido #5 · si quien cotiza es comercial, queda como encargado (se puede cambiar).
  useEffect(() => {
    if (!comerciales?.length || watch("comercial_encargado")) return;
    const yo = comerciales.find((c) => c.user_id === usuarioId);
    if (yo) setValue("comercial_encargado", yo.nombre);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comerciales, usuarioId]);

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

  // Opciones de cotización (al menos una)
  const [opciones, setOpciones] = useState<OpcionState[]>([
    {
      key: crypto.randomUUID(),
      nombre_opcion: "Opción A",
      items: { platos: [], personal: [], transportes: [], menaje: [] },
    },
  ]);
  const [activeKey, setActiveKey] = useState(opciones[0].key);

  // IVA: vacío = el modo del cliente (o "solo indicado"). Va en el borrador (QA 21-dic, hallazgo 9).
  const [modoIva, setModoIva] = useState<ModoIva | "">("");

  // ── F0.7.11 · borrador local: un clic fuera no pierde la cotización ──────
  const valoresForm = watch();
  const tieneContenido =
    !!valoresForm.nombre_cotizacion?.trim() ||
    opciones.some((o) => o.items.platos.length + o.items.personal.length + o.items.transportes.length + (o.items.menaje?.length ?? 0) > 0);
  const [borradorPendiente, setBorradorPendiente] = useState<BorradorCotizador | null>(() => leerBorrador(usuarioId));
  useEffect(() => {
    if (borradorPendiente || !tieneContenido) return; // no pisar un borrador por decidir
    const t = setTimeout(
      () =>
        guardarBorrador(usuarioId, {
          ts: Date.now(),
          valores: valoresForm,
          opciones,
          activeKey,
          selectedCliente,
          selectedContacto,
          lugares,
          currentStep,
          modoIva,
        }),
      800
    );
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(valoresForm), opciones, activeKey, selectedCliente, selectedContacto, lugares, currentStep, modoIva, borradorPendiente]);
  useEffect(() => {
    if (!tieneContenido) return;
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [tieneContenido]);
  const recuperarBorrador = () => {
    const b = borradorPendiente!;
    reset(b.valores as FormValues);
    setOpciones(b.opciones as OpcionState[]);
    setActiveKey(b.activeKey);
    setSelectedCliente(b.selectedCliente as Cliente | null);
    setSelectedContacto(b.selectedContacto as ContactoCliente | null);
    setLugares(b.lugares as LugarOption[]);
    setCurrentStep(b.currentStep);
    setModoIva((b.modoIva as ModoIva | "" | undefined) ?? "");
    setBorradorPendiente(null);
  };
  const descartarBorrador = () => {
    borrarBorrador(usuarioId);
    setBorradorPendiente(null);
  };
  const [editingOption, setEditingOption] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const current = opciones.find((o) => o.key === activeKey)!;

  // Lo que lleva la opción, para sugerir el personal según el menú.
  const menuPersonal = useMemo(() => {
    const catPlato = new Map((platos ?? []).map((p) => [p.id, p.categoria]));
    const catMenaje = new Map((menajeCatalogo ?? []).map((m) => [m.id, m.categoria]));
    return {
      platos: current.items.platos.map((p) => ({ nombre: p.nombre, categoria: catPlato.get(p.plato_id) ?? null })),
      menaje: (current.items.menaje ?? []).map((m) => ({ categoria: catMenaje.get(m.menaje_id) ?? null })),
    };
  }, [platos, menajeCatalogo, current.items.platos, current.items.menaje]);

  // Helpers cantidades + totales
  // Si el cliente paga el lugar directamente, no entra al total de la cotización.
  const [lugarPagado, setLugarPagado] = useState(false);
  const lugarCosto = lugarPagado
    ? 0
    : lugares
        .filter((l) => l.es_seleccionado && (l.precio_referencia ?? 0) > 0)
        .reduce((a, l) => a + (l.precio_referencia ?? 0), 0);

  // Recargo de ley del personal (noche, domingo, festivo), en vivo con la fecha y el horario.
  const conRecargo = useRecargoPersonal(
    watch("fecha_evento_estimada"),
    horaInicio,
    horaFin,
    useMemo(() => opciones.map((o) => o.items), [opciones]),
  );

  const calcSubtotales = (it: CotizacionItemsState) => {
    const platos = it.platos.reduce((a, p) => a + p.precio_unitario * p.cantidad, 0);
    const personal = totalPersonal(conRecargo(it).personal);
    const transportes = it.transportes.reduce((a, t) => a + t.tarifa_unitaria * t.cantidad, 0);
    const menaje = (it.menaje ?? []).reduce((a, m) => a + m.precio_alquiler * m.cantidad, 0);
    const terceros = totalTerceros(it);
    return { platos, personal, transportes, menaje, terceros, lugar: lugarCosto, total: platos + personal + transportes + menaje + terceros + lugarCosto };
  };

  const addOpcion = () => {
    const nextIndex = opciones.length + 1;
    const key = crypto.randomUUID();
    const letra = nextOpcionLetra(nextIndex);
    setOpciones((prev) => [
      ...prev,
      {
        key,
        nombre_opcion: `Opción ${letra}`,
        items: { platos: [], personal: [], transportes: [], menaje: [] },
      },
    ]);
    setActiveKey(key);
    toast({
      title: "Nueva opción agregada",
      description: `Se creó la Opción ${letra} lista para personalizar`,
    });
  };

  const duplicateOpcion = (sourceKey: string) => {
    const source = opciones.find((o) => o.key === sourceKey);
    if (!source) return;

    const key = crypto.randomUUID();

    setOpciones((prev) => [
      ...prev,
      {
        key,
        nombre_opcion: `${source.nombre_opcion} - Copia`,
        items: JSON.parse(JSON.stringify(source.items)),
      },
    ]);
    setActiveKey(key);
    toast({
      title: "Opción duplicada",
      description: `Se creó una copia de "${source.nombre_opcion}"`,
    });
  };

  const startEditingOption = (key: string, currentName: string) => {
    setEditingOption(key);
    setEditingName(currentName);
  };

  const saveOptionName = () => {
    if (editingOption && editingName.trim()) {
      setOpciones((prev) =>
        prev.map((o) => (o.key === editingOption ? { ...o, nombre_opcion: editingName.trim() } : o))
      );
      setEditingOption(null);
      setEditingName("");
      toast({
        title: "Nombre actualizado",
        description: "El nombre de la opción se guardó correctamente",
      });
    }
  };

  const cancelEditingOption = () => {
    setEditingOption(null);
    setEditingName("");
  };

  const setOptionTotalOverride = (key: string, value: number | null) => {
    setOpciones((prev) =>
      prev.map((o) => (o.key === key ? { ...o, total_override: value } : o))
    );
  };

  const removeOpcion = async (key: string) => {
    if (opciones.length === 1) {
      toast({
        title: "No se puede eliminar",
        description: "Debe existir al menos una opción de cotización",
        variant: "destructive",
      });
      return;
    }

    const target = opciones.find((o) => o.key === key);
    const optionName = target?.nombre_opcion;
    const it = target?.items;
    const totalItems = it
      ? it.platos.length + it.personal.length + it.transportes.length + (it.menaje?.length ?? 0)
      : 0;
    if (
      totalItems > 0 &&
      !(await confirmar({
        title: `¿Eliminar la opción "${optionName}"?`,
        description: `Tiene ${totalItems} ${totalItems === 1 ? "ítem cargado" : "ítems cargados"} y se borra todo su contenido.`,
        destructive: true,
      }))
    )
      return;
    const idx = opciones.findIndex((o) => o.key === key);
    const newArr = opciones.filter((o) => o.key !== key);
    setOpciones(newArr);
    setActiveKey(newArr[Math.max(0, idx - 1)].key);

    toast({
      title: "Opción eliminada",
      description: `"${optionName}" fue eliminada correctamente`,
    });
  };

  const mutateAdd = (updater: (it: CotizacionItemsState) => CotizacionItemsState) => {
    setOpciones((prev) => prev.map((o) => (o.key === activeKey ? { ...o, items: updater(o.items) } : o)));
  };

  // F2.4.7 · entradas del transporte calculado (menaje, porciones, lugar y horas de la opción activa).
  const platosReventa = new Set((platos ?? []).filter((p) => p.es_reventa).map((p) => p.id));
  const entradasTransporte = entradasDesdeCotizacion({
    items: current.items,
    platosReventa,
    fecha: watch("fecha_evento_estimada"),
    horaInicio: watch("hora_inicio"),
    horaFin: watch("hora_fin"),
    horaMontaje: watch("hora_montaje_inicio"),
    lugares,
  });

  // Horas editadas a mano en un cargo: quedan fijas aunque cambie el horario.
  const updateHorasPersonal = (id: string, horas: number | null) =>
    mutateAdd((it) => ({
      ...it,
      personal: it.personal.map((x) =>
        x.personal_costo_id === id ? { ...x, horas, horas_manual: horas != null } : x
      ),
    }));

  // Si cambia el horario del evento, los cargos por hora que no se editaron a
  // mano siguen la jornada nueva, en todas las opciones.
  useEffect(() => {
    setOpciones((prev) =>
      prev.map((o) => ({
        ...o,
        items: {
          ...o.items,
          personal: o.items.personal.map((x) =>
            cobraPorHora(x.modalidad_cobro) && !x.horas_manual ? { ...x, horas: horasEvento } : x
          ),
        },
      }))
    );
  }, [horasEvento]);

  const addPlato = (plato: PlatoCatalogo) =>
    mutateAdd((it) => {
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
          // F0.2.14: arranca con una porción por invitado, no con 1.
          { plato_id: plato.id, nombre: plato.nombre, precio_unitario: precio("plato", plato.id, Number(plato.precio)), cantidad: Math.max(1, Number(invitados) || 1) },
        ],
      };
    });

  const addPersonal = (p: PersonalCosto) =>
    mutateAdd((it) => {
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
            tarifa_estimada_por_persona: precio("personal", p.id, Number(p.tarifa) || 0),
            cantidad: 1,
            modalidad_cobro: p.modalidad_cobro,
            horas: cobraPorHora(p.modalidad_cobro) ? horasEvento : null,
          },
        ],
      };
    });

  const addTransporte = (t: TransporteTarifa) =>
    mutateAdd((it) => {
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
          { transporte_id: t.id, lugar: t.lugar, tarifa_unitaria: precio("transporte", t.id, Number(t.tarifa)), cantidad: 1 },
        ],
      };
    });

  const addMenaje = (m: MenajeCatalogo) =>
    mutateAdd((it) => {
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
          {
            menaje_id: m.id,
            nombre: m.nombre,
            precio_alquiler: it.menaje_incluido ? 0 : precio("menaje", m.id, Number(m.precio_alquiler)),
            cantidad: cantidadInicialMenaje(m.categoria, Number(watch("numero_invitados"))),
          },
        ],
      };
    });

  const cambiarMenajeIncluido = (incluido: boolean) =>
    mutateAdd((it) =>
      aplicarMenajeIncluido(it, incluido, (id) =>
        precio("menaje", id, Number((menajeCatalogo ?? []).find((x) => x.id === id)?.precio_alquiler ?? 0))
      )
    );

  const updateQty = (tipo: keyof CotizacionItemsState, id: string, qty: number) =>
    mutateAdd((it) => {
      if (qty <= 0) {
        if (tipo === "platos") return { ...it, platos: it.platos.filter((x) => x.plato_id !== id) };
        if (tipo === "personal") return { ...it, personal: it.personal.filter((x) => x.personal_costo_id !== id) };
        if (tipo === "menaje") return { ...it, menaje: (it.menaje ?? []).filter((x) => x.menaje_id !== id) };
        return { ...it, transportes: it.transportes.filter((x) => x.transporte_id !== id) };
      }
      if (tipo === "platos")
        return { ...it, platos: it.platos.map((x) => (x.plato_id === id ? { ...x, cantidad: qty } : x)) };
      if (tipo === "personal")
        return {
          ...it,
          personal: it.personal.map((x) =>
            x.personal_costo_id === id ? { ...x, cantidad: qty } : x
          ),
        };
      if (tipo === "menaje")
        return {
          ...it,
          menaje: (it.menaje ?? []).map((x) =>
            x.menaje_id === id ? { ...x, cantidad: qty } : x
          ),
        };
      return {
        ...it,
        transportes: it.transportes.map((x) =>
          x.transporte_id === id ? { ...x, cantidad: qty } : x
        ),
      };
    });

  const removeItem = (tipo: keyof CotizacionItemsState, id: string) =>
    mutateAdd((it) => {
      if (tipo === "platos") return { ...it, platos: it.platos.filter((x) => x.plato_id !== id) };
      if (tipo === "personal")
        return { ...it, personal: it.personal.filter((x) => x.personal_costo_id !== id) };
      if (tipo === "menaje")
        return { ...it, menaje: (it.menaje ?? []).filter((x) => x.menaje_id !== id) };
      return { ...it, transportes: it.transportes.filter((x) => x.transporte_id !== id) };
    });

  const toggleAsignacion = (costoId: string, persona: PersonalAsignacion) =>
    mutateAdd((it) => ({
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

  const { mutate: crear, isPending } = useMutation({
    mutationFn: async (payload: CotizacionWithVersionsDraft) => {
      const res = await createCotizacionWithVersions(payload);
      const { getCotizacionDetalle } = await import("@/integrations/supabase/apiCotizador");
      const detail = await getCotizacionDetalle(res.id);
      for (let i = 0; i < detail.versiones.length; i++) {
        const personalItems = opciones[i]?.items.personal ?? [];
        const hasAsignados = personalItems.some((p) => (p.asignados?.length ?? 0) > 0);
        if (hasAsignados) {
          await savePersonalAsignaciones(detail.versiones[i].id, personalItems);
        }
      }
      return res;
    },
    onSuccess: (res) => {
      borrarBorrador(usuarioId);
      toast({
        title: "¡Cotización creada exitosamente!",
        description: `"${nombreCotizacion}" se guardó con todas sus opciones.`,
      });
      reset();
      const newKey = crypto.randomUUID();
      setOpciones([
        { key: newKey, nombre_opcion: "Opción A", items: { platos: [], personal: [], transportes: [], menaje: [] } },
      ]);
      setActiveKey(newKey);
      setCurrentStep(1);
      setSelectedCliente(null);
      setSelectedContacto(null);
      setLugares([{ nombre: "", es_seleccionado: true }]);
      nav(`/cotizaciones/${res.id}`);
    },
    onError: (e) => {
      toast({
        title: "Error al crear cotización",
        description: mensajeError(e),
        variant: "destructive",
      });
    },
  });

  const onSubmit = async (v: FormValues) => {
    if (opciones.some((o) => faltaMotivoTransporte(o.items.transportes))) {
      toast({
        title: "Falta el motivo",
        description: "Hay una tarifa de transporte calculada que se cambió sin escribir el motivo (paso Transporte).",
        variant: "destructive",
      });
      return;
    }
    if (!v.nombre_cotizacion.trim()) {
      toast({
        title: "Nombre requerido",
        description: "Ingresa un nombre para la cotización",
        variant: "destructive",
      });
      return;
    }

    if (!v.comercial_encargado.trim()) {
      toast({
        title: "Comercial requerido",
        description: "Ingresa el nombre del comercial encargado",
        variant: "destructive",
      });
      return;
    }

    const invitados = Number(v.numero_invitados);
    if (!Number.isFinite(invitados) || invitados < 1) {
      toast({
        title: "Número de invitados inválido",
        description: "Debe ser al menos 1 invitado.",
        variant: "destructive",
      });
      return;
    }

    const opcionVacia = opciones.find(
      (o) =>
        o.items.platos.length === 0 &&
        o.items.personal.length === 0 &&
        o.items.transportes.length === 0 &&
        (o.items.menaje?.length ?? 0) === 0
    );
    if (opcionVacia) {
      toast({
        title: `${opcionVacia.nombre_opcion} está vacía`,
        description: "Agrega al menos un plato, personal, transporte o menaje antes de guardar.",
        variant: "destructive",
      });
      return;
    }

    // QA2 #27 · cantidades fuera de proporción o fecha pasada: se pregunta antes de guardar.
    const avisos = avisosCotizacion({ items: opciones.map((o) => o.items), invitados, fecha: v.fecha_evento_estimada, hoy: hoyISO() });
    if (avisos.length > 0) {
      const ok = await confirmar({ title: "¿Guardar así?", description: avisos.join(" "), confirmText: "Guardar igual" });
      if (!ok) return;
    }

    const versiones = opciones.map((o, i) => {
      const tot = calcSubtotales(o.items);
      return {
        nombre_opcion: o.nombre_opcion,
        version_index: i + 1,
        total: tot.total,
        total_override: o.total_override ?? null,
        estado: "Pendiente por Aprobación" as const,
        is_definitiva: false,
        items: o.items,
      };
    });

    // Get the selected lugar name for backward compat ubicacion_evento field
    const lugarSeleccionado = lugares.find((l) => l.es_seleccionado);
    const ubicacionEvento = lugarSeleccionado?.nombre?.trim() || null;

    const payload: CotizacionWithVersionsDraft = {
      cotizacion: {
        nombre_cotizacion: v.nombre_cotizacion.trim(),
        cliente_nombre: selectedCliente?.nombre || v.cliente_nombre?.trim() || null,
        cliente_id: selectedCliente?.id || null,
        numero_invitados: Number(v.numero_invitados),
        fecha_evento_estimada: v.fecha_evento_estimada ? fechaLocal(v.fecha_evento_estimada) : null,
        ubicacion_evento: ubicacionEvento,
        comercial_encargado: v.comercial_encargado.trim(),
        total_cotizado: versiones[0]?.total ?? 0,
        estado: "Pendiente por Aprobación",
        contacto_telefono: selectedCliente?.tipo === 'empresa'
          ? selectedContacto?.telefono || selectedCliente?.telefono || v.contacto_telefono?.trim() || null
          : selectedCliente?.telefono || v.contacto_telefono?.trim() || null,
        contacto_correo: selectedCliente?.tipo === 'empresa'
          ? selectedContacto?.correo || selectedCliente?.correo || v.contacto_correo?.trim() || null
          : selectedCliente?.correo || v.contacto_correo?.trim() || null,
        contacto_id: selectedContacto?.id || null,
        tipo_evento: tipoEvento || null,
        alcance,
        lugar_pagado_por_cliente: lugarPagado,
        empresa_emisora_id: emisoraSugerida || null,
        modo_iva: modoIva || modoIvaCliente,
        hora_inicio: v.hora_inicio || null,
        hora_fin: v.hora_fin || null,
        hora_montaje_inicio: v.hora_montaje_inicio || null,
        hora_montaje_fin: v.hora_montaje_fin || null,
      },
      versiones,
      lugares: lugares.filter((l) => l.nombre.trim()),
    };
    crear(payload);
  };

  // Totales de la pestaña activa para el Resumen
  const subt = calcSubtotales(current.items);

  // Extraído del watch para que el dep array del useMemo sea estático.
  const comercialEncargado = watch("comercial_encargado");

  // Stepper steps definition
  const steps = useMemo(
    () => [
      {
        index: 1,
        label: "Información del Evento",
        icon: ClipboardList,
        isComplete: !!nombreCotizacion?.trim() && !!comercialEncargado?.trim(),
        isSkippable: false,
      },
      {
        index: 2,
        label: "Menú y Platos",
        icon: Utensils,
        isComplete: current.items.platos.length > 0,
        isSkippable: true,
        itemCount: current.items.platos.length,
      },
      {
        index: 3,
        label: "Personal",
        icon: Users,
        isComplete: current.items.personal.length > 0,
        isSkippable: true,
        itemCount: current.items.personal.length,
      },
      {
        index: 4,
        label: "Menaje",
        icon: Package,
        isComplete: (current.items.menaje ?? []).length > 0,
        isSkippable: true,
        itemCount: (current.items.menaje ?? []).length,
      },
      {
        index: 5,
        label: "Transporte",
        icon: Truck,
        isComplete: current.items.transportes.length > 0,
        isSkippable: true,
        itemCount: current.items.transportes.length,
      },
      {
        index: 6,
        label: "Resumen",
        icon: CheckCircle2,
        isComplete: false,
        isSkippable: false,
      },
    ],
    [nombreCotizacion, comercialEncargado, current.items]
  );

  // F1.1.7 · margen estimado de alimentos
  const { data: costoPorPlato } = useQuery({ queryKey: ["costos-porcion"], queryFn: getCostosPorPorcion });
  const metaAlimentos = useParametro("margen_alimentos_pct", 43);
  const ivaPctParam = useParametro("iva_pct", 19);
  const margen = useMemo(
    () => margenAlimentos(current.items.platos, costoPorPlato ?? new Map(), Number(metaAlimentos)),
    [current.items.platos, costoPorPlato, metaAlimentos]
  );

  // F1.1.5 · lista de precios del cliente: se aplica al añadir ítems
  const { data: listaCliente } = useQuery({
    queryKey: ["lista-cliente", selectedCliente?.id],
    queryFn: () => getListaDeCliente(selectedCliente!.id),
    enabled: !!selectedCliente?.id,
  });
  const precio = (tipo: ItemTipo, id: string, base: number) => precioConLista(listaCliente, tipo, id, base);

  // F1.1.1 / F1.1.2 · tipo, alcance, lugar pagado y empresa que factura
  const [tipoEvento, setTipoEvento] = useState<string>("");
  const [alcance, setAlcance] = useState<Alcance>("completo");
  // La empresa que factura la define Finanzas en el evento; aquí solo se sugiere: Selecta, también a persona natural (recorrido #25, supuesto aprobado por JP).
  const modoIvaCliente = ((selectedCliente as { modo_iva?: ModoIva } | null)?.modo_iva ?? "sumado_indicado") as ModoIva;
  const { data: emisoras = [] } = useQuery({ queryKey: ["cartera-emisoras"], queryFn: listEmpresasEmisoras });
  const emisoraSugerida =
    selectedCliente ? emisoras.find((e) => e.nombre === "Selecta")?.id ?? "" : "";
  // El alcance decide qué pasos aplican.
  const pasosOmitidos: number[] =
    alcance === "solo_alimentos" ? [3, 4, 5] : alcance === "alimentos_personal" ? [4, 5] : [];

  // Vista previa: la propuesta como la verá el cliente, con el borrador en memoria (no guarda nada).
  const [previaAbierta, setPreviaAbierta] = useState(false);
  const categoriasPlato = useMemo(
    () => Object.fromEntries((platos ?? []).map((p) => [p.id, p.categoria])),
    [platos]
  );
  const datosPrevia = previaAbierta
    ? propuestaDesdeBorrador({
        nombre: valoresForm.nombre_cotizacion ?? "",
        clienteNombre: selectedCliente?.nombre || valoresForm.cliente_nombre,
        lugarPagado,
        invitados: Number(valoresForm.numero_invitados) || 0,
        fechaEvento: valoresForm.fecha_evento_estimada,
        horaInicio: valoresForm.hora_inicio,
        horaFin: valoresForm.hora_fin,
        horaMontajeInicio: valoresForm.hora_montaje_inicio,
        horaMontajeFin: valoresForm.hora_montaje_fin,
        comercial: valoresForm.comercial_encargado,
        tipoEvento,
        modoIva: modoIva || modoIvaCliente,
        creadaEn: new Date().toISOString(),
        lugares,
        ubicacion: valoresForm.ubicacion_evento,
        opciones: opciones.map((o) => ({ id: o.key, nombre_opcion: o.nombre_opcion, items: o.items, total_override: o.total_override })),
        categoriasPlato,
      })
    : null;

  // F0.7.16 · validación del paso 1
  const [erroresPaso1, setErroresPaso1] = useState<Record<string, string>>({});
  const validarPaso1 = () => {
    const e: Record<string, string> = {};
    if (!watch("nombre_cotizacion")?.trim()) e.nombre = "Escribe un nombre para la cotización.";
    const inv = Number(watch("numero_invitados"));
    if (!Number.isFinite(inv) || inv < 1) e.invitados = "Debe haber al menos 1 invitado.";
    if (!watch("comercial_encargado")?.trim()) e.comercial = "Indica quién es el comercial encargado.";
    // Recorrido #10 · del horario salen los turnos del personal, las horas cobradas y la logística.
    if (!watch("hora_inicio") || !watch("hora_fin")) e.horario = "Indica a qué hora empieza y termina el evento: de ahí salen los turnos, las horas del personal y la logística.";
    return e;
  };
  const limpiarError = (k: string) =>
    setErroresPaso1((prev) => {
      if (!prev[k]) return prev;
      const { [k]: _fuera, ...resto } = prev;
      return resto;
    });

  // Navigation — scroll to top on every step change
  // F0.7.12 · quien hace scroll es <main> (AppLayout), no la ventana.
  const scrollToTop = () =>
    (document.querySelector("main") ?? window).scrollTo({ top: 0, behavior: "smooth" });

  const goNext = () => {
    if (currentStep === 1) {
      // F0.7.16 · el error se ve junto al campo, no en un aviso que se va
      const e = validarPaso1();
      setErroresPaso1(e);
      if (Object.keys(e).length > 0) {
        const primero = document.getElementById(`campo-${Object.keys(e)[0]}`);
        primero?.focus();
        return;
      }
    }
    setCurrentStep((s) => {
      let n = Math.min(s + 1, 6);
      while (pasosOmitidos.includes(n) && n < 6) n++;
      return n;
    });
    scrollToTop();
  };
  const goPrev = () => {
    setCurrentStep((s) => {
      let n = Math.max(s - 1, 1);
      while (pasosOmitidos.includes(n) && n > 1) n--;
      return n;
    });
    scrollToTop();
  };
  const goToStep = (step: number) => {
    setCurrentStep(step);
    scrollToTop();
  };

  // Option tabs renderer (reusable across steps 2-5)
  const renderOptionTabs = () => (
    <div className="mb-6">
      <Tabs value={activeKey} onValueChange={(v) => setActiveKey(v)} className="w-full">
        <div className="flex items-center justify-between">
          <TabsList className="flex-1 mr-4">
            {opciones.map((o) => (
              <TabsTrigger
                key={o.key}
                value={o.key}
                className="flex-1 font-medium"
              >
                <div className="flex items-center space-x-2">
                  <div
                    className={`w-1.5 h-1.5 rounded-full ${
                      o.key === activeKey ? "bg-primary" : "bg-muted-foreground/50"
                    }`}
                  />
                  <span className="truncate">{o.nombre_opcion}</span>
                </div>
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="flex items-center space-x-2">
            <Button variant="outline" size="sm" onClick={addOpcion}>
              <Plus className="h-4 w-4 mr-1" strokeWidth={1.75} />
              <span className="hidden sm:inline">Agregar</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => duplicateOpcion(activeKey)}>
              <Copy className="h-4 w-4 mr-1" strokeWidth={1.75} />
              <span className="hidden sm:inline">Duplicar</span>
            </Button>
          </div>
        </div>
      </Tabs>

      {/* Option header with name editing and delete */}
      <div className="flex items-center justify-between mt-4 p-4 bg-muted/40 rounded-md border border-border">
        <div className="flex items-center space-x-3">
          {editingOption === current.key ? (
            <div className="flex items-center space-x-2">
              <Input
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                className="max-w-xs h-10 font-serif"
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveOptionName();
                  if (e.key === "Escape") cancelEditingOption();
                }}
                autoFocus
              />
              <Button aria-label="Confirmar" variant="ghost" size="sm" onClick={saveOptionName} className="text-primary">
                <Check className="h-4 w-4" />
              </Button>
              <Button aria-label="Quitar" variant="ghost" size="sm" onClick={cancelEditingOption} className="text-muted-foreground hover:text-destructive">
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <>
              <h3 className="font-serif text-lg text-foreground">{current.nombre_opcion}</h3>
              <Button aria-label="Editar"
                variant="ghost"
                size="sm"
                onClick={() => startEditingOption(current.key, current.nombre_opcion)}
                className="text-muted-foreground hover:text-primary"
              >
                <Edit3 className="h-4 w-4" strokeWidth={1.75} />
              </Button>
            </>
          )}
        </div>

        <div className="flex items-center space-x-3">
          <div className="hidden md:flex items-center space-x-2 text-sm">
            <Badge variant="outline" className="bg-card font-normal tabular-nums">
              <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
              {current.items.platos.length} platos
            </Badge>
            <Badge variant="outline" className="bg-card font-normal tabular-nums">
              <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
              {current.items.personal.length} personal
            </Badge>
            <Badge variant="outline" className="bg-card font-normal tabular-nums">
              <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
              {current.items.transportes.length} transportes
            </Badge>
            <Badge variant="outline" className="bg-card font-normal tabular-nums">
              <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
              {(current.items.menaje ?? []).length} menaje
            </Badge>
          </div>

          {opciones.length > 1 && (
            <Button aria-label="Eliminar"
              variant="ghost"
              size="sm"
              onClick={() => removeOpcion(current.key)}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="pb-28 space-y-6">
      {borradorPendiente && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <span className="flex-1">
            Tienes una cotización sin guardar
            {borradorPendiente.valores?.nombre_cotizacion ? ` ("${borradorPendiente.valores.nombre_cotizacion}")` : ""} de{" "}
            {new Date(borradorPendiente.ts).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}
          </span>
          <Button size="sm" onClick={recuperarBorrador}>
            Recuperar
          </Button>
          <Button size="sm" variant="outline" onClick={descartarBorrador}>
            Descartar
          </Button>
        </div>
      )}
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="kicker text-muted-foreground">Cotizador</span>
          <h1 className="font-serif text-3xl font-semibold text-foreground mt-1">Nueva cotización</h1>
          <p className="text-muted-foreground mt-1 text-sm">Construye el presupuesto paso a paso</p>
        </div>
        <BotonVistaPrevia onClick={() => setPreviaAbierta(true)} />
      </div>

      {/* Stepper */}
      <CotizadorStepper steps={steps} currentStep={currentStep} onStepClick={goToStep} />

      <div className="mt-8">
        {/* ─── Step 1: Información del Evento ─── */}
        {currentStep === 1 && (
          <Card>
            <CardHeader>
              <CardTitle className="font-serif text-lg text-foreground">
                Información del evento
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 sm:p-8 space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">
                    Nombre de la Cotización *
                  </label>
                  <Input
                    id="campo-nombre"
                    aria-invalid={!!erroresPaso1.nombre}
                    aria-describedby={erroresPaso1.nombre ? "error-nombre" : undefined}
                    placeholder={`Ej: Boda María & Juan - ${MES_EJEMPLO}`}
                    aria-label="Nombre de la cotización"
                    {...register("nombre_cotizacion", { onChange: () => limpiarError("nombre") })}
                    className="h-12"
                  />
                  <ErrorCampo id="error-nombre" mensaje={erroresPaso1.nombre} />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span>Cliente</span>
                  </label>
                  <ClienteSelector
                    value={selectedCliente?.id ?? null}
                    selectedCliente={selectedCliente}
                    onChange={(clienteId, cliente) => {
                      setSelectedCliente(cliente);
                      setSelectedContacto(null);
                      if (cliente) {
                        register("cliente_nombre").onChange({ target: { value: cliente.nombre, name: "cliente_nombre" } });
                      }
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span>Número de Invitados</span>
                  </label>
                  <Input
                    id="campo-invitados"
                    aria-label="Número de invitados"
                    aria-invalid={!!erroresPaso1.invitados}
                    aria-describedby={erroresPaso1.invitados ? "error-invitados" : undefined}
                    type="number"
                    min={1}
                    placeholder="50"
                    {...register("numero_invitados", { valueAsNumber: true, onChange: () => limpiarError("invitados") })}
                    className="h-12"
                  />
                  <ErrorCampo id="error-invitados" mensaje={erroresPaso1.invitados} />
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <span>Fecha Estimada del Evento</span>
                  </label>
                  <CampoFecha
                    value={watch("fecha_evento_estimada")}
                    onChange={(v) => setValue("fecha_evento_estimada", v, { shouldDirty: true })}
                    aria-label="Fecha estimada del evento"
                    className="h-12"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground">
                    Comercial Encargado *
                  </label>
                  {/* Recorrido #5 · se elige de los comerciales registrados (lo exige la aprobación); viene puesto quien cotiza */}
                  {(comerciales ?? []).length > 0 ? (
                    <Select
                      value={comercialEncargado || undefined}
                      onValueChange={(v) => {
                        setValue("comercial_encargado", v, { shouldDirty: true });
                        limpiarError("comercial");
                      }}
                    >
                      <SelectTrigger
                        id="campo-comercial"
                        className="h-12"
                        aria-invalid={!!erroresPaso1.comercial}
                        aria-describedby={erroresPaso1.comercial ? "error-comercial" : undefined}
                      >
                        <SelectValue placeholder="Elige el comercial responsable" />
                      </SelectTrigger>
                      <SelectContent>
                        {comercialEncargado && !(comerciales ?? []).some((c) => c.nombre === comercialEncargado) && (
                          <SelectItem value={comercialEncargado}>{comercialEncargado} (sin usuario)</SelectItem>
                        )}
                        {(comerciales ?? []).map((c) => (
                          <SelectItem key={c.user_id} value={c.nombre}>{c.nombre}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="campo-comercial"
                      aria-invalid={!!erroresPaso1.comercial}
                      aria-describedby={erroresPaso1.comercial ? "error-comercial" : undefined}
                      placeholder="Nombre del comercial responsable"
                      {...register("comercial_encargado", { onChange: () => limpiarError("comercial") })}
                      className="h-12"
                    />
                  )}
                  <ErrorCampo id="error-comercial" mensaje={erroresPaso1.comercial} />
                </div>
              </div>

              {/* F1.1.1 · qué incluye el evento (quién factura lo define Finanzas en el evento) */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="campo-tipo-evento" className="text-sm font-medium text-foreground">Tipo de evento</label>
                  <Select value={tipoEvento} onValueChange={setTipoEvento}>
                    <SelectTrigger id="campo-tipo-evento" className="h-12"><SelectValue placeholder="Elegir" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="boda">Boda</SelectItem>
                      <SelectItem value="corporativo">Corporativo</SelectItem>
                      <SelectItem value="social">Social (cumpleaños, grado, aniversario)</SelectItem>
                      <SelectItem value="coctel">Cóctel</SelectItem>
                      <SelectItem value="togo">Selecta To Go (pedido para llevar)</SelectItem>
                      <SelectItem value="otro">Otro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="campo-alcance" className="text-sm font-medium text-foreground">Qué incluye</label>
                  <Select value={alcance} onValueChange={(v) => setAlcance(v as Alcance)}>
                    <SelectTrigger id="campo-alcance" className="h-12"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="solo_alimentos">Solo alimentos</SelectItem>
                      <SelectItem value="alimentos_personal">Alimentos y personal</SelectItem>
                      <SelectItem value="completo">Completo (con transporte y menaje)</SelectItem>
                      <SelectItem value="con_lugar">Completo con lugar</SelectItem>
                    </SelectContent>
                  </Select>
                  {pasosOmitidos.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Se omiten los pasos de {alcance === "solo_alimentos" ? "personal, transporte y menaje" : "transporte y menaje"}.
                    </p>
                  )}
                </div>
              </div>
              <div className="max-w-md space-y-2">
                <label htmlFor="campo-iva" className="text-sm font-medium text-foreground">IVA en la propuesta</label>
                <Select value={modoIva || modoIvaCliente} onValueChange={(v) => setModoIva(v as ModoIva)}>
                  <SelectTrigger id="campo-iva" className="h-12"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(MODO_IVA_LABEL) as ModoIva[]).map((m) => (
                      <SelectItem key={m} value={m}>{MODO_IVA_LABEL[m]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {listaCliente && listaVigente(listaCliente.lista) && (
                <p role="status" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-foreground">
                  Este cliente cotiza con la lista <strong>{listaCliente.lista.nombre}</strong> (−{listaCliente.lista.pct_descuento}%): los precios se aplican al añadir cada ítem.
                </p>
              )}
              {alcance !== "con_lugar" && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" className="h-4 w-4" checked={lugarPagado} onChange={(e) => setLugarPagado(e.target.checked)} />
                  El cliente paga el lugar directamente (no se cobra en la cotización)
                </label>
              )}

              {/* Ubicaciones */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">
                  Ubicaciones del evento
                </label>
                <LugaresSelector
                  lugares={lugares}
                  onChange={setLugares}
                />
              </div>

              {selectedCliente && (
                <Card className="bg-muted/40 border-border">
                  <CardContent className="p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <Badge variant="outline" className="font-normal">
                        {selectedCliente.tipo === 'empresa' ? 'Empresa' : 'Persona natural'}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                      <div>
                        <span className="kicker text-muted-foreground">Nombre</span>
                        <p className="font-medium text-foreground">{selectedCliente.nombre}</p>
                      </div>
                      {selectedCliente.tipo === 'persona_natural' && selectedCliente.cedula && (
                        <div>
                          <span className="kicker text-muted-foreground">Cédula</span>
                          <p className="font-medium text-foreground">{selectedCliente.cedula}</p>
                        </div>
                      )}
                      {selectedCliente.tipo === 'empresa' && selectedCliente.nit && (
                        <div>
                          <span className="kicker text-muted-foreground">NIT</span>
                          <p className="font-medium text-foreground">{selectedCliente.nit}</p>
                        </div>
                      )}
                      {selectedCliente.telefono && (
                        <div>
                          <span className="kicker text-muted-foreground">Teléfono</span>
                          <p className="font-medium text-foreground">{selectedCliente.telefono}</p>
                        </div>
                      )}
                      {selectedCliente.correo && (
                        <div>
                          <span className="kicker text-muted-foreground">Correo</span>
                          <p className="font-medium text-foreground">{selectedCliente.correo}</p>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Contacto selector for empresa clients */}
              {selectedCliente?.tipo === 'empresa' && (
                <ContactoSelector
                  clienteId={selectedCliente.id}
                  value={selectedContacto?.id ?? null}
                  onChange={(contactoId, contacto) => setSelectedContacto(contacto)}
                />
              )}

              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <span>Horario del evento *</span>
                </label>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Hora inicio</label>
                    <Input id="campo-horario" aria-label="Hora de inicio del evento" type="time" aria-invalid={!!erroresPaso1.horario && !horaInicio} {...register("hora_inicio", { onChange: () => limpiarError("horario") })} className="h-12" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Hora fin</label>
                    <Input aria-label="Hora de fin del evento" type="time" aria-invalid={!!erroresPaso1.horario && !horaFin} {...register("hora_fin", { onChange: () => limpiarError("horario") })} className="h-12" />
                  </div>
                </div>
                <ErrorCampo id="error-horario" mensaje={erroresPaso1.horario} />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground flex items-center space-x-2">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <span>Horario de montaje</span>
                </label>
                <p className="text-xs text-muted-foreground">Si no lo sabes aún, la entrega del menaje se planea unas horas antes del inicio. Llénalo apenas lo confirmes: de aquí sale la hora de llegada del camión y del montaje.</p>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Hora inicio montaje</label>
                    <Input aria-label="Hora de inicio del montaje" type="time" {...register("hora_montaje_inicio")} className="h-12" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Hora fin montaje</label>
                    <Input aria-label="Hora de fin del montaje" type="time" {...register("hora_montaje_fin")} className="h-12" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ─── Step 2: Menú y Platos ─── */}
        {currentStep === 2 && (
          <div>
            {renderOptionTabs()}
            <PlatosSelector
              data={platos ?? []}
              onAdd={addPlato}
              itemsSeleccionados={current.items.platos.map((p) => ({
                plato_id: p.plato_id,
                cantidad: p.cantidad,
              }))}
              onQtyChange={(id, qty) => updateQty("platos", id, qty)}
            />
          </div>
        )}

        {/* ─── Step 3: Personal de Servicio ─── */}
        {currentStep === 3 && (
          <div>
            {renderOptionTabs()}
            <PersonalSelector
              data={personalCostos ?? []}
              onAdd={addPersonal}
              itemsSeleccionados={current.items.personal.map((p) => ({
                personal_costo_id: p.personal_costo_id,
                cantidad: p.cantidad,
                asignados: p.asignados,
                horas: p.horas,
                recargo: p.recargo,
                recargo_detalle: p.recargo_detalle,
              }))}
              onQtyChange={(id, qty) => updateQty("personal", id, qty)}
              horasEvento={horasEvento}
              onHorasChange={updateHorasPersonal}
              invitados={invitados}
              menu={menuPersonal}
              onToggleAsignacion={toggleAsignacion}
            />
          </div>
        )}

        {/* ─── Step 4: Menaje ─── */}
        {currentStep === 4 && (
          <div>
            {renderOptionTabs()}
            <MenajeIncluidoSwitch incluido={current.items.menaje_incluido === true} onChange={cambiarMenajeIncluido} />
            <MenajeSelector
              data={menajeCatalogo ?? []}
              onAdd={addMenaje}
              itemsSeleccionados={(current.items.menaje ?? []).map((m) => ({
                menaje_id: m.menaje_id,
                cantidad: m.cantidad,
              }))}
              onQtyChange={(id, qty) => updateQty("menaje", id, qty)}
              fechaEvento={watch("fecha_evento_estimada") || null}
            />
          </div>
        )}

        {/* ─── Step 5: Transporte (después del menaje: el camión depende de lo que se lleva, recorrido #12) ─── */}
        {currentStep === 5 && (
          <div>
            {renderOptionTabs()}
            <TransporteCalculado
              entradas={entradasTransporte}
              items={current.items.transportes}
              onCambiar={(fn) => mutateAdd((it) => ({ ...it, transportes: fn(it.transportes) }))}
              respaldo={
                <TransporteSelector
                  data={transportes ?? []}
                  onAdd={addTransporte}
                  itemsSeleccionados={current.items.transportes.map((t) => ({
                    transporte_id: t.transporte_id,
                    cantidad: t.cantidad,
                  }))}
                  onQtyChange={(id, qty) => updateQty("transportes", id, qty)}
                />
              }
            />
          </div>
        )}

        {/* ─── Step 6: Resumen y Guardado ─── */}
        {currentStep === 6 && (
          <div className="space-y-6">
            {/* F1.1.7 · margen estimado de alimentos contra la meta */}
            {margen.margenPct !== null && (
              <div
                role="status"
                className={cn(
                  "rounded-md border px-4 py-3 text-sm",
                  margen.bajoMeta ? "border-warning/40 bg-warning/10" : "border-border bg-muted/30"
                )}
              >
                <span className="font-medium">
                  Margen estimado de alimentos ({current.nombre_opcion}): {Math.round(margen.margenPct)}%
                </span>{" "}
                <span className="text-muted-foreground">· meta {metaAlimentos}%</span>
                {margen.bajoMeta && (
                  <p className="mt-1 text-foreground/85">
                    Queda por debajo de la meta. Revisa precios o pide aprobación con el motivo.
                  </p>
                )}
                {margen.platosSinCosto > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    {margen.platosSinCosto} {margen.platosSinCosto === 1 ? "plato no tiene" : "platos no tienen"} costo de
                    receta: el margen real será menor.
                  </p>
                )}
              </div>
            )}
            {/* Comparison table when multiple options */}
            {opciones.length >= 2 && (
              <Card>
                <CardHeader>
                  <CardTitle className="font-serif text-lg text-foreground">
                    Comparación de opciones
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          <th className="text-left p-4 kicker text-muted-foreground">Categoría</th>
                          {opciones.map((o) => (
                            <th key={o.key} className="text-right p-4 font-semibold text-foreground">
                              {o.nombre_opcion}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          { label: "Platos y menú", key: "platos" as const },
                          { label: "Personal", key: "personal" as const },
                          { label: "Transporte", key: "transportes" as const },
                          { label: "Menaje", key: "menaje" as const },
                          { label: "Lugar", key: "lugar" as const },
                        ].map((cat) => (
                          <tr key={cat.key} className="border-b border-border/60">
                            <td className="p-4 text-muted-foreground">{cat.label}</td>
                            {opciones.map((o) => {
                              const sub = calcSubtotales(o.items);
                              return (
                                <td key={o.key} className="p-4 text-right font-medium text-foreground tabular-nums">
                                  ${sub[cat.key].toLocaleString("es-CO")}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                        <tr className="bg-primary/5 font-semibold">
                          <td className="p-4 kicker text-primary">Total</td>
                          {opciones.map((o) => {
                            const sub = calcSubtotales(o.items);
                            return (
                              <td key={o.key} className="p-4 text-right text-primary tabular-nums">
                                ${sub.total.toLocaleString("es-CO")}
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}

            {renderOptionTabs()}
            <TercerosEditor
              terceros={current.items.terceros ?? []}
              onChange={(terceros) => mutateAdd((it) => ({ ...it, terceros }))}
            />
            <AvisoTransporteDesactualizado entradas={entradasTransporte} items={current.items.transportes} onIr={() => setCurrentStep(5)} />
            <ResumenCotizacion
              invitados={invitados}
              items={conRecargo(current.items)}
              total={subt.total}
              subtotales={{
                platos: subt.platos,
                personal: subt.personal,
                transportes: subt.transportes,
                menaje: subt.menaje,
              }}
              lugarCosto={lugarCosto}
              onQtyChange={(tipo, id, qty) => updateQty(tipo, id, qty)}
              onRemove={(tipo, id) => removeItem(tipo, id)}
              totalOverride={current.total_override ?? null}
              modoIva={modoIva || modoIvaCliente}
              ivaPct={Number(ivaPctParam)}
              onTotalOverrideChange={
                isAdmin ? (value) => setOptionTotalOverride(current.key, value) : undefined
              }
              onGuardar={handleSubmit(onSubmit)}
              guardando={isPending}
              fullWidth
            />
          </div>
        )}

      </div>

      {/* ─── Floating bottom bar with navigation + summary ─── */}
      {currentStep < 6 && (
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
                {current.items.platos.length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap tabular-nums">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {current.items.platos.length} platos
                  </Badge>
                )}
                {current.items.personal.length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap tabular-nums">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {current.items.personal.length} personal
                  </Badge>
                )}
                {current.items.transportes.length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap tabular-nums">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {current.items.transportes.length} transportes
                  </Badge>
                )}
                {(current.items.menaje ?? []).length > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap tabular-nums">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    {(current.items.menaje ?? []).length} menaje
                  </Badge>
                )}
                {lugarCosto > 0 && (
                  <Badge variant="outline" className="text-xs font-normal whitespace-nowrap tabular-nums">
                    <div className="w-1 h-1 bg-muted-foreground rounded-full mr-1.5" />
                    Lugar ${lugarCosto.toLocaleString("es-CO")}
                  </Badge>
                )}
              </div>
              <span className="text-lg font-semibold text-primary tabular-nums whitespace-nowrap">
                $ {subt.total.toLocaleString("es-CO")}
              </span>
            </div>

            {/* Right: Skip + Next buttons */}
            <div className="flex items-center gap-2">
              {[2, 3, 4, 5].includes(currentStep) && (
                <Button
                  variant="ghost"
                  onClick={goNext}
                  size="sm"
                  className="h-9 text-muted-foreground hover:text-foreground hidden sm:flex"
                >
                  Saltar
                </Button>
              )}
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
        condicionesDe={{
          clienteId: selectedCliente?.id ?? null,
          emisoraId: emisoraSugerida || null,
          modoIva: modoIva || modoIvaCliente,
        }}
        indiceInicial={Math.max(0, opciones.findIndex((o) => o.key === activeKey))}
      />
    </div>
  );
}
