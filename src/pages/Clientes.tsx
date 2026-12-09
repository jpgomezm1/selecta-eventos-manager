import { ErrorCampo } from "@/components/ErrorCampo";
import { CondicionesPagoFields } from "@/components/Clientes/CondicionesPagoFields";
import { CONDICIONES_VACIAS, condicionesAPayload, condicionesDesdeCliente, type CondicionesPago } from "@/lib/condicionesPago";
import { confirmar } from "@/lib/confirmar";
import { useState, useEffect, useMemo, useCallback } from "react";
import { Search, Edit, Trash2, UserCircle, UserPlus, ChevronLeft, ChevronRight, Phone, Mail, Building2, User, Plus, IdCard, Briefcase, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  listClientes, createCliente, updateCliente, deleteCliente,
  listContactos, createContacto, updateContacto, deleteContacto,
} from "@/integrations/supabase/apiClientes";
import type { Cliente, ClienteInsert, ContactoCliente, ContactoClienteInsert } from "@/integrations/supabase/apiClientes";
import { PageHeader } from "@/components/Layout/PageHeader";
import { useCan } from "@/hooks/useCan";

const ITEMS_PER_PAGE = 10;

const emptyForm: ClienteInsert & { tipo: 'persona_natural' | 'empresa' } = {
  nombre: "",
  telefono: "",
  correo: "",
  empresa: "",
  nit: "",
  notas: "",
  tipo: "persona_natural",
  cedula: "",
  direccion: "",
  ciudad: "",
};

export default function ClientesPage() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterTipo, setFilterTipo] = useState<string>("all");
  const [selectedCliente, setSelectedCliente] = useState<Cliente | null>(null);
  // F0.5.3 · condiciones de pago
  const [condiciones, setCondiciones] = useState<CondicionesPago>(CONDICIONES_VACIAS);
  const [errorNombre, setErrorNombre] = useState<string | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<typeof emptyForm>(emptyForm);
  const { toast } = useToast();
  const can = useCan();
  const puedeGestionar = can(["admin", "comercial"]);
  // Editar: lo mismo que deja la base (política "editar"); gerencia solo mira.
  const puedeEditar = can(["admin", "comercial", "finanzas"]);

  // Contactos state
  const [contactos, setContactos] = useState<ContactoCliente[]>([]);
  const [loadingContactos, setLoadingContactos] = useState(false);
  const [contactoForm, setContactoForm] = useState({ nombre: "", cargo: "", telefono: "", correo: "" });
  const [editingContacto, setEditingContacto] = useState<ContactoCliente | null>(null);
  const [showContactoForm, setShowContactoForm] = useState(false);

  const filteredClientes = useMemo(() => {
    let filtered = clientes;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(
        (c) =>
          c.nombre.toLowerCase().includes(term) ||
          c.empresa?.toLowerCase().includes(term) ||
          c.correo?.toLowerCase().includes(term) ||
          c.cedula?.toLowerCase().includes(term) ||
          c.nit?.toLowerCase().includes(term)
      );
    }
    if (filterTipo !== "all") {
      filtered = filtered.filter((c) => c.tipo === filterTipo);
    }
    return filtered;
  }, [clientes, searchTerm, filterTipo]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterTipo]);

  const fetchClientes = useCallback(async () => {
    try {
      const data = await listClientes();
      setClientes(data);
    } catch (error) {
      toast({
        title: "Error",
        description: (error as Error)?.message || "Error al cargar clientes",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchClientes();
  }, [fetchClientes]);

  const openCreate = () => {
    setSelectedCliente(null);
    setForm(emptyForm);
    setCondiciones(CONDICIONES_VACIAS);
    setContactos([]);
    setIsDialogOpen(true);
  };

  const openEdit = async (cliente: Cliente) => {
    setSelectedCliente(cliente);
    setForm({
      nombre: cliente.nombre,
      telefono: cliente.telefono || "",
      correo: cliente.correo || "",
      empresa: cliente.empresa || "",
      nit: cliente.nit || "",
      notas: cliente.notas || "",
      tipo: cliente.tipo || "persona_natural",
      cedula: cliente.cedula || "",
      direccion: cliente.direccion || "",
      ciudad: cliente.ciudad || "",
    });
    setCondiciones(condicionesDesdeCliente(cliente as unknown as Record<string, unknown>));
    setIsDialogOpen(true);

    // Load contactos for empresa
    if (cliente.tipo === 'empresa') {
      setLoadingContactos(true);
      try {
        const data = await listContactos(cliente.id);
        setContactos(data);
      } catch (err) {
        setContactos([]);
        toast({
          title: "No se pudieron cargar los contactos",
          description: err?.message ?? "Error al consultar contactos de la empresa.",
          variant: "destructive",
        });
      } finally {
        setLoadingContactos(false);
      }
    } else {
      setContactos([]);
    }
  };

  const handleSave = async () => {
    if (!form.nombre.trim()) {
      setErrorNombre("Escribe el nombre del cliente.");
      document.getElementById("campo-nombre-cliente")?.focus();
      return;
    }
    setSaving(true);
    try {
      const payload: ClienteInsert = {
        nombre: form.nombre.trim(),
        tipo: form.tipo,
        telefono: form.telefono?.trim() || null,
        correo: form.correo?.trim() || null,
        notas: form.notas?.trim() || null,
        direccion: form.direccion?.trim() || null,
        ciudad: form.ciudad?.trim() || null,
        ...condicionesAPayload(condiciones),
      };

      if (form.tipo === 'persona_natural') {
        payload.cedula = form.cedula?.trim() || null;
        payload.empresa = null;
        payload.nit = null;
      } else {
        payload.empresa = form.nombre.trim();
        payload.nit = form.nit?.trim() || null;
        payload.cedula = null;
      }

      if (selectedCliente) {
        await updateCliente(selectedCliente.id, payload);
        toast({ title: "Cliente actualizado", description: "Los datos se guardaron correctamente" });
      } else {
        await createCliente(payload);
        toast({ title: "Cliente creado", description: `"${payload.nombre}" fue agregado exitosamente` });
      }
      setIsDialogOpen(false);
      setSelectedCliente(null);
      setContactos([]);
      setShowContactoForm(false);
      setEditingContacto(null);
      fetchClientes();
    } catch (error) {
      toast({ title: "Error", description: error?.message || "Error al guardar cliente", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCliente(id);
      toast({ title: "Cliente eliminado", description: "El cliente fue eliminado exitosamente" });
      fetchClientes();
    } catch (error) {
      const msg = error?.message?.includes("violates foreign key")
        ? "No se puede eliminar: este cliente tiene cotizaciones o eventos asociados."
        : error?.message || "Error al eliminar cliente";
      toast({ title: "Error", description: msg, variant: "destructive" });
    }
  };

  // Contactos handlers
  const handleSaveContacto = async () => {
    if (!contactoForm.nombre.trim() || !selectedCliente) return;
    try {
      if (editingContacto) {
        const updated = await updateContacto(editingContacto.id, {
          nombre: contactoForm.nombre.trim(),
          cargo: contactoForm.cargo.trim() || null,
          telefono: contactoForm.telefono.trim() || null,
          correo: contactoForm.correo.trim() || null,
        });
        setContactos((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        toast({ title: "Contacto actualizado" });
      } else {
        const created = await createContacto({
          cliente_id: selectedCliente.id,
          nombre: contactoForm.nombre.trim(),
          cargo: contactoForm.cargo.trim() || null,
          telefono: contactoForm.telefono.trim() || null,
          correo: contactoForm.correo.trim() || null,
        });
        setContactos((prev) => [...prev, created]);
        toast({ title: "Contacto creado" });
      }
      setContactoForm({ nombre: "", cargo: "", telefono: "", correo: "" });
      setEditingContacto(null);
      setShowContactoForm(false);
    } catch (err) {
      toast({ title: "Error", description: err?.message || "Error al guardar contacto", variant: "destructive" });
    }
  };

  const handleDeleteContacto = async (contacto: ContactoCliente) => {
    if (!(await confirmar({ title: `¿Eliminar el contacto "${contacto.nombre}"?`, destructive: true }))) return;
    try {
      await deleteContacto(contacto.id);
      setContactos((prev) => prev.filter((c) => c.id !== contacto.id));
      toast({ title: "Contacto eliminado" });
    } catch (err) {
      toast({ title: "Error", description: err?.message || "Error al eliminar", variant: "destructive" });
    }
  };

  const handleTogglePrincipal = async (contacto: ContactoCliente) => {
    try {
      // Desmarcar en paralelo cualquier otro principal antes de setear el nuevo
      const otrosPrincipales = contactos.filter((c) => c.es_principal && c.id !== contacto.id);
      await Promise.all(otrosPrincipales.map((c) => updateContacto(c.id, { es_principal: false })));
      const updated = await updateContacto(contacto.id, { es_principal: !contacto.es_principal });
      setContactos((prev) =>
        prev.map((c) =>
          c.id === updated.id ? updated : { ...c, es_principal: false }
        )
      );
    } catch (err) {
      toast({ title: "Error", description: err?.message, variant: "destructive" });
    }
  };

  const totalClientes = clientes.length;
  const totalPages = Math.ceil(filteredClientes.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const paginatedClientes = filteredClientes.slice(startIndex, endIndex);

  const goToPage = (page: number) => {
    setCurrentPage(Math.max(1, Math.min(page, totalPages)));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-muted/70 animate-pulse" />
          <p className="text-sm text-muted-foreground">Cargando clientes...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description={`${totalClientes} ${totalClientes === 1 ? "cliente registrado" : "clientes registrados"} · personas y empresas con sus contactos`}
        actions={
          puedeGestionar ? (
            <Button size="sm" className="gap-1.5" onClick={openCreate}>
              <UserPlus className="h-4 w-4" strokeWidth={1.75} />
              Agregar
            </Button>
          ) : null
        }
      />

      {/* Filtros: una sola barra compacta */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por nombre, empresa, cédula o correo…"
            aria-label="Buscar cliente"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-9 pl-9"
          />
        </div>
        <Select value={filterTipo} onValueChange={setFilterTipo}>
          <SelectTrigger className="h-9 w-auto min-w-[140px] sm:w-48" aria-label="Tipo">
            <SelectValue placeholder="Todos los tipos" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los tipos</SelectItem>
            <SelectItem value="persona_natural">Persona Natural</SelectItem>
            <SelectItem value="empresa">Empresa</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {filteredClientes.length === 0 ? (
        <div className="flex flex-col items-center justify-center border-y border-border px-4 py-12 text-center">
          <UserCircle className="mb-3 h-8 w-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="font-medium text-foreground">
            {clientes.length === 0 ? "No hay clientes registrados" : "Sin resultados"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {clientes.length === 0
              ? "Agrega el primer cliente para comenzar"
              : "Intenta con otros criterios de búsqueda"
            }
          </p>
        </div>
      ) : (
        <div>
          {/* Encabezado de columnas (solo PC) */}
          <div className="hidden grid-cols-[minmax(0,1.4fr)_90px_minmax(0,1fr)_130px_minmax(0,1.2fr)_80px] items-center gap-4 border-b border-border px-2 pb-2 text-[12px] text-muted-foreground md:grid">
            <span>Nombre</span>
            <span>Tipo</span>
            <span>Identificación</span>
            <span>Teléfono</span>
            <span>Correo</span>
            <span />
          </div>

          <ul>
            {paginatedClientes.map((cliente) => {
              const identificacion =
                cliente.tipo === 'empresa'
                  ? (cliente.nit ? `NIT ${cliente.nit}` : null)
                  : (cliente.cedula ? `CC ${cliente.cedula}` : null);
              return (
                <li
                  key={cliente.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir ${cliente.nombre}`}
                  onClick={() => openEdit(cliente)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && e.target === e.currentTarget) openEdit(cliente);
                  }}
                  className="group flex cursor-pointer items-center gap-3 border-b border-border px-2 py-2.5 transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none md:grid md:grid-cols-[minmax(0,1.4fr)_90px_minmax(0,1fr)_130px_minmax(0,1.2fr)_80px] md:gap-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      {cliente.tipo === 'empresa' ? (
                        <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : (
                        <span className="text-[10.5px] font-medium">
                          {cliente.nombre.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-foreground">{cliente.nombre}</p>
                      {/* Celular: lo clave debajo del nombre */}
                      <p className="truncate text-[12px] text-muted-foreground md:hidden">
                        {[cliente.tipo === 'empresa' ? 'Empresa' : 'Persona', cliente.telefono, cliente.correo]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                  <span className="hidden text-[13px] text-muted-foreground md:block">
                    {cliente.tipo === 'empresa' ? 'Empresa' : 'Persona'}
                  </span>
                  <span className="hidden truncate text-[13px] tabular-nums text-muted-foreground md:block">{identificacion ?? "—"}</span>
                  <span className="hidden truncate text-[13px] tabular-nums text-muted-foreground md:block">{cliente.telefono || "—"}</span>
                  <span className="hidden truncate text-[13px] text-muted-foreground md:block">{cliente.correo || "—"}</span>
                  {/* Las acciones no abren el cliente: se corta la propagación (también la del diálogo, que burbujea por React). */}
                  <div
                    className="flex shrink-0 items-center justify-end gap-0.5 transition-opacity md:opacity-0 md:focus-within:opacity-100 md:group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    {puedeEditar && <Button aria-label="Editar"
                      variant="ghost"
                      size="sm"
                      onClick={() => openEdit(cliente)}
                      className="hidden h-8 w-8 p-0 md:inline-flex"
                    >
                      <Edit className="h-4 w-4 text-muted-foreground" />
                    </Button>}
                    {puedeGestionar && <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button aria-label="Eliminar" variant="ghost" size="sm" className="h-8 w-8 p-0">
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Eliminar cliente?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Esta accion no se puede deshacer. Se eliminara permanentemente
                            a <span className="font-medium">{cliente.nombre}</span> del sistema.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => handleDelete(cliente.id)}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Eliminar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>}
                  </div>
                </li>
              );
            })}
          </ul>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs tabular-nums text-muted-foreground">
                {startIndex + 1}–{Math.min(endIndex, filteredClientes.length)} de {filteredClientes.length}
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
                  .filter((page) => {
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

      {/* Dialog crear/editar */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => {
        setIsDialogOpen(open);
        if (!open) {
          setShowContactoForm(false);
          setEditingContacto(null);
        }
      }}>
        <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{selectedCliente ? (puedeEditar ? "Editar Cliente" : "Cliente") : "Nuevo Cliente"}</DialogTitle>
            <DialogDescription>
              {selectedCliente
                ? (puedeEditar ? "Modifica los datos del cliente" : "Solo lectura: tu rol no edita clientes.")
                : "Ingresa la informacion del nuevo cliente"
              }
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {/* Toggle tipo */}
            <div className="flex rounded-md border border-border overflow-hidden">
              <button
                type="button"
                className={cn(
                  "flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors",
                  form.tipo === 'persona_natural'
                    ? "bg-primary text-primary-foreground"
                    : "bg-card text-muted-foreground hover:bg-muted/40"
                )}
                onClick={() => setForm((p) => ({ ...p, tipo: 'persona_natural' }))}
              >
                <User className="h-4 w-4" strokeWidth={1.75} />
                Persona Natural
              </button>
              <button
                type="button"
                className={cn(
                  "flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-medium transition-colors",
                  form.tipo === 'empresa'
                    ? "bg-primary text-primary-foreground"
                    : "bg-card text-muted-foreground hover:bg-muted/40"
                )}
                onClick={() => setForm((p) => ({ ...p, tipo: 'empresa' }))}
              >
                <Building2 className="h-4 w-4" strokeWidth={1.75} />
                Empresa
              </button>
            </div>

            <div className="space-y-2">
              <label htmlFor="campo-nombre-cliente" className="text-sm font-medium">
                {form.tipo === 'empresa' ? 'Nombre de la empresa *' : 'Nombre *'}
              </label>
              <Input
                id="campo-nombre-cliente"
                placeholder={form.tipo === 'empresa' ? "Nombre de la empresa" : "Nombre del cliente"}
                value={form.nombre}
                onChange={(e) => {
                  setForm((p) => ({ ...p, nombre: e.target.value }));
                  setErrorNombre(null);
                }}
                aria-invalid={!!errorNombre}
                aria-describedby={errorNombre ? "error-nombre-cliente" : undefined}
                className="h-10"
              />
              <ErrorCampo id="error-nombre-cliente" mensaje={errorNombre} />
            </div>

            {form.tipo === 'persona_natural' ? (
              <>
                <div className="space-y-2">
                  <label className="text-sm font-medium flex items-center gap-1">
                    <IdCard className="h-3 w-3" /> Cédula
                  </label>
                  <Input
                    placeholder="Número de cédula"
                    value={form.cedula || ""}
                    onChange={(e) => setForm((p) => ({ ...p, cedula: e.target.value }))}
                    className="h-10"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium flex items-center gap-1">
                      <Phone className="h-3 w-3" /> Teléfono
                    </label>
                    <Input
                      type="tel" inputMode="tel" placeholder="300 123 4567"
                      value={form.telefono || ""}
                      onChange={(e) => setForm((p) => ({ ...p, telefono: e.target.value }))}
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium flex items-center gap-1">
                      <Mail className="h-3 w-3" /> Correo
                    </label>
                    <Input
                      type="email"
                      placeholder="correo@ejemplo.com"
                      value={form.correo || ""}
                      onChange={(e) => setForm((p) => ({ ...p, correo: e.target.value }))}
                      className="h-10"
                    />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <label className="text-sm font-medium">NIT</label>
                  <Input
                    placeholder="NIT de la empresa"
                    value={form.nit || ""}
                    onChange={(e) => setForm((p) => ({ ...p, nit: e.target.value }))}
                    className="h-10"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium flex items-center gap-1">
                      <Phone className="h-3 w-3" /> Teléfono
                    </label>
                    <Input
                      type="tel" inputMode="tel" placeholder="300 123 4567"
                      value={form.telefono || ""}
                      onChange={(e) => setForm((p) => ({ ...p, telefono: e.target.value }))}
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium flex items-center gap-1">
                      <Mail className="h-3 w-3" /> Correo
                    </label>
                    <Input
                      type="email"
                      placeholder="correo@ejemplo.com"
                      value={form.correo || ""}
                      onChange={(e) => setForm((p) => ({ ...p, correo: e.target.value }))}
                      className="h-10"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Recorrido #7 · para facturar electrónicamente hacen falta dirección y ciudad */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Dirección</label>
                <Input
                  placeholder="Cra. 43A #1-50"
                  value={form.direccion || ""}
                  onChange={(e) => setForm((p) => ({ ...p, direccion: e.target.value }))}
                  className="h-10"
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Ciudad</label>
                <Input
                  placeholder="Medellín"
                  value={form.ciudad || ""}
                  onChange={(e) => setForm((p) => ({ ...p, ciudad: e.target.value }))}
                  className="h-10"
                />
              </div>
            </div>

            <CondicionesPagoFields value={condiciones} onChange={setCondiciones} />

            <div className="space-y-2">
              <label className="text-sm font-medium">Notas</label>
              <Input
                placeholder="Notas adicionales"
                value={form.notas || ""}
                onChange={(e) => setForm((p) => ({ ...p, notas: e.target.value }))}
                className="h-10"
              />
            </div>

            {/* Contactos section for empresas in edit mode */}
            {selectedCliente && form.tipo === 'empresa' && (
              <div className="border-t border-border pt-4 mt-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[15px] font-semibold text-foreground">Contactos</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditingContacto(null);
                      setContactoForm({ nombre: "", cargo: "", telefono: "", correo: "" });
                      setShowContactoForm(true);
                    }}
                  >
                    <Plus className="h-3 w-3 mr-1" />
                    Agregar
                  </Button>
                </div>

                {loadingContactos ? (
                  <p className="text-sm text-muted-foreground">Cargando contactos...</p>
                ) : contactos.length === 0 && !showContactoForm ? (
                  <p className="text-sm text-muted-foreground">No hay contactos registrados</p>
                ) : (
                  <div className="divide-y divide-border border-y border-border">
                    {contactos.map((c) => (
                      <div key={c.id} className="flex items-center justify-between px-1 py-2.5">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm text-foreground">{c.nombre}</span>
                            {c.es_principal && (
                              <span className="text-[11.5px] text-warning">Principal</span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground flex flex-wrap gap-2 mt-0.5">
                            {c.cargo && <span>{c.cargo}</span>}
                            {c.telefono && <span>{c.telefono}</span>}
                            {c.correo && <span>{c.correo}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 ml-2 shrink-0">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => handleTogglePrincipal(c)}
                            title={c.es_principal ? "Quitar como principal" : "Marcar como principal"}
                          >
                            <Star className={cn("h-3.5 w-3.5", c.es_principal ? "text-warning fill-warning" : "text-muted-foreground/60")} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => {
                              setEditingContacto(c);
                              setContactoForm({
                                nombre: c.nombre,
                                cargo: c.cargo || "",
                                telefono: c.telefono || "",
                                correo: c.correo || "",
                              });
                              setShowContactoForm(true);
                            }}
                          >
                            <Edit className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                          <Button aria-label="Eliminar"
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0"
                            onClick={() => handleDeleteContacto(c)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline contacto form */}
                {showContactoForm && (
                  <div className="mt-3 space-y-3 border-l-2 border-primary py-1 pl-4">
                    <div className="space-y-2">
                      <Input
                        placeholder="Nombre del contacto *"
                        value={contactoForm.nombre}
                        onChange={(e) => setContactoForm((p) => ({ ...p, nombre: e.target.value }))}
                        className="h-9 bg-white"
                      />
                    </div>
                    <Input
                      placeholder="Cargo"
                      value={contactoForm.cargo}
                      onChange={(e) => setContactoForm((p) => ({ ...p, cargo: e.target.value }))}
                      className="h-9 bg-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        type="tel" inputMode="tel" placeholder="Teléfono"
                        value={contactoForm.telefono}
                        onChange={(e) => setContactoForm((p) => ({ ...p, telefono: e.target.value }))}
                        className="h-9 bg-white"
                      />
                      <Input
                        placeholder="Correo"
                        value={contactoForm.correo}
                        onChange={(e) => setContactoForm((p) => ({ ...p, correo: e.target.value }))}
                        className="h-9 bg-white"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setShowContactoForm(false);
                          setEditingContacto(null);
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleSaveContacto}
                        disabled={!contactoForm.nombre.trim()}
                      >
                        {editingContacto ? "Guardar" : "Crear"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              Cancelar
            </Button>
            {(puedeEditar || !selectedCliente) && <Button onClick={handleSave} disabled={saving}>
              {saving ? "Guardando..." : selectedCliente ? "Guardar Cambios" : "Crear Cliente"}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
