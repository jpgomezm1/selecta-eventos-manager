import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { listCotizaciones, marcarCotizacionEnviada, rechazarCotizacion, reabrirCotizacion } from "@/integrations/supabase/apiCotizador";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { AlertTriangle } from "lucide-react";
import { FunnelStats } from "@/components/Pipeline/FunnelStats";
import { PipelineBoard } from "@/components/Pipeline/PipelineBoard";
import { AnaliticaComerciales } from "@/components/Pipeline/AnaliticaComerciales";
import { RechazoDialog } from "@/components/Pipeline/RechazoDialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/Layout/PageHeader";
import { PESTANAS } from "@/components/Layout/Segmentado";
import { PageSkeleton } from "@/components/ui/skeletons";

export default function PipelinePage() {
  const nav = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [rechazoDialog, setRechazoDialog] = useState<{ open: boolean; cotizacionId: string; cotizacionName: string }>({
    open: false,
    cotizacionId: "",
    cotizacionName: "",
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["cotizaciones"],
    queryFn: listCotizaciones,
  });

  const enviarMutation = useMutation({
    mutationFn: marcarCotizacionEnviada,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cotizaciones"] });
      toast({ title: "Cotización marcada como Enviada", description: "Se registró la fecha de envío." });
    },
    onError: (err) => {
      toast({ title: "Error", description: err?.message ?? "No se pudo marcar como enviada.", variant: "destructive" });
    },
  });

  const rechazarMutation = useMutation({
    mutationFn: ({ id, motivo, notas }: { id: string; motivo: string; notas: string | null }) =>
      rechazarCotizacion(id, motivo, notas),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cotizaciones"] });
      setRechazoDialog({ open: false, cotizacionId: "", cotizacionName: "" });
      toast({ title: "Cotización rechazada", description: "Se registró el motivo de rechazo." });
    },
    onError: (err) => {
      toast({ title: "Error", description: err?.message ?? "No se pudo rechazar la cotización.", variant: "destructive" });
    },
  });

  const reabrirMutation = useMutation({
    mutationFn: reabrirCotizacion,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cotizaciones"] });
      toast({ title: "Cotización reabierta", description: "Vuelve al estado Pendiente por Aprobación." });
    },
    onError: (err) => {
      toast({ title: "Error", description: err?.message ?? "No se pudo reabrir la cotización.", variant: "destructive" });
    },
  });

  if (isLoading) {
    return (
      <PageSkeleton label="Cargando pipeline..." />
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center space-y-4 text-center">
          <AlertTriangle className="h-9 w-9 text-destructive" strokeWidth={1.5} />
          <h3 className="text-[15px] font-semibold text-foreground">Error al cargar el embudo</h3>
          <p className="text-[13px] text-muted-foreground">No se pudieron obtener las cotizaciones</p>
          <Button onClick={() => window.location.reload()} variant="outline">
            Reintentar
          </Button>
        </div>
      </div>
    );
  }

  const cotizaciones = data ?? [];

  return (
    <div className="space-y-8">
      {/* Header */}
      <PageHeader
        kicker="Operación"
        title="Embudo comercial"
        description="Seguimiento del embudo de cotizaciones — del primer contacto al cierre."
      />

      <FunnelStats cotizaciones={cotizaciones} />

      <Tabs defaultValue="tablero">
        <TabsList className={PESTANAS.lista}>
          <TabsTrigger value="tablero" className={PESTANAS.pestana}>Tablero</TabsTrigger>
          <TabsTrigger value="comerciales" className={PESTANAS.pestana}>Comerciales</TabsTrigger>
        </TabsList>

        <TabsContent value="tablero" className="mt-6">
          <PipelineBoard
            cotizaciones={cotizaciones}
            onMarcarEnviada={(id) => enviarMutation.mutate(id)}
            onRechazar={(id, nombre) => setRechazoDialog({ open: true, cotizacionId: id, cotizacionName: nombre })}
            onReabrir={(id) => reabrirMutation.mutate(id)}
            onNavigateToEditor={(id) => nav(`/cotizaciones/${id}`)}
          />
        </TabsContent>

        <TabsContent value="comerciales" className="mt-6">
          <AnaliticaComerciales cotizaciones={cotizaciones} />
        </TabsContent>
      </Tabs>

      <RechazoDialog
        open={rechazoDialog.open}
        onOpenChange={(open) => setRechazoDialog((prev) => ({ ...prev, open }))}
        cotizacionName={rechazoDialog.cotizacionName}
        onConfirm={(motivo, notas) =>
          rechazarMutation.mutate({ id: rechazoDialog.cotizacionId, motivo, notas: notas || null })
        }
        isPending={rechazarMutation.isPending}
      />
    </div>
  );
}
