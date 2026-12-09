import { ACCESO } from "@/types/roles";
import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Edit, Users, UserPlus, Upload, ChevronLeft, ChevronRight, Percent } from "lucide-react";
import { RecargosFestivosDialog } from "@/components/Personal/RecargosFestivosDialog";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MasAcciones } from "@/components/Layout/MasAcciones";
import { formatCOP } from "@/lib/formato";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PersonalForm } from "@/components/Forms/PersonalForm";
import { CargaMasivaPersonal } from "@/components/Forms/CargaMasivaPersonal";
import { EliminarPersonalDialog } from "@/components/Personal/EliminarPersonalDialog";
import { useToast } from "@/hooks/use-toast";
import { PageHeader } from "@/components/Layout/PageHeader";
import { useCan } from "@/hooks/useCan";
import { Personal, ROLES_PERSONAL } from "@/types/database";

const ITEMS_PER_PAGE = 10;

export default function PersonalPage() {
  const navigate = useNavigate();
  const [personal, setPersonal] = useState<Personal[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterRole, setFilterRole] = useState<string>("all");
  const [selectedPersonal, setSelectedPersonal] = useState<Personal | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isCargaMasivaOpen, setIsCargaMasivaOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const { toast } = useToast();
  const can = useCan();
  const puedeGestionar = can(ACCESO.personalGestionar);
  const [verRecargos, setVerRecargos] = useState(false);

  const filteredPersonal = useMemo(() => {
    let filtered = personal;
    if (searchTerm) {
      filtered = filtered.filter(
        (p) =>
          p.nombre_completo.toLowerCase().includes(searchTerm.toLowerCase()) ||
          p.numero_cedula.includes(searchTerm)
      );
    }
    if (filterRole !== "all") {
      filtered = filtered.filter((p) => p.rol === filterRole);
    }
    return filtered;
  }, [personal, searchTerm, filterRole]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterRole]);

  const fetchPersonal = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("personal")
        .select("*")
        .order("nombre_completo");

      if (error) throw error;
      setPersonal(data as Personal[] || []);
    } catch (error) {
      toast({
        title: "Error",
        description: (error as Error)?.message ?? "Error al cargar el personal",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchPersonal();
  }, [fetchPersonal]);

  const handlePersonalSubmit = () => {
    fetchPersonal();
    setIsDialogOpen(false);
    setSelectedPersonal(null);
  };


  const totalPersonal = personal.length;

  // Pagination
  const totalPages = Math.ceil(filteredPersonal.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const paginatedPersonal = filteredPersonal.slice(startIndex, endIndex);

  const goToPage = (page: number) => {
    setCurrentPage(Math.max(1, Math.min(page, totalPages)));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-muted/70 animate-pulse" />
          <p className="text-sm text-muted-foreground">Cargando personal...</p>
        </div>
      </div>
    );
  }

  const sufijoModalidad = (m: Personal["modalidad_cobro"]) =>
    ({
      por_hora: "/ hora",
      jornada_9h: "/ 9h",
      jornada_10h: "/ 10h",
      jornada_hasta_10h: "/ hasta 10h",
      jornada_nocturna: "/ nocturna",
      por_evento: "/ evento",
    })[m as string] ?? "";

  const abrir = (id: string) => navigate(`/personal/${id}`);

  return (
    <div className="space-y-6">
      {verRecargos && <RecargosFestivosDialog onClose={() => setVerRecargos(false)} puedeEditarReglas={can(["admin"])} />}
      <PageHeader
        title="Personal"
        description={`${totalPersonal} ${totalPersonal === 1 ? "empleado registrado" : "empleados registrados"} · tarifas, modalidades y liquidaciones`}
        actions={
          <>
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              {puedeGestionar && (
                <DialogTrigger asChild>
                  <Button size="sm" className="gap-1.5">
                    <UserPlus className="h-4 w-4" strokeWidth={1.75} />
                    Agregar
                  </Button>
                </DialogTrigger>
              )}
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>
                  {selectedPersonal ? "Editar Personal" : "Agregar Personal"}
                </DialogTitle>
                <DialogDescription>
                  {selectedPersonal
                    ? "Modifica los datos del empleado"
                    : "Ingresa la información del nuevo empleado"
                  }
                </DialogDescription>
              </DialogHeader>
              <PersonalForm
                personal={selectedPersonal}
                onSubmit={handlePersonalSubmit}
                onCancel={() => {
                  setIsDialogOpen(false);
                  setSelectedPersonal(null);
                }}
              />
            </DialogContent>
          </Dialog>
            {puedeGestionar && (
              <MasAcciones
                acciones={[
                  { label: "Recargos y festivos", icon: Percent, onSelect: () => setVerRecargos(true) },
                  { label: "Importar desde Excel", icon: Upload, onSelect: () => setIsCargaMasivaOpen(true) },
                ]}
              />
            )}
          </>
        }
      />

      {/* Filtros: una sola barra compacta */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 basis-full sm:basis-0 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nombre o cédula…"
            aria-label="Buscar personal"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-9 pl-9"
          />
        </div>
        <Select value={filterRole} onValueChange={setFilterRole}>
          <SelectTrigger className="h-9 w-auto min-w-[140px] sm:w-48" aria-label="Rol">
            <SelectValue placeholder="Todos los roles" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los roles</SelectItem>
            {ROLES_PERSONAL.map((rol) => (
              <SelectItem key={rol} value={rol}>
                {rol}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {filteredPersonal.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-y border-border px-4 py-12 text-center">
          <Users className="mb-3 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="font-medium text-foreground">
            {personal.length === 0 ? "No hay personal registrado" : "Sin resultados"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {personal.length === 0
              ? "Agrega el primer empleado para comenzar"
              : "Intenta con otros criterios de búsqueda"
            }
          </p>
        </div>
      ) : (
        <div>
          {/* Encabezado de columnas (solo PC) */}
          <div className="hidden grid-cols-[minmax(0,1fr)_140px_160px_180px_96px] items-center gap-4 border-b border-border px-2 pb-2 text-[12px] text-muted-foreground md:grid">
            <span>Nombre</span>
            <span>Cédula</span>
            <span>Rol</span>
            <span>Tarifa</span>
            <span />
          </div>

          <ul>
            {paginatedPersonal.map((person) => (
              <li
                key={person.id}
                role="link"
                tabIndex={0}
                onClick={() => abrir(person.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget) abrir(person.id);
                }}
                className="group flex cursor-pointer items-center gap-3 border-b border-border px-2 py-2.5 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none md:grid md:grid-cols-[minmax(0,1fr)_140px_160px_180px_96px] md:gap-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <span className="text-[10.5px] font-medium">
                      {person.nombre_completo.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-foreground">{person.nombre_completo}</p>
                    {/* Celular: rol, cédula y tarifa debajo del nombre */}
                    <p className="truncate text-[12px] text-muted-foreground md:hidden">
                      {person.rol} · {formatCOP(person.tarifa)} {sufijoModalidad(person.modalidad_cobro)}
                    </p>
                  </div>
                </div>
                <span className="hidden text-[13px] tabular-nums text-muted-foreground md:block">{person.numero_cedula}</span>
                <span className="hidden text-[13px] text-muted-foreground md:block">{person.rol}</span>
                <span className="hidden text-[13px] tabular-nums text-foreground md:block">
                  {formatCOP(person.tarifa)}
                  <span className="ml-1 text-[12px] text-muted-foreground">{sufijoModalidad(person.modalidad_cobro)}</span>
                </span>
                {/* Las acciones no abren la ficha: se corta la propagación (también la del diálogo, que burbujea por React). */}
                <div
                  className="flex shrink-0 items-center justify-end gap-0.5 transition-opacity md:opacity-0 md:focus-within:opacity-100 md:group-hover:opacity-100"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <Button aria-label="Editar"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelectedPersonal(person);
                      setIsDialogOpen(true);
                    }}
                    className="h-8 w-8 p-0"
                  >
                    <Edit className="h-4 w-4 text-muted-foreground" />
                  </Button>
                  <EliminarPersonalDialog
                    person={{ id: person.id, nombre_completo: person.nombre_completo }}
                    onDeleted={fetchPersonal}
                  />
                </div>
              </li>
            ))}
          </ul>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs tabular-nums text-muted-foreground">
                {startIndex + 1}–{Math.min(endIndex, filteredPersonal.length)} de {filteredPersonal.length}
              </p>
              <div className="flex items-center gap-1">
                <Button aria-label="Anterior"
                  variant="ghost"
                  size="sm"
                  onClick={() => goToPage(currentPage - 1)}
                  disabled={currentPage === 1}
                  className="h-8 w-8 p-0"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(page => {
                    if (totalPages <= 5) return true;
                    if (page === 1 || page === totalPages) return true;
                    if (page >= currentPage - 1 && page <= currentPage + 1) return true;
                    return false;
                  })
                  .map((page, index, array) => (
                    <span key={page} className="flex items-center">
                      {index > 0 && array[index - 1] !== page - 1 && (
                        <span className="px-1 text-muted-foreground/60">…</span>
                      )}
                      <Button
                        variant={currentPage === page ? "secondary" : "ghost"}
                        size="sm"
                        onClick={() => goToPage(page)}
                        className="h-8 w-8 p-0 tabular-nums text-[12px]"
                      >
                        {page}
                      </Button>
                    </span>
                  ))
                }

                <Button aria-label="Siguiente"
                  variant="ghost"
                  size="sm"
                  onClick={() => goToPage(currentPage + 1)}
                  disabled={currentPage === totalPages}
                  className="h-8 w-8 p-0"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Diálogo de carga masiva */}
      <CargaMasivaPersonal
        isOpen={isCargaMasivaOpen}
        onClose={() => setIsCargaMasivaOpen(false)}
        onSuccess={() => {
          fetchPersonal();
          setIsCargaMasivaOpen(false);
        }}
      />
    </div>
  );
}
