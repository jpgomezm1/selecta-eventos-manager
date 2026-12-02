import { NavLink, useLocation } from "react-router-dom";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { tabActiva, type TabMovil } from "./tabsMovil";

/** Barra de pestañas fija abajo en el celular (lg:hidden), con la zona segura del iPhone. */
export function BarraTabsMovil({ tabs, onMenu }: { tabs: TabMovil[]; onMenu: () => void }) {
  const { pathname } = useLocation();
  const activa = tabActiva(pathname, tabs);
  if (tabs.length === 0) return null;
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around px-2">
        {tabs.map((t) => {
          const on = activa === t.url;
          const Icono = t.item.icon;
          return (
            <NavLink
              key={t.url}
              to={t.url}
              aria-current={on ? "page" : undefined}
              className="flex min-w-[4.5rem] flex-col items-center gap-0.5 pb-2 pt-2 text-[11px] font-medium active:scale-95"
            >
              <span className={cn("flex h-8 w-14 items-center justify-center rounded-full transition-colors", on ? "bg-primary/15 text-primary" : "text-muted-foreground")}>
                <Icono className="h-5 w-5" strokeWidth={on ? 2.25 : 1.75} />
              </span>
              <span className={on ? "text-primary" : "text-muted-foreground"}>{t.titulo}</span>
            </NavLink>
          );
        })}
        <button type="button" onClick={onMenu} className="flex min-w-[4.5rem] flex-col items-center gap-0.5 pb-2 pt-2 text-[11px] font-medium text-muted-foreground active:scale-95">
          <span className="flex h-8 w-14 items-center justify-center rounded-full">
            <Menu className="h-5 w-5" strokeWidth={1.75} />
          </span>
          Menú
        </button>
      </div>
    </nav>
  );
}
