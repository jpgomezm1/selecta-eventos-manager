import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { aceptarPropuesta, type ResultadoAceptacion } from "@/integrations/supabase/apiShare";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";

/**
 * "Acepto esta propuesta" en el enlace público (F1.1.9): registra quién
 * acepta (nombre y documento) y muestra las instrucciones del anticipo.
 */
export function AceptarPropuesta({
  token,
  versionId,
  nombreOpcion,
  aceptadaAt,
}: {
  token: string;
  versionId: string;
  nombreOpcion: string;
  aceptadaAt?: string | null;
}) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [documento, setDocumento] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoAceptacion | null>(null);

  if (resultado?.estado === "aceptada") {
    return (
      <div role="status" className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-5">
        <p className="flex items-center gap-2 font-medium text-foreground">
          <CheckCircle2 className="h-5 w-5 text-primary" /> ¡Gracias! Recibimos tu aceptación de {nombreOpcion}.
        </p>
        <p className="text-sm text-foreground/85">
          Para confirmar la fecha, el anticipo es de <strong>{formatCOP(resultado.anticipo)}</strong> ({resultado.pct_anticipo}% de{" "}
          {formatCOP(resultado.total)}). Te escribiremos con los datos para el pago.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          {resultado.condiciones.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </div>
    );
  }
  if (aceptadaAt || resultado?.estado === "ya_aceptada") {
    return (
      <p role="status" className="flex items-center gap-2 text-sm font-medium text-primary">
        <CheckCircle2 className="h-4 w-4" /> Propuesta aceptada el {formatFecha(aceptadaAt ?? resultado?.aceptada_at ?? new Date().toISOString())}.
      </p>
    );
  }

  const enviar = async () => {
    setEnviando(true);
    setError(null);
    try {
      setResultado(await aceptarPropuesta(token, versionId, nombre, documento));
      setAbierto(false);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <Button size="lg" onClick={() => setAbierto(true)}>
        Acepto esta propuesta
      </Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Aceptar {nombreOpcion}</DialogTitle>
            <DialogDescription>
              Con tu aceptación separamos la fecha mientras llega el anticipo. Escribe los datos de quien acepta.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="acepta-nombre">Nombre completo *</Label>
              <Input id="acepta-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="acepta-doc">Cédula o NIT *</Label>
              <Input id="acepta-doc" inputMode="numeric" value={documento} onChange={(e) => setDocumento(e.target.value)} />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAbierto(false)}>
              Volver
            </Button>
            <Button onClick={enviar} disabled={enviando || nombre.trim().length < 3 || documento.trim().length < 5}>
              Aceptar propuesta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
