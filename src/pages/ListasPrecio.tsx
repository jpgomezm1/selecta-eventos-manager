import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/Layout/PageHeader";
import ListasPrecioTab from "@/components/Catalogos/ListasPrecioTab";
import { soyAprobador } from "@/integrations/supabase/apiAprobaciones";
import { useCan } from "@/hooks/useCan";

export default function ListasPrecioPage() {
  const can = useCan();
  const { data: aprobador = false } = useQuery({ queryKey: ["soy-aprobador"], queryFn: soyAprobador });
  const puedeEditar = aprobador || can(["admin"]);
  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Comercial"
        title="Listas de precios"
        description="Descuentos sobre el portafolio para ciertos clientes, con vigencia. Las crean Catalina, Sandra o administración."
      />
      <ListasPrecioTab puedeEditar={puedeEditar} />
    </div>
  );
}
