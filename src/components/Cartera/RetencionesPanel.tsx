import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Download, FileCheck2, Upload } from "lucide-react";
import { endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths } from "date-fns";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { EstadoError } from "@/components/EstadoError";
import {
  adjuntarCertificado,
  retencionesPeriodo,
  urlCertificado,
  type RetencionCliente,
  type TipoRetencion,
} from "@/integrations/supabase/apiCartera";
import { mensajeError } from "@/lib/errores";
import { formatCOP, formatFecha } from "@/lib/formato";
import { cn } from "@/lib/utils";

const TIPOS: { tipo: TipoRetencion; label: string }[] = [
  { tipo: "retefuente", label: "ReteFuente" },
  { tipo: "reteica", label: "ReteICA" },
  { tipo: "reteiva", label: "ReteIVA" },
];
const LABEL: Record<TipoRetencion, string> = { retefuente: "ReteFuente", reteica: "ReteICA", reteiva: "ReteIVA" };
const iso = (d: Date) => format(d, "yyyy-MM-dd");
const pct = (n: number | null) => (n == null ? "—" : `${n.toLocaleString("es-CO", { maximumFractionDigits: 3 })} %`);

const PERIODOS = [
  { id: "mes", label: "Este mes", rango: () => [iso(startOfMonth(new Date())), iso(endOfMonth(new Date()))] },
  { id: "anterior", label: "Mes anterior", rango: () => [iso(startOfMonth(subMonths(new Date(), 1))), iso(endOfMonth(subMonths(new Date(), 1)))] },
  { id: "anio", label: "Este año", rango: () => [iso(startOfYear(new Date())), iso(endOfYear(new Date()))] },
  { id: "anio_anterior", label: "Año anterior", rango: () => [iso(startOfYear(subMonths(startOfYear(new Date()), 1))), iso(endOfYear(subMonths(startOfYear(new Date()), 1)))] },
] as const;

interface Grupo {
  clienteId: string;
  cliente: string;
  documento: string | null;
  filas: RetencionCliente[];
  porTipo: Record<TipoRetencion, number>;
  total: number;
  sinCertificado: number;
}

/**
 * Retenciones que hicieron los clientes (2026-12-06): por cliente y por impuesto, con base y tarifa,
 * y qué certificados faltan. Es lo que finanzas cruza con ContaPyme (cuentas 1355) y con la
 * declaración; los certificados se piden y se adjuntan aquí, uno para varias retenciones.
 */
export function RetencionesPanel({ emisoraId }: { emisoraId: string | null }) {
  const qc = useQueryClient();
  const [rango, setRango] = useState<[string, string]>(() => PERIODOS[0].rango() as [string, string]);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [soloFaltantes, setSoloFaltantes] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const archivo = useRef<HTMLInputElement>(null);
  const [clienteSubida, setClienteSubida] = useState<string | null>(null);

  const { data = [], isLoading, error, refetch } = useQuery({
    queryKey: ["retenciones-periodo", rango[0], rango[1], emisoraId],
    queryFn: () => retencionesPeriodo(rango[0], rango[1], emisoraId),
  });

  const grupos = useMemo(() => {
    const m = new Map<string, Grupo>();
    for (const r of data) {
      const g =
        m.get(r.cliente_id) ??
        { clienteId: r.cliente_id, cliente: r.cliente, documento: r.cliente_documento, filas: [], porTipo: { retefuente: 0, reteica: 0, reteiva: 0 }, total: 0, sinCertificado: 0 };
      g.filas.push(r);
      g.porTipo[r.tipo] += r.monto;
      g.total += r.monto;
      if (!r.certificado_path) g.sinCertificado += 1;
      m.set(r.cliente_id, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [data]);

  const totales = useMemo(() => {
    const t = { retefuente: 0, reteica: 0, reteiva: 0, total: 0, sinCert: 0, clientesSinCert: 0 };
    for (const g of grupos) {
      for (const x of TIPOS) t[x.tipo] += g.porTipo[x.tipo];
      t.total += g.total;
      t.sinCert += g.sinCertificado;
      if (g.sinCertificado > 0) t.clientesSinCert += 1;
    }
    return t;
  }, [grupos]);

  const subir = useMutation({
    mutationFn: ({ ids, file, cliente }: { ids: string[]; file: File; cliente: string }) => adjuntarCertificado(ids, file, cliente),
    onSuccess: (n) => {
      toast.success(`Certificado adjuntado a ${n} ${n === 1 ? "retención" : "retenciones"}`);
      setSel(new Set());
      qc.invalidateQueries({ queryKey: ["retenciones-periodo"] });
    },
    onError: (e) => toast.error("No se pudo adjuntar", { description: mensajeError(e) }),
  });

  const pedirArchivo = (clienteId: string) => {
    setClienteSubida(clienteId);
    archivo.current?.click();
  };

  const exportar = () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        grupos.map((g) => ({
          Cliente: g.cliente,
          "NIT / cédula": g.documento ?? "",
          ReteFuente: Math.round(g.porTipo.retefuente),
          ReteICA: Math.round(g.porTipo.reteica),
          ReteIVA: Math.round(g.porTipo.reteiva),
          Total: Math.round(g.total),
          "Sin certificado": g.sinCertificado,
        }))
      ),
      "Por cliente"
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.map((r) => ({
          Fecha: r.fecha,
          Empresa: r.emisora,
          Cliente: r.cliente,
          "NIT / cédula": r.cliente_documento ?? "",
          Factura: r.factura,
          Impuesto: LABEL[r.tipo],
          Base: r.base == null ? "" : Math.round(r.base),
          "Tarifa %": r.tarifa ?? "",
          Valor: Math.round(r.monto),
          Certificado: r.certificado_path ? "Sí" : "Falta",
        }))
      ),
      "Detalle"
    );
    XLSX.writeFile(wb, `retenciones-${rango[0]}-a-${rango[1]}.xlsx`);
  };

  const visibles = soloFaltantes ? grupos.filter((g) => g.sinCertificado > 0) : grupos;

  return (
    <div className="space-y-4">
      <input
        ref={archivo}
        type="file"
        accept="application/pdf,image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || !clienteSubida) return;
          const g = grupos.find((x) => x.clienteId === clienteSubida);
          const elegidas = g?.filas.filter((f) => sel.has(f.id)).map((f) => f.id) ?? [];
          const ids = elegidas.length > 0 ? elegidas : (g?.filas.filter((f) => !f.certificado_path).map((f) => f.id) ?? []);
          if (ids.length === 0) return toast.info("Este cliente ya tiene certificado en todas sus retenciones del período.");
          subir.mutate({ ids, file, cliente: clienteSubida });
        }}
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-0.5 rounded-md border border-border p-0.5" role="group" aria-label="Período">
            {PERIODOS.map((p) => {
              const r = p.rango();
              const activo = r[0] === rango[0] && r[1] === rango[1];
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => setRango(r as [string, string])}
                  className={cn("h-8 whitespace-nowrap rounded-sm px-3 text-[13px]", activo ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Label htmlFor="ret-desde" className="font-normal">Desde</Label>
            <input id="ret-desde" type="date" value={rango[0]} onChange={(e) => setRango([e.target.value, rango[1]])} className="h-9 rounded-md border border-input bg-background px-2 text-[13px] text-foreground" />
            <Label htmlFor="ret-hasta" className="font-normal">hasta</Label>
            <input id="ret-hasta" type="date" value={rango[1]} onChange={(e) => setRango([rango[0], e.target.value])} className="h-9 rounded-md border border-input bg-background px-2 text-[13px] text-foreground" />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-[13px]">
            <Checkbox checked={soloFaltantes} onCheckedChange={(v) => setSoloFaltantes(v === true)} />
            Solo los que deben certificado
          </label>
          <Button size="sm" variant="outline" onClick={exportar} disabled={data.length === 0}>
            <Download className="mr-1.5 h-4 w-4" /> Excel
          </Button>
        </div>
      </div>

      {error ? (
        <EstadoError error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : data.length === 0 ? (
        <p className="rounded-md border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          No hay retenciones registradas en el período. Se registran al anotar el pago de una factura: lo que llegó al banco y lo que retuvo el cliente.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ["ReteFuente", formatCOP(totales.retefuente)],
              ["ReteICA", formatCOP(totales.reteica)],
              ["ReteIVA", formatCOP(totales.reteiva)],
              ["Total retenido", formatCOP(totales.total)],
              ["Certificados por pedir", `${totales.clientesSinCert} ${totales.clientesSinCert === 1 ? "cliente" : "clientes"}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-md border border-border px-3 py-2">
                <p className="text-[12px] text-muted-foreground">{k}</p>
                <p className="text-base font-semibold tabular-nums">{v}</p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Cliente</th>
                  {TIPOS.map((t) => (
                    <th key={t.tipo} className="px-3 py-2 text-right font-medium">{t.label}</th>
                  ))}
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                  <th className="px-3 py-2 font-medium">Certificado</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((g) => {
                  const open = abierto === g.clienteId;
                  return (
                    <FilaCliente
                      key={g.clienteId}
                      g={g}
                      open={open}
                      onToggle={() => setAbierto(open ? null : g.clienteId)}
                      sel={sel}
                      onSel={(id, v) => {
                        const n = new Set(sel);
                        if (v) n.add(id);
                        else n.delete(id);
                        setSel(n);
                      }}
                      onSubir={() => pedirArchivo(g.clienteId)}
                      subiendo={subir.isPending && clienteSubida === g.clienteId}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[12px] text-muted-foreground">
            Por fecha del pago. La base es el subtotal de la factura (el IVA para ReteIVA); si la factura no lo tiene, la tarifa queda en blanco.
            Al subir un certificado sin marcar filas, se adjunta a todas las retenciones del cliente que no lo tienen.
          </p>
        </>
      )}
    </div>
  );
}

function FilaCliente({
  g,
  open,
  onToggle,
  sel,
  onSel,
  onSubir,
  subiendo,
}: {
  g: Grupo;
  open: boolean;
  onToggle: () => void;
  sel: Set<string>;
  onSel: (id: string, v: boolean) => void;
  onSubir: () => void;
  subiendo: boolean;
}) {
  return (
    <>
      <tr className="border-b border-border last:border-0">
        <td className="px-3 py-2">
          <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-center gap-1.5 text-left font-medium">
            <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", !open && "-rotate-90")} />
            <span>
              {g.cliente}
              {g.documento && <span className="ml-1.5 text-[12px] font-normal text-muted-foreground">{g.documento}</span>}
            </span>
          </button>
        </td>
        {TIPOS.map((t) => (
          <td key={t.tipo} className="px-3 py-2 text-right tabular-nums">{g.porTipo[t.tipo] ? formatCOP(g.porTipo[t.tipo]) : "—"}</td>
        ))}
        <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatCOP(g.total)}</td>
        <td className="px-3 py-2">
          <div className="flex items-center gap-2">
            {g.sinCertificado === 0 ? (
              <span className="flex items-center gap-1 text-[12px] text-muted-foreground"><FileCheck2 className="h-3.5 w-3.5" /> Completo</span>
            ) : (
              <span className="text-[12px] text-warning">Faltan {g.sinCertificado}</span>
            )}
            <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onSubir} disabled={subiendo}>
              <Upload className="mr-1 h-3.5 w-3.5" /> Subir
            </Button>
          </div>
        </td>
      </tr>
      {open &&
        g.filas.map((r) => (
          <tr key={r.id} className="border-b border-border bg-muted/30 text-[13px]">
            <td className="py-1.5 pl-9 pr-3">
              <label className="flex items-center gap-2">
                <Checkbox checked={sel.has(r.id)} onCheckedChange={(v) => onSel(r.id, v === true)} aria-label={`Elegir ${LABEL[r.tipo]} de ${r.factura}`} />
                {formatFecha(r.fecha)} · {r.factura} · {LABEL[r.tipo]}
                <span className="text-muted-foreground">{r.base != null ? ` sobre ${formatCOP(r.base)} (${pct(r.tarifa)})` : " · sin base"}</span>
              </label>
            </td>
            <td colSpan={3} />
            <td className="px-3 py-1.5 text-right tabular-nums">{formatCOP(r.monto)}</td>
            <td className="px-3 py-1.5">
              {r.certificado_path ? (
                <button
                  type="button"
                  className="text-[12px] underline underline-offset-2"
                  onClick={async () => {
                    const url = await urlCertificado(r.certificado_path!);
                    if (url) window.open(url, "_blank", "noopener");
                  }}
                >
                  ver
                </button>
              ) : (
                <span className="text-[12px] text-muted-foreground">falta</span>
              )}
            </td>
          </tr>
        ))}
    </>
  );
}
