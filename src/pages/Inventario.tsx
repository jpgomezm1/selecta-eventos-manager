import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import { Package, ArrowUpDown, Truck } from "lucide-react";
import SinProveedorPanel from "@/components/Inventario/SinProveedorPanel";
import StockTable from "@/components/Inventario/StockTable";
import MovimientosPanel from "@/components/Inventario/MovimientosPanel";
import { PageHeader } from "@/components/Layout/PageHeader";

export default function InventarioPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get("tab") ?? "stock");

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
          <Pestana value="sin-proveedor" icon={Truck}>Sin proveedor</Pestana>
        </PestanasLista>

        <TabsContent value="stock" className="mt-6">
          <StockTable />
        </TabsContent>
        <TabsContent value="movimientos" className="mt-6">
          <MovimientosPanel />
        </TabsContent>
        <TabsContent value="sin-proveedor" className="mt-6">
          <SinProveedorPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}
