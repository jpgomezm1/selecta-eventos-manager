import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarX2 } from "lucide-react";
import { turnoPublico, confirmarTurno } from "@/integrations/supabase/apiTurno";
import { mensajeError } from "@/lib/errores";
import { MarcasTurno } from "@/components/Personal/MarcasTurno";
import { VistaTurno } from "@/components/Personal/VistaTurno";
import { EquipoCapitanTurno } from "@/components/Personal/EquipoCapitanTurno";
import { Esqueleto } from "@/components/movil/Estados";

/**
 * Página pública del turno (F2.1.3): la persona abre su link sin iniciar sesión, ve cuándo y dónde,
 * confirma que va y marca su llegada y su salida.
 */
export default function TurnoPublico() {
  const { token = "" } = useParams();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["turno", token], queryFn: () => turnoPublico(token), retry: 1 });
  const confirmar = useMutation({
    mutationFn: () => confirmarTurno(token),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["turno", token] }),
  });

  if (isLoading) {
    return (
      <div className="mx-auto min-h-dvh max-w-md space-y-4 bg-background px-4 pt-10">
        <Esqueleto className="h-28" />
        <Esqueleto className="h-24" />
        <Esqueleto className="h-64" />
      </div>
    );
  }
  if (error || !data || data.error) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-6 text-center">
        <div>
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted"><CalendarX2 className="h-6 w-6" /></span>
          <p className="font-serif text-2xl">Este link no existe</p>
          <p className="mt-2 text-[15px] text-muted-foreground">Pídele a quien te programó que te lo envíe de nuevo.</p>
        </div>
      </div>
    );
  }

  return (
    <VistaTurno
      data={data}
      marcas={<MarcasTurno token={token} entradaAt={data.entrada_at} salidaAt={data.salida_at} />}
      equipo={<EquipoCapitanTurno token={token} />}
      onConfirmar={() => confirmar.mutate()}
      confirmando={confirmar.isPending}
      errorConfirmar={confirmar.error ? mensajeError(confirmar.error) : null}
    />
  );
}
