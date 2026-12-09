import { ConteoBodegaPanel } from "./ConteoBodegaPanel";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, FileDown, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  emitirRemision,
  remisionDeSolicitud,
  subirFotoRemision,
  urlFotoRemision,
  type ItemAlistamiento,
  type SolicitudBodega,
} from "@/integrations/supabase/apiBodega";
import { validarDespacho } from "@/integrations/supabase/apiMenaje";
import { confirmar } from "@/lib/confirmar";
import { mensajeError } from "@/lib/errores";
import { formatFecha, formatNumero, hoyISO } from "@/lib/formato";
import { generarRemisionPDF } from "@/lib/remision-pdf";

/**
 * Remisión de salida (F1.3.6): con la solicitud lista, bodega registra lo que
 * efectivamente sale. Sin firmas (recorrido #69/#71, decisión de JP): queda quién despachó y,
 * si se sabe, el conductor y la placa. Ya emitida, se ve el resumen y se descarga el PDF.
 */
export function RemisionPanel({
  solicitud,
  items,
  puedeEmitir,
}: {
  solicitud: SolicitudBodega;
  items: ItemAlistamiento[];
  puedeEmitir: boolean;
}) {
  const qc = useQueryClient();
  const { data: remision, isLoading } = useQuery({
    queryKey: ["bodega-remision", solicitud.id],
    queryFn: () => remisionDeSolicitud(solicitud.id),
    enabled: solicitud.estado === "despachada" || solicitud.estado === "lista",
  });

  const [abierto, setAbierto] = useState(false);
  const [cant, setCant] = useState<Record<string, string>>({});
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [entrega, setEntrega] = useState(() => localStorage.getItem("selecta.remision.entrega") ?? "");
  const [recibe, setRecibe] = useState("");
  const [doc, setDoc] = useState("");
  const [placa, setPlaca] = useState("");
  const [obs, setObs] = useState("");
  const [foto, setFoto] = useState<File | null>(null);

  const cantidad = (i: ItemAlistamiento) => {
    const v = cant[i.menaje_id];
    return v === undefined || v === ""
      ? (i.cantidad_alistada ?? i.cantidad_pedida)
      : Number(v);
  };
  const nota = (i: ItemAlistamiento) => notas[i.menaje_id] ?? i.nota ?? "";
  const incompletosSinNota = items.filter(
    (i) => cantidad(i) < i.cantidad_pedida && !nota(i).trim(),
  );
  const listo = entrega.trim() && incompletosSinNota.length === 0;

  const emitir = useMutation({
    mutationFn: async () => {
      // #68 · despachar días antes de la salida deja el menaje fuera de bodega sin necesidad
      const hoy = hoyISO();
      if (solicitud.fecha_salida > hoy) {
        const seguir = await confirmar({
          title: `Esta solicitud sale el ${formatFecha(solicitud.fecha_salida)}`,
          description: "Hoy no es el día de salida. Despacha solo si el menaje se va hoy en el camión.",
          confirmText: "Sale hoy",
        });
        if (!seguir) return null;
      }
      localStorage.setItem("selecta.remision.entrega", entrega.trim());
      if ((await validarDespacho(solicitud.evento_id)) === "alerta") {
        const seguir = await confirmar({
          title: "Este cliente tiene pagos pendientes de este evento",
          description:
            "Puedes despachar, pero avisa a finanzas o al comercial para que gestionen el cobro.",
          confirmText: "Despachar de todos modos",
        });
        if (!seguir) return null;
      }
      const fotoPath = foto
        ? await subirFotoRemision(solicitud.id, foto)
        : null;
      return emitirRemision({
        solicitudId: solicitud.id,
        items: items.map((i) => ({
          menaje_id: i.menaje_id,
          cantidad: cantidad(i),
          nota: nota(i) || null,
        })),
        entregaNombre: entrega,
        recibeNombre: recibe,
        recibeDocumento: doc,
        placa,
        fotoPath,
        observaciones: obs,
      });
    },
    onSuccess: (r) => {
      if (!r) return;
      toast.success(`Remisión ${r.numero} emitida: el menaje salió de bodega`);
      setAbierto(false);
      qc.invalidateQueries({ queryKey: ["bodega-remision", solicitud.id] });
      qc.invalidateQueries({ queryKey: ["bodega-solicitud", solicitud.id] });
      qc.invalidateQueries({ queryKey: ["bodega-alistamiento", solicitud.id] });
      qc.invalidateQueries({ queryKey: ["bodega-bandeja"] });
    },
    onError: (e) =>
      toast.error("No se pudo emitir la remisión", {
        description: mensajeError(e),
      }),
  });

  const descargar = async () => {
    if (!remision) return;
    try {
      await generarRemisionPDF({
        numero: remision.numero,
        emitida: remision.created_at,
        evento: {
          nombre: solicitud.nombre_evento,
          fecha: solicitud.fecha_evento,
          salida: solicitud.fecha_salida,
        },
        entrega: remision.entrega_nombre,
        recibe: {
          nombre: remision.recibe_nombre,
          documento: remision.recibe_documento,
          placa: remision.placa,
        },
        items: remision.items.map((i) => ({
          nombre: i.nombre,
          unidad: i.unidad,
          pedida: i.cantidad_pedida,
          cantidad: i.cantidad,
          nota: i.nota,
        })),
        firmaEntrega: remision.firma_entrega,
        firmaRecibe: remision.firma_recibe,
        observaciones: remision.observaciones,
      });
    } catch (e) {
      toast.error("No se pudo generar el PDF", {
        description: mensajeError(e),
      });
    }
  };

  const verFoto = async () => {
    if (!remision?.foto_path) return;
    const url = await urlFotoRemision(remision.foto_path);
    if (url) window.open(url, "_blank", "noopener");
    else toast.error("No se pudo abrir la foto");
  };

  if (isLoading) return null;

  if (remision) {
    const incompletos = remision.items.filter(
      (i) => i.cantidad < i.cantidad_pedida,
    ).length;
    return (
      <div className="space-y-8 border-t border-border pt-6">
        <section className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">Remisión de salida {remision.numero}</h2>
            </div>
            <div className="flex gap-2">
              {remision.foto_path && (
                <Button variant="ghost" size="sm" className="h-11 sm:h-9" onClick={verFoto}>
                  <Camera className="mr-2 h-4 w-4" />
                  Ver foto
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-11 sm:h-9" onClick={descargar}>
                <FileDown className="mr-2 h-4 w-4" />
                Descargar PDF
              </Button>
            </div>
          </div>
          <p className="text-[13px] text-muted-foreground">
            {new Date(remision.created_at).toLocaleString("es-CO", {
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            · despachó {remision.entrega_nombre}
            {remision.recibe_nombre ? ` · conductor ${remision.recibe_nombre}` : ""}
            {remision.recibe_documento ? ` (CC ${remision.recibe_documento})` : ""}
            {remision.placa ? ` · placa ${remision.placa}` : ""}
            {incompletos > 0
              ? ` · ${incompletos} ${incompletos === 1 ? "ítem salió incompleto" : "ítems salieron incompletos"}`
              : ""}
          </p>
        </section>
        <ConteoBodegaPanel remisionId={remision.id} puedeContar={puedeEmitir} />
      </div>
    );
  }

  if (solicitud.estado !== "lista" || !puedeEmitir) return null;

  if (!abierto)
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-foreground">Remisión de salida</h2>
          <p className="text-[13px] text-muted-foreground">
            La solicitud está lista. Al cargar el vehículo, emite la remisión: el
            menaje sale del inventario.
          </p>
        </div>
        <Button className="h-11 w-full sm:h-10 sm:w-auto" onClick={() => setAbierto(true)}>
          <Truck className="mr-2 h-4 w-4" />
          Emitir remisión
        </Button>
      </section>
    );

  return (
    <section className="space-y-5 border-t border-border pt-6">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">
          Remisión de salida · {formatFecha(solicitud.fecha_salida)}
        </h2>
        <p className="text-[13px] text-muted-foreground">
          Ajusta lo que efectivamente sale. Lo incompleto necesita nota.
        </p>
      </div>

      <ul className="divide-y divide-border border-y border-border">
        {items.map((i) => {
          const c = cantidad(i);
          const corto = c < i.cantidad_pedida;
          return (
            <li key={i.menaje_id} className="space-y-2 px-1 py-2.5">
              <div className="flex items-center gap-3 text-sm">
                <span className="flex-1">{i.nombre}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  pedido {formatNumero(i.cantidad_pedida)}
                </span>
                <Input
                  aria-label={`Sale de ${i.nombre}`}
                  inputMode="numeric"
                  className="h-11 w-20 text-right text-base tabular-nums sm:h-9 sm:text-sm"
                  value={cant[i.menaje_id] ?? String(c)}
                  onChange={(e) =>
                    setCant((x) => ({
                      ...x,
                      [i.menaje_id]: e.target.value.replace(/\D/g, ""),
                    }))
                  }
                />
              </div>
              {corto && (
                <Input
                  aria-label={`Nota de salida de ${i.nombre}`}
                  className="h-11 sm:h-9"
                  placeholder="Nota: por qué sale incompleto"
                  value={nota(i)}
                  onChange={(e) =>
                    setNotas((x) => ({ ...x, [i.menaje_id]: e.target.value }))
                  }
                />
              )}
            </li>
          );
        })}
      </ul>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="rem-entrega">Despacha (bodega) *</Label>
          <Input
            id="rem-entrega"
            value={entrega}
            onChange={(e) => setEntrega(e.target.value)}
            placeholder="Nombre completo"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rem-recibe">Conductor (opcional)</Label>
          <Input
            id="rem-recibe"
            value={recibe}
            onChange={(e) => setRecibe(e.target.value)}
            placeholder="Nombre completo"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rem-doc">Cédula del conductor (opcional)</Label>
          <Input
            id="rem-doc"
            inputMode="numeric"
            value={doc}
            onChange={(e) => setDoc(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rem-placa">Placa del vehículo</Label>
          <Input
            id="rem-placa"
            value={placa}
            onChange={(e) => setPlaca(e.target.value.toUpperCase())}
            placeholder="ABC123"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="rem-foto">Foto del cargue (opcional)</Label>
          <Input
            id="rem-foto"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="rem-obs">Observaciones</Label>
          <Textarea
            id="rem-obs"
            rows={2}
            value={obs}
            onChange={(e) => setObs(e.target.value)}
          />
        </div>
      </div>

      {incompletosSinNota.length > 0 && (
        <p className="text-sm text-warning" role="alert">
          Falta la nota de: {incompletosSinNota.map((i) => i.nombre).join(", ")}
          .
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="h-11 sm:h-10" onClick={() => setAbierto(false)}>
          Cancelar
        </Button>
        <Button
          className="h-11 sm:h-10"
          disabled={!listo || emitir.isPending}
          onClick={() => emitir.mutate()}
        >
          {emitir.isPending ? "Emitiendo…" : "Emitir remisión y despachar"}
        </Button>
      </div>
    </section>
  );
}
