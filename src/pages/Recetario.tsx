import { useState } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { PestanasLista, Pestana } from "@/components/Layout/PestanasSubrayadas";
import { UtensilsCrossed, Leaf } from "lucide-react";
import PlatosTable from "@/components/Recetario/PlatosTable";
import IngredientesTable from "@/components/Recetario/IngredientesTable";
import { PageHeader } from "@/components/Layout/PageHeader";

export default function RecetarioPage() {
  const [tab, setTab] = useState("platos");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Recetario"
        description="Platos, ingredientes y costos: el recetario que alimenta las cotizaciones."
      />

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        <PestanasLista>
          <Pestana value="platos" icon={UtensilsCrossed}>Platos</Pestana>
          <Pestana value="ingredientes" icon={Leaf}>Ingredientes</Pestana>
        </PestanasLista>

        <TabsContent value="platos" className="mt-6">
          <PlatosTable />
        </TabsContent>
        <TabsContent value="ingredientes" className="mt-6">
          <IngredientesTable />
        </TabsContent>
      </Tabs>
    </div>
  );
}
