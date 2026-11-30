import { mensajeError } from "@/lib/errores";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Mail, ShieldCheck, Check, AlertCircle, UserPlus, Eye, EyeOff } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { PageHeader } from "@/components/Layout/PageHeader";
import { TableSkeleton } from "@/components/ui/skeletons";
import { ROLE_LABELS, ROLES_ASIGNABLES, type UserRole } from "@/types/roles";
import {
  listUsersWithRoles,
  listPerfiles,
  guardarPerfil,
  type Perfil,
  assignRole,
  revokeRole,
  createUserWithRole,
  type UsuarioConRoles,
} from "@/integrations/supabase/apiUsuarios";

const ROLE_KEYS: UserRole[] = ROLES_ASIGNABLES;
const ROLES_OPERACION: UserRole[] = ["compras", "produccion", "bodega", "logistica", "personal", "conductor", "operaciones", "cocina"];

export default function UsuariosPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [filtro, setFiltro] = useState("");
  const [crearOpen, setCrearOpen] = useState(false);

  const usuariosQuery = useQuery({
    queryKey: ["usuarios"],
    queryFn: listUsersWithRoles,
  });
  const perfilesQuery = useQuery({ queryKey: ["perfiles"], queryFn: listPerfiles });
  const perfilDe = (userId: string) => perfilesQuery.data?.find((p) => p.user_id === userId);
  const [editandoPerfil, setEditandoPerfil] = useState<{ userId: string; email: string } | null>(null);

  const assignMut = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: UserRole }) =>
      assignRole(userId, role),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["usuarios"] }),
    onError: (err: Error) =>
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" }),
  });

  const revokeMut = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: UserRole }) =>
      revokeRole(userId, role),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["usuarios"] }),
    onError: (err: Error) =>
      toast({ title: "Error", description: mensajeError(err), variant: "destructive" }),
  });

  const usuarios = useMemo(() => usuariosQuery.data ?? [], [usuariosQuery.data]);

  const filtrados = useMemo(() => {
    if (!filtro.trim()) return usuarios;
    const term = filtro.toLowerCase();
    return usuarios.filter(
      (u) =>
        u.email.toLowerCase().includes(term) ||
        u.roles.some((r) => ROLE_LABELS[r].toLowerCase().includes(term))
    );
  }, [usuarios, filtro]);

  const totales = useMemo(() => {
    const con = (roles: UserRole[]) => usuarios.filter((u) => u.roles.some((r) => roles.includes(r))).length;
    return {
      admin: con(["admin"]),
      comercial: con(["comercial"]),
      finanzas: con(["finanzas"]),
      operacion: con(ROLES_OPERACION),
    };
  }, [usuarios]);

  const sinRol = useMemo(
    () => usuarios.filter((u) => u.roles.length === 0).length,
    [usuarios]
  );

  function toggleRole(usuario: UsuarioConRoles, role: UserRole) {
    const tiene = usuario.roles.includes(role);
    if (tiene) {
      revokeMut.mutate({ userId: usuario.user_id, role });
    } else {
      assignMut.mutate({ userId: usuario.user_id, role });
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        kicker="Equipo"
        title="Usuarios y permisos"
        description={`${usuarios.length} ${
          usuarios.length === 1 ? "cuenta" : "cuentas"
        } registradas · gestión de roles para acceso por área`}
        actions={
          <Button size="sm" className="gap-2" onClick={() => setCrearOpen(true)}>
            <UserPlus className="h-4 w-4" strokeWidth={1.75} />
            Nuevo usuario
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-6 md:grid-cols-5">
        <Stat kicker="Total" value={usuarios.length} />
        <Stat kicker={ROLE_LABELS.admin} value={totales.admin} />
        <Stat kicker={ROLE_LABELS.comercial} value={totales.comercial} />
        <Stat kicker={ROLE_LABELS.finanzas} value={totales.finanzas} />
        <Stat kicker="Operación" value={totales.operacion} />
      </div>

      {sinRol > 0 && (
        <div className="flex items-start gap-3 rounded-md border border-warning-soft bg-warning-tint px-4 py-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} />
          <div className="text-[13px] leading-relaxed text-warning">
            {sinRol} {sinRol === 1 ? "cuenta no tiene rol asignado" : "cuentas no tienen rol asignado"}.
            No podrán acceder a la app hasta que se les asigne uno.
          </div>
        </div>
      )}

      <Card>
        <div className="flex flex-col gap-3 border-b border-border/70 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar por correo o rol..."
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              className="h-9 pl-9"
            />
          </div>
        </div>

        {usuariosQuery.isLoading ? (
          <div className="p-4">
            <TableSkeleton rows={5} />
          </div>
        ) : usuariosQuery.isError ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <AlertCircle className="mb-3 h-6 w-6 text-destructive" strokeWidth={1.75} />
            <p className="font-serif text-[18px] text-foreground">No se pudo cargar la lista</p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {(usuariosQuery.error as Error).message}
            </p>
          </div>
        ) : filtrados.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <ShieldCheck className="mb-3 h-6 w-6 text-muted-foreground" strokeWidth={1.5} />
            <p className="font-serif text-[18px] text-foreground">
              {usuarios.length === 0 ? "Sin usuarios registrados" : "Sin resultados"}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {usuarios.length === 0
                ? "Cuando alguien cree su cuenta aparecerá acá."
                : "Probá con otros términos de búsqueda."}
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                <TableHead className="font-medium">Correo</TableHead>
                <TableHead className="font-medium">Roles</TableHead>
                <TableHead className="font-medium">Último ingreso</TableHead>
                <TableHead className="w-[140px] text-right font-medium">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrados.map((u) => (
                <TableRow key={u.user_id} className="group">
                  <TableCell>
                    <div className="font-medium text-foreground">{perfilDe(u.user_id)?.nombre ?? u.email}</div>
                    {perfilDe(u.user_id) && <div className="text-[12px] text-muted-foreground">{u.email}</div>}
                    <div className="text-[11.5px] text-muted-foreground tabular-nums">
                      Creada {format(new Date(u.created_at), "d MMM yyyy", { locale: es })}
                    </div>
                  </TableCell>
                  <TableCell>
                    {u.roles.length === 0 ? (
                      <span className="text-[12px] italic text-muted-foreground">Sin rol asignado</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {u.roles.map((r) => (
                          <Badge
                            key={r}
                            variant="outline"
                            className="border-primary/40 bg-primary/5 font-normal text-primary"
                          >
                            {ROLE_LABELS[r]}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">
                    {u.last_sign_in_at
                      ? format(new Date(u.last_sign_in_at), "d MMM yyyy · HH:mm", { locale: es })
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" className="mr-1 h-8" onClick={() => setEditandoPerfil({ userId: u.user_id, email: u.email })}>
                      Perfil
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className="h-8">
                          Cambiar roles
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                          Roles asignados
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {[...ROLE_KEYS, ...u.roles.filter((r) => !ROLE_KEYS.includes(r))].map((r) => {
                          const tiene = u.roles.includes(r);
                          return (
                            <DropdownMenuItem
                              key={r}
                              onSelect={(e) => {
                                e.preventDefault();
                                toggleRole(u, r);
                              }}
                              className="flex items-center justify-between gap-2"
                            >
                              <span>{ROLE_LABELS[r]}</span>
                              {tiene && (
                                <Check className="h-4 w-4 text-primary" strokeWidth={2} />
                              )}
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <NuevoUsuarioDialog open={crearOpen} onOpenChange={setCrearOpen} />
      <PerfilDialog usuario={editandoPerfil} perfil={editandoPerfil ? perfilDe(editandoPerfil.userId) : undefined} onClose={() => setEditandoPerfil(null)} />
    </div>
  );
}

function PerfilDialog({
  usuario,
  perfil,
  onClose,
}: {
  usuario: { userId: string; email: string } | null;
  perfil?: Perfil;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [abiertoPara, setAbiertoPara] = useState<string | null>(null);
  if (usuario && abiertoPara !== usuario.userId) {
    setAbiertoPara(usuario.userId);
    setNombre(perfil?.nombre ?? "");
    setTelefono(perfil?.telefono ?? "");
  }
  const guardar = useMutation({
    mutationFn: () => guardarPerfil({ user_id: usuario!.userId, nombre, telefono: telefono.trim() || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["perfiles"] });
      queryClient.invalidateQueries({ queryKey: ["comerciales"] });
      toast({ title: "Perfil guardado" });
      setAbiertoPara(null);
      onClose();
    },
    onError: (e) => toast({ title: "No se pudo guardar", description: mensajeError(e), variant: "destructive" }),
  });
  return (
    <Dialog open={usuario != null} onOpenChange={(o) => { if (!o) { setAbiertoPara(null); onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Perfil de {usuario?.email}</DialogTitle>
          <DialogDescription>
            El nombre es el que aparece en las cotizaciones y en la analítica comercial.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="perfil-nombre">Nombre *</Label>
            <Input id="perfil-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej: Catalina Mejía" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="perfil-telefono">Teléfono</Label>
            <Input id="perfil-telefono" type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="300 123 4567" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setAbiertoPara(null); onClose(); }}>Cancelar</Button>
          <Button onClick={() => guardar.mutate()} disabled={!nombre.trim() || guardar.isPending}>
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NuevoUsuarioDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("comercial");
  const [showPassword, setShowPassword] = useState(false);

  const reset = () => {
    setEmail("");
    setPassword("");
    setRole("comercial");
    setShowPassword(false);
  };

  const crearMut = useMutation({
    mutationFn: createUserWithRole,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["usuarios"] });
      toast({
        title: "Usuario creado",
        description: result.warning
          ? result.warning
          : "El usuario ya puede iniciar sesión con la contraseña asignada.",
      });
      reset();
      onOpenChange(false);
    },
    onError: (err: Error) =>
      toast({ title: "No se pudo crear", description: mensajeError(err), variant: "destructive" }),
  });

  const emailValido = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const passwordValida = password.length >= 6;
  const puedeCrear = emailValido && passwordValida && !crearMut.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Crear nuevo usuario</DialogTitle>
          <DialogDescription>
            La cuenta queda activa de inmediato. Comparte la contraseña por un canal interno.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!puedeCrear) return;
            crearMut.mutate({
              email: email.trim().toLowerCase(),
              password,
              role,
            });
          }}
        >
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-[12px] font-medium text-foreground">Correo electrónico</label>
              <Input
                type="email"
                placeholder="persona@selecta.co"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="off"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <label className="text-[12px] font-medium text-foreground">Contraseña</label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  placeholder="Mínimo 6 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[12px] font-medium text-foreground">Rol inicial</label>
              <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_KEYS.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11.5px] text-muted-foreground">
                Después puedes asignarle más roles desde la fila correspondiente.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={crearMut.isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!puedeCrear}>
              {crearMut.isPending ? "Creando..." : "Crear usuario"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ kicker, value }: { kicker: string; value: number }) {
  return (
    <div>
      <div className="kicker mb-1.5">{kicker}</div>
      <div className="font-serif text-[26px] leading-none tracking-[-0.02em] tabular-nums text-foreground md:text-[30px]">
        {value}
      </div>
    </div>
  );
}
