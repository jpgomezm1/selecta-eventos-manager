import { ProximosEventos } from "@/components/Dashboard/ProximosEventos";
import { AlertasPanel } from "@/components/Dashboard/AlertasPanel";
import { AccionesRapidas } from "@/components/Dashboard/AccionesRapidas";
import { PageHeader } from "@/components/Layout/PageHeader";

function formatToday(): string {
  const hoy = new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());
  return hoy.charAt(0).toUpperCase() + hoy.slice(1);
}

export default function Dashboard() {
  return (
    <div className="space-y-10">
      <PageHeader title="Panorama" description={`${formatToday()} · eventos en marcha, alertas y atajos del día`} />

      {/* Sin tarjetas: la agenda a la izquierda, alertas y atajos a la derecha, separados por espacio. */}
      <div className="grid grid-cols-1 gap-12 lg:grid-cols-3 lg:gap-14">
        <section className="min-w-0 lg:col-span-2">
          <ProximosEventos />
        </section>

        <aside className="min-w-0 space-y-12">
          <AlertasPanel />
          <AccionesRapidas />
        </aside>
      </div>
    </div>
  );
}
