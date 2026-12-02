import { useState } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import InventarioTable from "@/components/Bodega/InventarioTable";
import ReservasCalendar from "@/components/Bodega/ReservasCalendar";
import MovimientosPanel from "@/components/Bodega/MovimientosPanel";
import { Package, Calendar, ArrowUpDown, ClipboardList } from "lucide-react";
import SolicitudesBodega from "@/components/Bodega/SolicitudesBodega";
import { PageHeader } from "@/components/Layout/PageHeader";

export default function BodegaPage() {
  const [tab, setTab] = useState("solicitudes");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menaje"
        description="Solicitudes, inventario, reservas y movimientos de lo que viaja a cada evento."
      />

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <PestanasLista>
          <Pestana value="solicitudes" icon={ClipboardList}>Solicitudes</Pestana>
          <Pestana value="inventario" icon={Package}>Inventario</Pestana>
          <Pestana value="calendario" icon={Calendar}>Calendario</Pestana>
          <Pestana value="movimientos" icon={ArrowUpDown}>Movimientos</Pestana>
        </PestanasLista>

        <TabsContent value="solicitudes" className="mt-6">
          <SolicitudesBodega />
        </TabsContent>
        <TabsContent value="inventario" className="mt-6">
          <InventarioTable />
        </TabsContent>
        <TabsContent value="calendario" className="mt-6">
          <ReservasCalendar />
        </TabsContent>
        <TabsContent value="movimientos" className="mt-6">
          <MovimientosPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
