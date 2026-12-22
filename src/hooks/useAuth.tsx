import { useState, useEffect, useRef, createContext, useContext } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { UserRole } from '@/types/roles';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  roles: UserRole[];
  rolesLoaded: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  roles: [],
  rolesLoaded: false,
});

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: React.ReactNode;
}

export const AuthProvider = ({ children }: AuthProviderProps) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState<UserRole[]>([]);
  // Trackeamos para qué user.id ya cargamos los roles. Si el user actual
  // todavía no tiene su carga registrada (o falló), rolesLoaded queda false
  // y los guards muestran spinner en vez de redirigir prematuramente.
  const [rolesUserId, setRolesUserId] = useState<string | null>(null);

  // QA3 #24 · al cambiar de usuario se borra la caché: si no, el menú de Lucas mostraba por un momento
  // lo que veía quien entró antes en ese navegador ("Aprobaciones", "Listas de precios").
  const qc = useQueryClient();
  const ultimoUsuario = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const id = user?.id ?? null;
    if (ultimoUsuario.current !== undefined && ultimoUsuario.current !== id) qc.clear();
    ultimoUsuario.current = id;
  }, [user?.id, qc]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        setLoading(false);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setRoles([]);
      setRolesUserId(null);
      return;
    }
    // Recorrido #1 · al recargar se usan los roles de la última vez (solo deciden menú y rutas;
    // la base valida cada acción) y se refrescan por detrás.
    const claveRoles = `selecta.roles.${user.id}`;
    try {
      const guardados = JSON.parse(localStorage.getItem(claveRoles) ?? "null");
      if (Array.isArray(guardados) && guardados.length > 0) {
        setRoles(guardados as UserRole[]);
        setRolesUserId(user.id);
      }
    } catch { /* sin caché */ }
    let cancelled = false;
    supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error('No se pudieron cargar los roles:', error);
          setRoles([]);
        } else {
          const nuevos = (data ?? []).map((r) => r.role as UserRole);
          setRoles(nuevos);
          try { localStorage.setItem(claveRoles, JSON.stringify(nuevos)); } catch { /* lleno o privado */ }
        }
        setRolesUserId(user.id);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Roles "cargados" significa: o bien no hay user (estado limpio), o bien
  // los roles que tenemos en memoria corresponden al user actualmente logueado.
  const rolesLoaded = !user || rolesUserId === user.id;

  return (
    <AuthContext.Provider value={{ user, session, loading, roles, rolesLoaded }}>
      {children}
    </AuthContext.Provider>
  );
};

/** Solo para la vista previa de desarrollo (/dev/movil): sesión fingida con roles, sin usuario real. */
export const AuthVistaPrevia = ({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) => (
  <AuthContext.Provider value={{ user: null, session: null, loading: false, roles, rolesLoaded: true }}>{children}</AuthContext.Provider>
);
