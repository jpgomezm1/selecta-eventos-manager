import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Copy, Eye, LogIn, LogOut, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EstadoError } from "@/components/EstadoError";
import { linksEvento, urlTurno, type LinkTurno } from "@/integrations/supabase/apiTurno";
import { enlaceWhatsApp, mensajeTurno, telefonoWhatsApp, textoDistancia } from "@/lib/turno";
import type { ValidacionMarca } from "@/integrations/supabase/apiTurno";

const horaCO = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", timeZone: "America/Bogota" });

function Marca({ tipo, at, validacion, distancia }: { tipo: "entrada" | "salida"; at: string | null; validacion: ValidacionMarca | null; distancia: number | null }) {
  if (!at) return null;
  const Icono = tipo === "entrada" ? LogIn : LogOut;
  const revisar = validacion === "fuera" || validacion === "sin_ubicacion";
  const detalle = validacion === "fuera" ? `a ${textoDistancia(distancia)}` : validacion === "sin_ubicacion" ? "sin ubicación" : validacion === "sin_pin" ? "lugar sin pin" : null;
  return (
    <span className={revisar ? "flex items-center gap-1 text-warning" : "flex items-center gap-1"}>
      {revisar ? <AlertTriangle className="h-3 w-3" /> : <Icono className="h-3 w-3" />}
      {tipo === "entrada" ? "Llegó" : "Salió"} {horaCO(at)}{detalle ? ` · ${detalle}` : ""}
    </span>
  );
}

async function copiar(texto: string, aviso: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(aviso);
  } catch {
    toast.error("No se pudo copiar: selecciona el texto a mano");
  }
}

/**
 * Links personales del evento (F2.1.3) y envío por WhatsApp (F2.1.4): un
 * mensaje listo por persona, abriendo WhatsApp con su número si lo tiene.
 */
export function LinksTurnoDialog({ evento, onClose }: { evento: { id: string; nombre: string; fecha: string }; onClose: () => void }) {
  const links = useQuery({ queryKey: ["links-turno", evento.id], queryFn: () => linksEvento(evento.id) });
  const texto = (l: LinkTurno) =>
    mensajeTurno({ nombre: l.nombre, evento: evento.nombre, fecha: evento.fecha, horaInicio: l.hora_inicio, horaFin: l.hora_fin, cargo: l.cargo, url: urlTurno(l.token) });
  const lista = links.data ?? [];
  const confirmados = lista.filter((l) => l.confirmado_at).length;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Links del personal · {evento.nombre}</DialogTitle>
          {lista.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {confirmados} de {lista.length} confirmaron · cada persona ve su horario, la dirección y el mapa sin iniciar sesión
            </p>
          )}
        </DialogHeader>
        {links.error ? (
          <EstadoError titulo="No se pudieron generar los links" error={links.error} onRetry={() => links.refetch()} />
        ) : links.isLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Generando links…</p>
        ) : lista.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay personas asignadas a este evento.</p>
        ) : (
          <>
            <div className="max-h-[55vh] divide-y divide-border overflow-y-auto rounded-md border border-border">
              {lista.map((l) => (
                <div key={l.evento_personal_id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{l.nombre}</span>
                    <span className="block text-xs text-muted-foreground">
                      {l.cargo}
                      {!telefonoWhatsApp(l.telefono) && " · sin celular registrado"}
                    </span>
                    {(l.entrada_at || l.salida_at) && (
                      <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        <Marca tipo="entrada" at={l.entrada_at} validacion={l.entrada_validacion} distancia={l.entrada_distancia_m} />
                        <Marca tipo="salida" at={l.salida_at} validacion={l.salida_validacion} distancia={l.salida_distancia_m} />
                      </span>
                    )}
                  </span>
                  {l.confirmado_at ? (
                    <Badge variant="outline" className="gap-1 border-primary/40 font-normal text-primary">
                      <CheckCircle2 className="h-3 w-3" />Confirmó
                    </Badge>
                  ) : l.visto_at ? (
                    <Badge variant="outline" className="gap-1 font-normal">
                      <Eye className="h-3 w-3" />Lo abrió
                    </Badge>
                  ) : null}
                  <Button variant="ghost" size="icon" aria-label={`Copiar el mensaje de ${l.nombre}`} onClick={() => copiar(texto(l), "Mensaje copiado")}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={enlaceWhatsApp(l.telefono, texto(l))} target="_blank" rel="noreferrer">
                      <MessageCircle className="mr-1 h-4 w-4" />WhatsApp
                    </a>
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => copiar(lista.map((l) => `${l.nombre}\n${texto(l)}`).join("\n\n"), `${lista.length} mensajes copiados`)}
              >
                <Copy className="mr-2 h-4 w-4" />Copiar todos los mensajes
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
