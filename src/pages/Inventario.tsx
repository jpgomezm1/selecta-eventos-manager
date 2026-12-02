import { useState } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import { Package, ArrowUpDown } from "lucide-react";
import StockTable from "@/components/Inventario/StockTable";
import MovimientosPanel from "@/components/Inventario/MovimientosPanel";
import { PageHeader } from "@/components/Layout/PageHeader";

export default function InventarioPage() {
  const [tab, setTab] = useState("stock");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventario de insumos"
        description="Stock y movimientos de ingredientes: ingresos por factura, salidas por evento y mermas."
      />

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <PestanasLista>
          <Pestana value="stock" icon={Package}>Stock</Pestana>
          <Pestana value="movimientos" icon={ArrowUpDown}>Movimientos</Pestana>
        </PestanasLista>

        <TabsContent value="stock" className="mt-6">
          <StockTable />
        </TabsContent>
        <TabsContent value="movimientos" className="mt-6">
          <MovimientosPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
