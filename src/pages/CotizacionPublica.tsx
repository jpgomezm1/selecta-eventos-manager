import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCotizacionByShareToken,
  listarPedidosPublicos,
  PropuestaVencida,
} from "@/integrations/supabase/apiShare";
import { enlaceContacto } from "@/lib/contactoSelecta";
import { clavePedido, pedidosPorItem, admitePedidos } from "@/lib/pedidosCliente";
import type { Plantilla } from "@/lib/propuestaPlantillas";
import type { ItemPropuesta } from "@/lib/propuestaSecciones";
import { datosPropuesta } from "@/lib/vistaPreviaPropuesta";
import { BarraConversar, PiePropuesta } from "@/components/Propuesta/compartido";
import { PedirCambioDialog, type ObjetivoPedido } from "@/components/Propuesta/PedirCambioDialog";
import { PlantillaBoda } from "@/components/Propuesta/PlantillaBoda";
import { PlantillaCorporativo } from "@/components/Propuesta/PlantillaCorporativo";
import { PlantillaSocial } from "@/components/Propuesta/PlantillaSocial";
import { PlantillaCoctel } from "@/components/Propuesta/PlantillaCoctel";
import { PlantillaToGo } from "@/components/Propuesta/PlantillaToGo";
import { FUENTES, LOGO_URL, useFuentesPropuesta, type VistaPropuesta } from "@/components/Propuesta/tipos";

const PLANTILLA_COMPONENTE: Record<Plantilla, (p: { vista: VistaPropuesta }) => JSX.Element> = {
  boda: PlantillaBoda,
  corporativo: PlantillaCorporativo,
  social: PlantillaSocial,
  coctel: PlantillaCoctel,
  togo: PlantillaToGo,
};

export default function CotizacionPublica() {
  const { token } = useParams<{ token: string }>();
  const [searchParams] = useSearchParams();
  const versionFilter = searchParams.get("v");
  // ?plantilla=coctel permite al comercial previsualizar otra plantilla sin guardarla.
  const plantillaUrl = searchParams.get("plantilla");
  const qc = useQueryClient();
  useFuentesPropuesta();

  const [indice, setIndice] = useState(0);
  const [transicion, setTransicion] = useState(false);
  const [barraVisible, setBarraVisible] = useState(false);
  const [objetivo, setObjetivo] = useState<ObjetivoPedido | null>(null);
  const portadaRef = useRef<HTMLElement>(null);
  const totalRef = useRef<HTMLElement>(null);
  const pieRef = useRef<HTMLElement>(null);

  // Los errores se resuelven aquí (no en el aviso global de "No se pudieron cargar
  // los datos", que es para la app interna): el cliente ve "vencida" o "no disponible".
  const { data: carga, isLoading } = useQuery({
    queryKey: ["propuesta-publica", token],
    queryFn: async () => {
      try {
        return { propuesta: await getCotizacionByShareToken(token!), vencida: false };
      } catch (e) {
        return { propuesta: null, vencida: e instanceof PropuestaVencida };
      }
    },
    enabled: !!token,
    refetchOnWindowFocus: false,
  });
  const data = carga?.propuesta ?? null;
  const vencida = carga?.vencida ?? false;

  const { data: pedidos = [] } = useQuery({
    queryKey: ["pedidos-publicos", token],
    // Si falla (p. ej. la migración aún no está aplicada) la propuesta sigue sin pedidos.
    queryFn: () => listarPedidosPublicos(token!).catch(() => []),
    enabled: !!token && !!data,
  });

  const versiones = useMemo(() => {
    if (!data) return [];
    if (!versionFilter) return data.versiones;
    const filtradas = data.versiones.filter((v) => v.id === versionFilter);
    return filtradas.length > 0 ? filtradas : data.versiones;
  }, [data, versionFilter]);

  const cambiarOpcion = useCallback(
    (idx: number) => {
      if (idx === indice) return;
      setTransicion(true);
      setTimeout(() => {
        setIndice(idx);
        setTransicion(false);
      }, 180);
    },
    [indice]
  );

  // La barra de "Conversar" aparece entre la portada y el total (y se esconde en el pie).
  useEffect(() => {
    const portada = portadaRef.current;
    const total = totalRef.current;
    const pie = pieRef.current;
    if (!portada || !total) return;
    let enPortada = true;
    let enTotal = false;
    let enPie = false;
    const actualizar = () => setBarraVisible(!enPortada && !enTotal && !enPie);
    const o1 = new IntersectionObserver(([e]) => { enPortada = e.isIntersecting; actualizar(); }, { threshold: 0 });
    const o2 = new IntersectionObserver(([e]) => { enTotal = e.isIntersecting; actualizar(); }, { threshold: 0.3 });
    const o3 = new IntersectionObserver(([e]) => { enPie = e.isIntersecting; actualizar(); }, { threshold: 0 });
    o1.observe(portada);
    o2.observe(total);
    if (pie) o3.observe(pie);
    return () => { o1.disconnect(); o2.disconnect(); o3.disconnect(); };
  }, [data, plantillaUrl]);

  const porItem = useMemo(() => pedidosPorItem(pedidos), [pedidos]);

  /* ─── Cargando ─── */
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <div className="flex flex-col items-center gap-5">
          <img src={LOGO_URL} alt="Selecta" className="h-14 opacity-40" />
          <div className="h-6 w-6 animate-pulse rounded-full bg-primary/20" />
          <p className="kicker">Cargando propuesta</p>
        </div>
      </div>
    );
  }

  /* ─── No existe o venció ─── */
  if (!data || !token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-paper">
        <div className="flex max-w-sm flex-col items-center gap-6 px-6 text-center">
          <img src={LOGO_URL} alt="Selecta" className="h-14 opacity-40" />
          <div className="space-y-2">
            <h2 className="font-serif text-2xl text-foreground">{vencida ? "Propuesta vencida" : "Enlace no disponible"}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {vencida
                ? "Esta propuesta ya no está vigente: los precios pueden haber cambiado. Escríbenos y te enviamos una actualizada."
                : "Este enlace fue desactivado o no existe. Contacta a quien te lo envió para obtener uno nuevo."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  /* ─── Datos ─── */
  const { cotizacion } = data;
  const datos = datosPropuesta(data, { versiones, indice, plantillaForzada: plantillaUrl });
  const { plantilla, actual } = datos;

  const vista: VistaPropuesta = {
    ...datos,
    token,
    cotizacion,
    versiones,
    indiceActual: indice,
    cambiarOpcion,
    transicion,
    contacto: enlaceContacto(
      `Hola, me interesa la propuesta "${cotizacion.nombre_cotizacion}". Me gustaría conversar sobre los detalles.`
    ),
    pedidos,
    pedidosDe: (item: ItemPropuesta) => porItem.get(clavePedido(actual?.id ?? null, item.tipo, item.ref, item.nombre)) ?? [],
    pedirCambio: (item) => {
      if (item && !admitePedidos(item.tipo)) return;
      setObjetivo({ item, versionId: actual?.id ?? null, nombreOpcion: versiones.length > 1 ? actual?.nombre_opcion ?? null : null });
    },
    refs: { portada: portadaRef, total: totalRef, pie: pieRef },
  };

  const Componente = PLANTILLA_COMPONENTE[plantilla];
  const oscuro = plantilla === "coctel";

  return (
    <div data-plantilla={plantilla} className={oscuro ? "bg-sidebar" : "bg-paper"}>
      <Componente vista={vista} />
      <PiePropuesta vista={vista} tono={oscuro ? "oscuro" : "claro"} fuenteTitulo={FUENTES[plantilla].titulo} />
      <BarraConversar vista={vista} visible={barraVisible} tono={oscuro ? "oscuro" : "claro"} />
      <PedirCambioDialog
        token={token}
        objetivo={objetivo}
        onClose={() => setObjetivo(null)}
        onEnviado={() => qc.invalidateQueries({ queryKey: ["pedidos-publicos", token] })}
      />
    </div>
  );
}
