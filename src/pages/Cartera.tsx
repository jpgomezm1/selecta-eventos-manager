import { ComisionesPanel } from "@/components/Cartera/ComisionesPanel";
import { CampoFecha } from "@/components/Forms/CampoFecha";
import { RetencionesPanel } from "@/components/Cartera/RetencionesPanel";
import RecaudosPanel from "@/components/Cartera/RecaudosPanel";
import { BandejaCobranza } from "@/components/Cartera/BandejaCobranza";
import { BandejaFacturasCorreo } from "@/components/Cartera/BandejaFacturasCorreo";
import { CarteraPorComercial, SIN_COMERCIAL } from "@/components/Cartera/CarteraPorComercial";
import { EstadoError } from "@/components/EstadoError";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Inbox, Landmark, LayoutList, Mail, Percent, PiggyBank, Plus, Send, Table2, Upload } from "lucide-react";

import { PageHeader } from "@/components/Layout/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCan } from "@/hooks/useCan";
import {
  getResumenCartera,
  listEmpresasEmisoras,
  listFacturas,
} from "@/integrations/supabase/apiCartera";
import type { FacturaCartera } from "@/types/cartera";
import ResumenEjecutivo from "@/components/Cartera/ResumenEjecutivo";
import MatrizEdades from "@/components/Cartera/MatrizEdades";
import TablaFacturas from "@/components/Cartera/TablaFacturas";
import AbonoDialog from "@/components/Cartera/AbonoDialog";
import PagoVariasFacturasDialog from "@/components/Cartera/PagoVariasFacturasDialog";
import FacturaDialog from "@/components/Cartera/FacturaDialog";
import ImportarCarteraDialog from "@/components/Cartera/ImportarCarteraDialog";
import BandejaSoportes from "@/components/Cartera/BandejaSoportes";
import { hoyISO } from "@/components/Cartera/formato";
import { MasAcciones } from "@/components/Layout/MasAcciones";

/** Pestañas subrayadas, como en la ficha del evento. */
const TAB =
  "-mb-px flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-none border-b-2 border-transparent bg-transparent px-3 text-[13px] font-medium text-muted-foreground shadow-none data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none";

/**
 * Cartera (`/cartera`).
 *
 * Replica las tres vistas del informe que el cliente ya lleva en Excel —resumen
 * ejecutivo, matriz por edades y detalle de facturas— sobre los mismos datos,
 * para que la conversación no empiece discutiendo si los números están bien.
 *
 * El filtro por empresa emisora está arriba y no dentro de cada pestaña: Selecta
 * e Isabela son libros con clientes distintos, y mirar el consolidado o uno solo
 * es la primera decisión que se toma al abrir la pantalla, no la última.
 */

export default function CarteraPage() {
  const can = useCan();
  // Finanzas registra facturas, importa la cartera y registra pagos y retenciones (2026-12-06).
  const puedeGestionar = can(["admin", "finanzas"]);
  const puedeAbonar = can(["admin", "comercial", "finanzas"]);
  const puedeCobrar = can(["admin", "finanzas"]);

  const [emisoraId, setEmisoraId] = useState<string | null>(null);
  const [fechaCorte, setFechaCorte] = useState(hoyISO());
  const [abonando, setAbonando] = useState<FacturaCartera | null>(null);
  const [pagoVarias, setPagoVarias] = useState(false);
  // Recorrido #107 · desde el evento se llega con ?registrar=<evento>: el diálogo abre con todo elegido.
  const [params, setParams] = useSearchParams();
  const eventoARegistrar = params.get("registrar");
  const [creando, setCreando] = useState(() => !!params.get("registrar"));
  const [importando, setImportando] = useState(false);
  // F1.5.6 · filtro por comercial (del evento facturado)
  const [comercialId, setComercialId] = useState<string | null>(null);

  const { data: emisoras = [] } = useQuery({
    queryKey: ["cartera-emisoras"],
    queryFn: listEmpresasEmisoras,
  });

  const { data: resumen, isLoading: cargandoResumen, error: errorResumen, refetch: recargarResumen } = useQuery({
    queryKey: ["cartera-resumen", fechaCorte, emisoraId],
    queryFn: () => getResumenCartera(fechaCorte, emisoraId),
  });

  const { data: facturas = [], isLoading: cargandoFacturas, error: errorFacturas, refetch: recargarFacturas } = useQuery({
    queryKey: ["cartera-facturas", emisoraId],
    queryFn: () => listFacturas(emisoraId),
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Cartera"
        description="Facturas pendientes de cobro, hace cuánto y de quién. Los anticipos y saldos de eventos que aún no tienen factura no están aquí: se ven en Flujo de caja."
        actions={
          puedeGestionar || puedeAbonar ? (
            <>
              {puedeAbonar && (
                <Button size="sm" variant="outline" onClick={() => setPagoVarias(true)}>
                  <span className="hidden sm:inline">Pago de varias facturas</span>
                  <span className="sm:hidden">Pago varias</span>
                </Button>
              )}
              {puedeGestionar && (
              <>
              <Button size="sm" onClick={() => setCreando(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                <span className="hidden sm:inline">Registrar factura</span>
                <span className="sm:hidden">Factura</span>
              </Button>
              <MasAcciones acciones={[{ label: "Importar Excel", icon: Upload, onSelect: () => setImportando(true) }]} />
              </>
              )}
            </>
          ) : undefined
        }
      />

      {/* Filtros: una sola barra compacta (empresa y fecha de corte) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-border p-0.5" role="group" aria-label="Empresa">
          <button
            type="button"
            onClick={() => setEmisoraId(null)}
            aria-pressed={emisoraId === null}
            className={`h-8 whitespace-nowrap rounded-sm px-3 text-[13px] transition-colors ${
              emisoraId === null
                ? "bg-muted font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Consolidado
          </button>
          {emisoras.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => setEmisoraId(e.id)}
              aria-pressed={emisoraId === e.id}
              className={`h-8 whitespace-nowrap rounded-sm px-3 text-[13px] transition-colors ${
                emisoraId === e.id
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {e.nombre}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          Corte
          <CampoFecha
            aria-label="Fecha de corte"
            value={fechaCorte}
            onChange={(v) => setFechaCorte(v)}
            className="h-9 w-40 text-[13px]" />
        </label>
      </div>

      <Tabs defaultValue="resumen" className="w-full">
        <TabsList className="flex h-auto w-full justify-start gap-0 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <TabsTrigger
            value="resumen"
            className={TAB}
          >
            <LayoutList className="h-3.5 w-3.5" strokeWidth={1.75} /> Resumen
          </TabsTrigger>
          <TabsTrigger
            value="edades"
            className={TAB}
          >
            <Table2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Por edades
          </TabsTrigger>
          <TabsTrigger
            value="facturas"
            className={TAB}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} /> Facturas
          </TabsTrigger>
          <TabsTrigger
            value="soportes"
            className={TAB}
          >
            <Mail className="h-3.5 w-3.5" strokeWidth={1.75} /> Soportes
          </TabsTrigger>
          <TabsTrigger
            value="facturas-correo"
            className={TAB}
          >
            <Inbox className="h-3.5 w-3.5" strokeWidth={1.75} /> Por correo
          </TabsTrigger>
          {puedeCobrar && (
            <TabsTrigger
              value="cobranza"
              className={TAB}
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} /> Cobranza
            </TabsTrigger>
          )}
          {puedeGestionar && (
            <TabsTrigger value="retenciones" className={TAB}>
              <Landmark className="h-3.5 w-3.5" strokeWidth={1.75} /> Retenciones
            </TabsTrigger>
          )}
          {puedeGestionar && (
            <TabsTrigger value="saldos" className={TAB}>
              <PiggyBank className="h-3.5 w-3.5" strokeWidth={1.75} /> Saldos a favor
            </TabsTrigger>
          )}
          <TabsTrigger
            value="comisiones"
            className={TAB}
          >
            <Percent className="h-3.5 w-3.5" strokeWidth={1.75} /> Comisiones
          </TabsTrigger>
        </TabsList>

        <TabsContent value="resumen" className="mt-6">
          {errorResumen ? (
            <EstadoError error={errorResumen} onRetry={() => recargarResumen()} />
          ) : cargandoResumen || !resumen ? (
            <Skeleton className="h-64 w-full" />
          ) : resumen.totales.facturas === 0 ? (
            <Vacio puedeGestionar={puedeGestionar} onImportar={() => setImportando(true)} />
          ) : (
            <ResumenEjecutivo resumen={resumen} />
          )}
        </TabsContent>

        <TabsContent value="edades" className="mt-6">
          {errorResumen ? (
            <EstadoError error={errorResumen} onRetry={() => recargarResumen()} />
          ) : cargandoResumen || !resumen ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <MatrizEdades resumen={resumen} />
          )}
        </TabsContent>

        <TabsContent value="facturas" className="mt-6">
          {errorFacturas ? (
            <EstadoError error={errorFacturas} onRetry={() => recargarFacturas()} />
          ) : cargandoFacturas ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <div className="space-y-4">
            <CarteraPorComercial facturas={facturas} seleccionado={comercialId} onSeleccionar={setComercialId} />
            <TablaFacturas
              facturas={
                comercialId
                  ? facturas.filter((f) => (f.comercial_id ?? SIN_COMERCIAL) === comercialId)
                  : facturas
              }
              onAbonar={setAbonando}
              puedeAbonar={puedeAbonar}
            />
            </div>
          )}
        </TabsContent>

        {/* La bandeja vive dentro de Cartera y no como pantalla aparte porque
            necesita las facturas para empatar cada comprobante contra un saldo. */}
        <TabsContent value="soportes" className="mt-6">
          <BandejaSoportes facturas={facturas} />
        </TabsContent>

        {/* F1.5.2 · facturas electrónicas que llegan al buzón */}
        <TabsContent value="facturas-correo" className="mt-6">
          <BandejaFacturasCorreo emisoras={emisoras} />
        </TabsContent>

        {/* F1.6 · cobranza por correo (modo borrador por defecto) */}
        {puedeCobrar && (
          <TabsContent value="cobranza" className="mt-6">
            <BandejaCobranza />
          </TabsContent>
        )}

        {/* Retenciones que hicieron los clientes, por cliente y con sus certificados (2026-12-06) */}
        {puedeGestionar && (
          <TabsContent value="retenciones" className="mt-6">
            <RetencionesPanel emisoraId={emisoraId} />
          </TabsContent>
        )}

        {/* B1 · pagos de más, anticipos sin factura y consignaciones por identificar */}
        {puedeGestionar && (
          <TabsContent value="saldos" className="mt-6">
            <RecaudosPanel emisoras={emisoras} />
          </TabsContent>
        )}

        {/* F1.6.5 · comisiones (el comercial ve las suyas) */}
        <TabsContent value="comisiones" className="mt-6">
          <ComisionesPanel />
        </TabsContent>
      </Tabs>

      <AbonoDialog factura={abonando} onClose={() => setAbonando(null)} />
      <PagoVariasFacturasDialog abierto={pagoVarias} facturas={facturas} onClose={() => setPagoVarias(false)} />
      <FacturaDialog
        abierto={creando}
        onClose={() => {
          setCreando(false);
          if (eventoARegistrar) {
            const p = new URLSearchParams(params);
            p.delete("registrar");
            setParams(p, { replace: true });
          }
        }}
        emisoras={emisoras}
        eventoInicial={eventoARegistrar}
      />
      <ImportarCarteraDialog
        abierto={importando}
        onClose={() => setImportando(false)}
        emisoras={emisoras}
      />
    </div>
  );
}

function Vacio({
  puedeGestionar,
  onImportar,
}: {
  puedeGestionar: boolean;
  onImportar: () => void;
}) {
  return (
    <div className="py-16 text-center">
      <p className="font-serif text-xl">Todavía no hay facturas cargadas</p>
      <p className="mx-auto mt-3 max-w-[52ch] text-muted-foreground">
        Si ya llevan la cartera en Excel, súbanla tal como está: se lee la hoja de detalle y
        quedan todas las facturas con su cliente y su saldo.
      </p>
      {puedeGestionar && (
        <Button className="mt-6" onClick={onImportar}>
          <Upload className="mr-2 h-4 w-4" />
          Importar desde Excel
        </Button>
      )}
    </div>
  );
}
