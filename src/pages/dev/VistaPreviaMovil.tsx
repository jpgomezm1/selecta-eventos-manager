import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Inbox, MapPin, Navigation, Phone } from "lucide-react";
import { AppLayout } from "@/components/Layout/AppLayout";
import { BarraAccion } from "@/components/movil/BarraAccion";
import { EsqueletoTarjetas, Vacio } from "@/components/movil/Estados";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { UserRole } from "@/types/roles";
import { VistaRuta } from "@/components/MiRuta/VistaRuta";
import { DetalleParada } from "@/components/MiRuta/DetalleParada";
import { rutaEjemplo } from "./rutaEjemplo";
import { VistaTurno } from "@/components/Personal/VistaTurno";
import { MarcasTurno } from "@/components/Personal/MarcasTurno";
import type { TurnoPublico } from "@/integrations/supabase/apiTurno";
import { AuthVistaPrevia } from "@/hooks/useAuth";
import AlistamientoEjemplo from "./AlistamientoEjemplo";

/**
 * Solo en desarrollo (no existe en producción): vista previa de los componentes móviles con datos de
 * ejemplo y un rol escogido por la URL (?rol=conductor), para revisar con capturas sin iniciar sesión.
 */
export default function VistaPreviaMovil() {
  const [params] = useSearchParams();
  const rol = (params.get("rol") ?? "conductor") as UserRole;
  const [dialogo, setDialogo] = useState(params.get("dialogo") === "1");
  const vista = params.get("vista");
  const paradaId = params.get("parada");
  if (vista === "alistamiento") {
    return (
      <AuthVistaPrevia roles={[rol]}>
        <AppLayout rolesVista={[rol]}>
          <AlistamientoEjemplo />
        </AppLayout>
      </AuthVistaPrevia>
    );
  }
  if (vista === "turno") {
    const marcar = params.get("estado") === "marcar";
    const turno: TurnoPublico = {
      nombre: "Andrés Pérez", cargo: "Mesero", evento: "Boda [E2E] Valentina & Andrés", fecha: "2026-12-19", estado_evento: "confirmado",
      hora_inicio: "16:00:00", hora_fin: "23:30:00", ubicacion: "Llanogrande",
      lugar: { nombre: "Hacienda Forest", direccion: "Km 5 vía Llanogrande", ciudad: "Rionegro", lat: null, lng: null, notas_logistica: "Entrada del personal por la portería de servicio. Uniforme negro completo." },
      encargado: { nombre: "Catalina", telefono: "3017654321" }, confirmado_at: null, vencido: false, puede_marcar: marcar,
      entrada_at: params.get("entrada") === "1" ? "2026-12-19T20:55:00Z" : null, salida_at: null,
    };
    return (
      <VistaTurno data={turno} marcas={<MarcasTurno token="vista-previa" entradaAt={turno.entrada_at} salidaAt={null} />} onConfirmar={() => {}} confirmando={false} />
    );
  }
  if (vista === "ruta") {
    const p = rutaEjemplo.paradas.find((x) => x.id === paradaId);
    return (
      <AppLayout rolesVista={[rol]}>
        <div className="mx-auto max-w-3xl space-y-5">
          {p ? (
            <DetalleParada p={p} puedeOperar puedeSaltar={false} onVolver={() => history.back()} onAvanzar={async () => {}} onSaltar={() => {}} onRemision={() => {}} />
          ) : (
            <>
              <header className="space-y-2">
                <p className="kicker text-muted-foreground">Mi ruta</p>
                <h1 className="font-serif text-4xl leading-none tracking-tight">tu ruta de hoy.</h1>
                <p className="text-[15px] text-muted-foreground">sábado, 19 de diciembre de 2026</p>
              </header>
              <VistaRuta rutas={[rutaEjemplo]} fecha="2026-12-19" esLogistica={false} onAbrir={(id) => { location.search = `?vista=ruta&rol=${rol}&parada=${id}`; }} />
            </>
          )}
        </div>
      </AppLayout>
    );
  }
  return (
    <AppLayout rolesVista={[rol]}>
      <div className="space-y-5">
        <div>
          <p className="kicker text-muted-foreground">Vista previa · {rol}</p>
          <h1 className="font-serif text-4xl leading-none tracking-tight">tu ruta de hoy.</h1>
          <p className="mt-2 text-[15px] text-muted-foreground">Componentes base del celular con datos de ejemplo.</p>
        </div>
        <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
          <div className="space-y-1 p-4">
            <p className="font-mono text-xs text-muted-foreground">Parada 2 · 9:00 a. m.</p>
            <p className="text-lg font-semibold">Boda [E2E] · Hacienda Forest</p>
            <p className="flex items-center gap-1 text-[15px] text-muted-foreground"><MapPin className="h-4 w-4" />Km 5 vía Llanogrande</p>
          </div>
          <div className="grid grid-cols-2 divide-x divide-border border-t border-border text-sm font-medium">
            <a className="flex items-center justify-center gap-2 py-3 active:bg-muted" href="#"><Navigation className="h-4 w-4" />Cómo llegar</a>
            <a className="flex items-center justify-center gap-2 py-3 active:bg-muted" href="#"><Phone className="h-4 w-4" />Llamar</a>
          </div>
        </div>
        <EsqueletoTarjetas n={1} />
        <Vacio icono={Inbox} titulo="No tienes más paradas hoy" texto="Cuando logística apruebe el plan aparecerán aquí." />
        <Button variant="outline" onClick={() => setDialogo(true)}>Abrir hoja de abajo</Button>
        <Dialog open={dialogo} onOpenChange={setDialogo}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Entregado · Boda [E2E]</DialogTitle>
              <DialogDescription>Toma una foto o pide la firma de quien recibe.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label htmlFor="r">Quién recibe</Label>
              <Input id="r" placeholder="Nombre" />
            </div>
            <DialogFooter><Button onClick={() => setDialogo(false)}>Entregado</Button></DialogFooter>
          </DialogContent>
        </Dialog>
        <BarraAccion estado="Falta" detalle="foto o firma de quien recibe">
          <Button className="rounded-full bg-primary-foreground text-primary hover:bg-primary-foreground/90">Entregado</Button>
        </BarraAccion>
      </div>
    </AppLayout>
  );
}
