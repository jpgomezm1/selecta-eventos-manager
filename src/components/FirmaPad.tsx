import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Recuadro de firma con el dedo o el mouse (pointer events, sin librerías).
 * Entrega la firma como PNG en data URL, o null si está vacía.
 */
export function FirmaPad({
  etiqueta,
  onChange,
  disabled,
}: {
  etiqueta: string;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const [vacia, setVacia] = useState(true);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    // Resolución real según el ancho en pantalla (nitidez en celulares).
    const escala = window.devicePixelRatio || 1;
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * escala);
    c.height = Math.round(r.height * escala);
    const ctx = c.getContext("2d")!;
    ctx.scale(escala, escala);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1f0a13"; // profundo de marca
  }, []);

  const punto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const empezar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujando.current = true;
    const ctx = e.currentTarget.getContext("2d")!;
    const p = punto(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.1, p.y + 0.1);
    ctx.stroke();
  };
  const mover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujando.current) return;
    const ctx = e.currentTarget.getContext("2d")!;
    const p = punto(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const terminar = () => {
    if (!dibujando.current) return;
    dibujando.current = false;
    setVacia(false);
    onChange(canvas.current!.toDataURL("image/png"));
  };
  const borrar = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setVacia(true);
    onChange(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">{etiqueta}</p>
        <Button type="button" variant="ghost" size="sm" onClick={borrar} disabled={disabled || vacia}>
          Borrar
        </Button>
      </div>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${etiqueta}: ${vacia ? "sin firmar" : "firmado"}`}
        className="h-32 w-full touch-none rounded-md border border-input bg-white"
        onPointerDown={empezar}
        onPointerMove={mover}
        onPointerUp={terminar}
        onPointerLeave={terminar}
      />
      {vacia && <p className="text-xs text-muted-foreground">Firme dentro del recuadro.</p>}
    </div>
  );
}
