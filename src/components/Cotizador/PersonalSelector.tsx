import { useCallback, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import type { PersonalCosto, PersonalAsignacion } from "@/types/cotizador";
import { PersonalAsignacionPopover } from "@/components/Cotizador/PersonalAsignacionPopover";
import { 
  Users, 
  Plus, 
  Minus, 
  ChefHat, 
  Camera, 
  Music, 
  Palette, 
  Coffee,
  Star,
  Search,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Calculator,
  DollarSign,
  Target,
  Lightbulb,
  Eye,
  Grid,
  List
} from "lucide-react";
import { cn } from "@/lib/utils";
import { cobraPorHora, subtotalPersonal, textoRecargo, unidadTarifaPersonal } from "@/lib/cotizacionPersonal";
import {
  PARAMETRO_PROPORCION,
  PROPORCIONES_POR_DEFECTO,
  sugerirPersonal,
  type MenajeMenu,
  type PlatoMenu,
  type SugerenciaPersonal,
} from "@/lib/sugerenciaPersonal";
import { useParametro } from "@/hooks/useParametro";

type Props = {
  data: PersonalCosto[];
  onAdd: (p: PersonalCosto) => void;
  itemsSeleccionados: {
    personal_costo_id: string;
    cantidad: number;
    asignados?: PersonalAsignacion[];
    horas?: number | null;
    recargo?: number;
    recargo_detalle?: { tipo: string; horas: number; pct: number; valor: number }[];
  }[];
  onQtyChange: (id: string, qty: number) => void;
  /** Jornada del evento (montaje + servicio) en horas; null si falta el horario. */
  horasEvento?: number | null;
  /** Editar a mano las horas de un cargo por hora (null = volver a la jornada). */
  onHorasChange?: (id: string, horas: number | null) => void;
  invitados: number;
  /** Lo que lleva la opción, para sugerir el personal según el menú. */
  menu?: { platos: PlatoMenu[]; menaje: MenajeMenu[] };
  viewMode?: "grid" | "list";
  onToggleAsignacion?: (costoId: string, persona: PersonalAsignacion) => void;
};

const ROLES_CONFIG: Record<string, {
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  category: "servicio" | "cocina" | "montaje" | "entretenimiento" | "tecnico" | "otro";
}> = {
  "Coordinador": {
    icon: Target,
    description: "Coordina y supervisa el evento",
    category: "servicio"
  },
  "Mesero": {
    icon: Coffee,
    description: "Atiende mesas y sirve alimentos",
    category: "servicio"
  },
  "Chef": {
    icon: ChefHat,
    description: "Prepara y supervisa la cocina",
    category: "cocina"
  },
  "Bartender": {
    icon: Coffee,
    description: "Prepara bebidas y cocteles",
    category: "servicio"
  },
  "Decorador": {
    icon: Palette,
    description: "Diseña y monta decoración",
    category: "otro"
  },
  "Técnico de Sonido": {
    icon: Music,
    description: "Maneja audio y sonido",
    category: "tecnico"
  },
  "Fotógrafo": {
    icon: Camera,
    description: "Captura momentos del evento",
    category: "entretenimiento"
  },
  "Otro": {
    icon: Users,
    description: "Personal especializado",
    category: "otro"
  },
};

/**
 * Recorrido #11 · los perfiles del catálogo tienen nombres largos ("PERSONAL DE SERVICIO MESERO POR HORA"),
 * no los cortos de arriba: la categoría y la descripción salen de palabras del nombre.
 */
function configRol(rol: string) {
  if (ROLES_CONFIG[rol]) return ROLES_CONFIG[rol];
  const r = rol.toUpperCase();
  if (/COORDINADOR|CAPIT/.test(r)) return { ...ROLES_CONFIG["Coordinador"], category: "servicio" as const };
  if (/BARMAN|BARTENDER/.test(r)) return { ...ROLES_CONFIG["Bartender"], category: "servicio" as const };
  if (/MESERO|SERVICIO DE ALIMENTOS|STEWARD|WEDDING/.test(r))
    return { icon: Coffee, description: /STEWARD/.test(r) ? "Lava el menaje durante el evento" : /WEDDING/.test(r) ? "Acompaña a los novios el día del evento" : ROLES_CONFIG["Mesero"].description, category: "servicio" as const };
  if (/PARRILLER|CHEF|COCIN/.test(r)) return { icon: ChefHat, description: /PARRILLER/.test(r) ? "Atiende la parrilla en el evento" : ROLES_CONFIG["Chef"].description, category: "cocina" as const };
  if (/MONTAJE|DECORA/.test(r)) return { icon: Palette, description: /DESMONTAJE/.test(r) ? "Desmonta mobiliario y decoración" : "Monta mobiliario y decoración", category: "montaje" as const };
  if (/SONIDO|LUCES|T[EÉ]CNIC/.test(r)) return ROLES_CONFIG["Técnico de Sonido"];
  if (/FOT[OÓ]GRAF|DJ|M[UÚ]SIC/.test(r)) return ROLES_CONFIG["Fotógrafo"];
  return ROLES_CONFIG["Otro"];
}

const CATEGORIES = [
  { key: "todos", label: "Todos", icon: Users },
  { key: "servicio", label: "Servicio", icon: Coffee },
  { key: "cocina", label: "Cocina", icon: ChefHat },
  { key: "montaje", label: "Montaje", icon: Palette },
  { key: "entretenimiento", label: "Entretenimiento", icon: Camera },
  { key: "tecnico", label: "Técnico", icon: Music },
  { key: "otro", label: "Otros", icon: Target },
] as const;

export function PersonalSelector({
  data,
  onAdd,
  itemsSeleccionados,
  onQtyChange,
  invitados,
  menu,
  viewMode = "grid",
  onToggleAsignacion,
  horasEvento = null,
  onHorasChange,
}: Props) {
  const [q, setQ] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("todos");
  const [showSuggestions, setShowSuggestions] = useState(true);

  const getQty = useCallback(
    (id: string) => itemsSeleccionados.find((x) => x.personal_costo_id === id)?.cantidad ?? 0,
    [itemsSeleccionados]
  );
  const getAsignados = useCallback(
    (id: string) => itemsSeleccionados.find((x) => x.personal_costo_id === id)?.asignados ?? [],
    [itemsSeleccionados]
  );
  const isSelected = useCallback((id: string) => getQty(id) > 0, [getQty]);
  const getHoras = useCallback(
    (id: string) => itemsSeleccionados.find((x) => x.personal_costo_id === id)?.horas ?? null,
    [itemsSeleccionados]
  );
  const subtotalDe = (person: PersonalCosto, qty: number) =>
    subtotalPersonal({
      tarifa_estimada_por_persona: Number(person.tarifa) || 0,
      cantidad: qty,
      horas: cobraPorHora(person.modalidad_cobro) ? getHoras(person.id) : null,
    });

  // Campo de horas para cargos por hora: arranca con la jornada del evento.
  const renderHoras = (person: PersonalCosto, qty: number) => {
    if (qty <= 0 || !cobraPorHora(person.modalidad_cobro)) return null;
    const horas = getHoras(person.id);
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-border p-2">
        <label htmlFor={`horas-${person.id}`} className="text-sm text-muted-foreground">
          Horas por persona
          {horas == null && (
            <span className="block text-xs text-warning">
              Define el horario del evento o escribe las horas
            </span>
          )}
        </label>
        <Input
          id={`horas-${person.id}`}
          type="number"
          inputMode="decimal"
          min={0.5}
          step={0.5}
          value={horas ?? ""}
          placeholder={horasEvento != null ? String(horasEvento) : "h"}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            onHorasChange?.(person.id, Number.isFinite(val) && val > 0 ? val : null);
          }}
          className="w-20 h-10 text-center tabular-nums"
          disabled={!onHorasChange}
        />
      </div>
    );
  };

  // Personal sugerido según invitados y menú (proporciones en Parámetros).
  const proporciones = {
    mesero: Number(useParametro(PARAMETRO_PROPORCION.mesero, PROPORCIONES_POR_DEFECTO.mesero)),
    barman: Number(useParametro(PARAMETRO_PROPORCION.barman, PROPORCIONES_POR_DEFECTO.barman)),
    parrillero: Number(useParametro(PARAMETRO_PROPORCION.parrillero, PROPORCIONES_POR_DEFECTO.parrillero)),
    servicio_alimentos: Number(useParametro(PARAMETRO_PROPORCION.servicio_alimentos, PROPORCIONES_POR_DEFECTO.servicio_alimentos)),
    steward: Number(useParametro(PARAMETRO_PROPORCION.steward, PROPORCIONES_POR_DEFECTO.steward)),
  };
  const claveProporciones = Object.values(proporciones).join("|");
  const sugerencias = useMemo<SugerenciaPersonal[]>(
    () => sugerirPersonal(data, { invitados, platos: menu?.platos ?? [], menaje: menu?.menaje ?? [] }, proporciones),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, invitados, menu, claveProporciones]
  );
  const suggestions = useMemo(
    () => Object.fromEntries(sugerencias.map((x) => [x.costoId, x.cantidad])) as Record<string, number>,
    [sugerencias]
  );
  const completar = (s: SugerenciaPersonal) => {
    const person = data.find((p) => p.id === s.costoId);
    if (!person) return;
    // Llamadas síncronas: el padre usa setState funcional, cada onAdd lee la cantidad más reciente.
    for (let i = getQty(s.costoId); i < s.cantidad; i++) onAdd(person);
  };
  const faltantes = sugerencias.filter((x) => getQty(x.costoId) < x.cantidad);

  // Filtrar datos
  const filtered = useMemo(() => {
    return data
      .filter((p) => {
        if (selectedCategory === "todos") return true;
        const config = configRol(p.rol);
        return config?.category === selectedCategory;
      })
      .filter((p) => 
        p.rol.toLowerCase().includes(q.toLowerCase()) ||
        configRol(p.rol).description.toLowerCase().includes(q.toLowerCase())
      )
      .sort((a, b) => {
        // Ordenar por: seleccionados primero, luego por rol
        const aSelected = isSelected(a.id);
        const bSelected = isSelected(b.id);
        if (aSelected && !bSelected) return -1;
        if (!aSelected && bSelected) return 1;
        return a.rol.localeCompare(b.rol);
      });
  }, [data, q, selectedCategory, isSelected]);

  const recargoTotal = itemsSeleccionados.reduce((a, i) => a + (Number(i.recargo) || 0), 0);
  // Estadísticas
  const stats = useMemo(() => {
    const totalSelected = itemsSeleccionados.reduce((sum, item) => sum + item.cantidad, 0);
    const totalCost = itemsSeleccionados.reduce((sum, item) => {
      const person = data.find(p => p.id === item.personal_costo_id);
      return sum + (person ? subtotalPersonal({
        tarifa_estimada_por_persona: Number(person.tarifa) || 0,
        cantidad: item.cantidad,
        horas: cobraPorHora(person.modalidad_cobro) ? item.horas : null,
      }) : 0);
    }, 0);
    
    const byCategory = CATEGORIES.slice(1).map(category => {
      const categoryData = data.filter(p => configRol(p.rol).category === category.key);
      const selectedInCategory = itemsSeleccionados.filter(item => {
        const person = data.find(p => p.id === item.personal_costo_id);
        return person && configRol(person.rol).category === category.key;
      }).reduce((sum, item) => sum + item.cantidad, 0);
      
      return {
        ...category,
        total: categoryData.length,
        selected: selectedInCategory
      };
    });

    return { totalSelected, totalCost, byCategory };
  }, [itemsSeleccionados, data]);

  const renderPersonCard = (person: PersonalCosto) => {
    const config = configRol(person.rol);
    const qty = getQty(person.id);
    const suggested = suggestions[person.id];
    const Icon = config.icon;
    const tarifa = Number(person.tarifa) || 0;
    const selected = isSelected(person.id);

    return (
      <Card
        key={person.id}
        className={cn(
          "group relative overflow-hidden transition-all duration-300 border",
          selected
            ? "border-primary bg-primary/5"
            : "border-border hover:border-border/80"
        )}
      >
        {/* Badge de sugerido */}
        {suggested && !selected && (
          <div className="absolute top-3 right-3 z-10">
            <Badge variant="outline" className="text-xs font-normal text-warning border-warning-soft">
              <Lightbulb className="h-3 w-3 mr-1" strokeWidth={1.75} />
              Sugerido: {suggested}
            </Badge>
          </div>
        )}

        {/* Badge de seleccionado */}
        {selected && (
          <div className="absolute top-3 right-3 z-10 bg-primary text-primary-foreground rounded-full p-1.5">
            <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
          </div>
        )}

        <CardHeader className="pb-3">
          <div className="flex items-center space-x-3">
            <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="flex-1 min-w-0">
              <h4 className="font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                {person.rol}
              </h4>
              <p className="text-sm text-muted-foreground line-clamp-1">
                {config.description}
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-0 space-y-4">
          {/* Precio */}
          <div className="flex items-center justify-between p-3 bg-muted/40 rounded-md">
            <div className="flex items-baseline gap-1">
              <span className="text-xs text-muted-foreground">$</span>
              <span className="font-semibold text-lg text-primary tabular-nums">
                {tarifa.toLocaleString("es-CO")}
              </span>
            </div>
            <span className="kicker text-muted-foreground">{unidadTarifaPersonal(person.modalidad_cobro)}</span>
          </div>

          {/* Sugerencia */}
          {suggested && (
            <div className="flex items-center space-x-2 p-2 bg-muted/40 rounded-md border border-border">
              <Target className="h-4 w-4 text-warning" strokeWidth={1.75} />
              <span className="text-sm text-muted-foreground">
                Sugerido: {suggested} para {invitados} invitados
              </span>
            </div>
          )}

          {/* Controles */}
          <div className="flex items-center justify-between pt-2">
            {qty > 0 ? (
              <div className="flex items-center space-x-2">
                <Button aria-label="Restar uno"
                  variant="outline"
                  size="sm"
                  onClick={() => onQtyChange(person.id, Math.max(0, qty - 1))}
                  className="h-8 w-8 p-0"
                >
                  <Minus className="h-3 w-3" />
                </Button>
                <Input
                  type="number"
                  min={0}
                  value={qty}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    onQtyChange(person.id, isNaN(val) ? 0 : Math.max(0, val));
                  }}
                  className="w-16 h-8 text-center text-sm font-medium tabular-nums"
                />
                <Button aria-label="Sumar uno"
                  variant="outline"
                  size="sm"
                  onClick={() => onQtyChange(person.id, qty + 1)}
                  className="h-8 w-8 p-0"
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>
            ) : (
              <Button onClick={() => onAdd(person)} className="flex-1">
                <Plus className="h-4 w-4 mr-1" strokeWidth={1.75} />
                Añadir
              </Button>
            )}

            {/* Botón sugerencia rápida */}
            {suggested && !selected && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  // Llamadas síncronas. El parent usa setState funcional
                  // (mutate(it => ...)) así que cada onAdd lee la cantidad más reciente.
                  for (let i = 0; i < suggested; i++) onAdd(person);
                }}
                className="ml-2 text-warning border-warning-soft hover:bg-warning/10"
              >
                <Lightbulb className="h-3 w-3 mr-1" strokeWidth={1.75} />
                +{suggested}
              </Button>
            )}
          </div>

          {renderHoras(person, qty)}

          {/* Costo total si está seleccionado */}
          {qty > 0 && (
            <div className="flex items-center justify-between p-2 bg-primary/5 rounded-md border border-primary/20">
              <span className="kicker text-primary">Total</span>
              <span className="font-semibold text-primary tabular-nums">
                ${subtotalDe(person, qty).toLocaleString("es-CO")}
              </span>
            </div>
          )}

          {/* Asignación de personal */}
          {qty > 0 && onToggleAsignacion && (
            <div className="space-y-2">
              <PersonalAsignacionPopover
                rol={person.rol}
                asignados={getAsignados(person.id)}
                onToggle={(persona) => onToggleAsignacion(person.id, persona)}
                max={qty}
              />
              {getAsignados(person.id).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {getAsignados(person.id).map((a) => (
                    <Badge key={a.personal_id} variant="secondary" className="text-xs">
                      {a.nombre_completo}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  };

  const renderPersonRow = (person: PersonalCosto) => {
    const config = configRol(person.rol);
    const qty = getQty(person.id);
    const suggested = suggestions[person.id];
    const Icon = config.icon;
    const tarifa = Number(person.tarifa) || 0;
    const selected = isSelected(person.id);

    return (
      <Card
        key={person.id}
        className={cn(
          "transition-all duration-200 hover:shadow-[var(--shadow-soft)] border-l-2",
          selected
            ? "border-l-primary bg-primary/5"
            : "border-l-transparent hover:border-l-border"
        )}
      >
        <CardContent className="p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center space-x-3 flex-1 min-w-0">
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 mb-1">
                  <h4 className="font-semibold text-foreground">{person.rol}</h4>
                  {selected && (
                    <Badge variant="default" className="text-xs font-normal tabular-nums">
                      {qty} seleccionado{qty > 1 ? 's' : ''}
                    </Badge>
                  )}
                  {suggested && !selected && (
                    <Badge variant="outline" className="text-xs font-normal text-warning border-warning-soft">
                      Sugerido: {suggested}
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground truncate">{config.description}</p>
              </div>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <div className="text-right">
                <div className="flex items-baseline gap-1 justify-end">
                  <span className="text-xs text-muted-foreground">$</span>
                  <span className="font-semibold text-lg text-primary tabular-nums">
                    {tarifa.toLocaleString("es-CO")}
                  </span>
                </div>
                {qty > 0 && (
                  <div className="text-sm text-muted-foreground tabular-nums">
                    Total ${subtotalDe(person, qty).toLocaleString("es-CO")}
                  </div>
                )}
              </div>

              <div className="flex items-center space-x-2">
                {qty > 0 ? (
                  <>
                    <Button aria-label="Restar uno"
                      variant="outline"
                      size="sm"
                      onClick={() => onQtyChange(person.id, Math.max(0, qty - 1))}
                      className="h-8 w-8 p-0"
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    <Input
                      type="number"
                      min={1}
                      value={qty}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        onQtyChange(person.id, isNaN(val) ? 1 : Math.max(1, val));
                      }}
                      className="w-16 h-8 text-center text-sm font-medium tabular-nums"
                    />
                    <Button aria-label="Sumar uno"
                      variant="outline"
                      size="sm"
                      onClick={() => onQtyChange(person.id, qty + 1)}
                      className="h-8 w-8 p-0"
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </>
                ) : (
                  <Button onClick={() => onAdd(person)}>
                    <Plus className="h-4 w-4 mr-1" strokeWidth={1.75} />
                    Añadir
                  </Button>
                )}
              </div>
            </div>
          </div>

          {qty > 0 && cobraPorHora(person.modalidad_cobro) && (
            <div className="mt-3">{renderHoras(person, qty)}</div>
          )}

          {/* Asignación de personal en vista lista */}
          {qty > 0 && onToggleAsignacion && (
            <div className="flex items-center gap-2 mt-3 pt-3 border-t border-border">
              <PersonalAsignacionPopover
                rol={person.rol}
                asignados={getAsignados(person.id)}
                onToggle={(persona) => onToggleAsignacion(person.id, persona)}
                max={qty}
              />
              {getAsignados(person.id).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {getAsignados(person.id).map((a) => (
                    <Badge key={a.personal_id} variant="outline" className="text-xs font-normal">
                      {a.nombre_completo}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header con estadísticas */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center space-x-3">
              <Users className="h-5 w-5 text-primary" strokeWidth={1.75} />
              <div>
                <h3 className="font-serif text-lg text-foreground">Personal para el evento</h3>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {stats.totalSelected} personas · ${stats.totalCost.toLocaleString("es-CO")} total
                </p>
                {/* QA2 #22 · el recargo de ley se explica aquí, donde se elige el personal. */}
                {recargoTotal > 0 && (
                  <p className="text-[12.5px] text-muted-foreground tabular-nums">
                    + recargo de ley ${recargoTotal.toLocaleString("es-CO")} (
                    {textoRecargo(itemsSeleccionados.map((i) => i.recargo_detalle))}), en una línea aparte
                  </p>
                )}
              </div>
            </div>

            {invitados > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSuggestions(!showSuggestions)}
                className={cn(
                  "transition-all",
                  showSuggestions && "text-warning border-warning-soft"
                )}
              >
                <Lightbulb className="h-4 w-4 mr-1" strokeWidth={1.75} />
                {showSuggestions ? "Ocultar" : "Mostrar"} sugerencias
              </Button>
            )}
          </div>

          {/* Estadísticas por categoría */}
          <div className="flex flex-wrap gap-3 [&>*]:min-w-[7rem] [&>*]:flex-1">
            {stats.byCategory.filter((c) => c.total > 0).map((category) => {
              const Icon = category.icon;
              return (
                <div key={category.key} className="text-center p-3 bg-muted/40 rounded-md border border-border">
                  <div className="flex items-center justify-center mb-2">
                    <Icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                  </div>
                  <div className="text-sm font-semibold text-foreground tabular-nums">
                    {category.selected} {category.selected === 1 ? "persona" : "personas"}
                  </div>
                  <div className="kicker text-muted-foreground">{category.label}</div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Personal sugerido */}
      {showSuggestions && invitados > 0 && sugerencias.length > 0 && (
        <Card className="bg-muted/30 border-border">
          <CardContent className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <Calculator className="h-5 w-5 text-warning" strokeWidth={1.75} />
                <div>
                  <h4 className="font-serif text-base text-foreground">Personal sugerido para {invitados} invitados</h4>
                  <p className="text-muted-foreground text-sm">Según el menú de esta opción. Las proporciones se cambian en Parámetros.</p>
                </div>
              </div>
              {faltantes.length > 0 && (
                <Button size="sm" onClick={() => faltantes.forEach(completar)}>
                  <Lightbulb className="h-4 w-4 mr-1" strokeWidth={1.75} />
                  Aplicar sugerencia
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {sugerencias.map((sug) => {
                const current = getQty(sug.costoId);
                return (
                  <div key={sug.costoId} className="flex items-center justify-between gap-3 p-3 bg-card rounded-md border border-border">
                    <div className="min-w-0">
                      <div className="font-medium text-foreground">
                        {sug.perfil} · <span className="tabular-nums">{sug.cantidad}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{sug.motivo}</div>
                    </div>
                    <div className="flex shrink-0 items-center space-x-2">
                      {current > 0 && (
                        <Badge variant="outline" className={cn(
                          "text-xs font-normal tabular-nums",
                          current >= sug.cantidad ? "text-primary border-primary/40" : "text-warning border-warning-soft"
                        )}>
                          {current}/{sug.cantidad}
                        </Badge>
                      )}
                      {current < sug.cantidad && (
                        <Button size="sm" variant="outline" onClick={() => completar(sug)} className="h-7 px-2 text-xs">
                          +{sug.cantidad - current}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Filtros */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col lg:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
              <Input
                placeholder="Buscar personal..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="pl-10"
              />
            </div>

            <Tabs value={selectedCategory} onValueChange={setSelectedCategory}>
              <TabsList className="flex h-auto flex-wrap justify-start">
                {CATEGORIES.filter((c) => c.key === "todos" || data.some((p) => configRol(p.rol).category === c.key)).map(({ key, label, icon: Icon }) => (
                  <TabsTrigger key={key} value={key} className="text-xs">
                    <Icon className="h-3 w-3 mr-1" strokeWidth={1.75} />
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
        </CardContent>
      </Card>

      {/* Lista de personal */}
      {filtered.length === 0 ? (
        <Card className="py-12">
          <CardContent className="text-center space-y-4">
            <Eye className="h-8 w-8 mx-auto text-muted-foreground" strokeWidth={1.5} />
            <div>
              <h3 className="font-serif text-lg text-foreground mb-1">No se encontró personal</h3>
              <p className="text-sm text-muted-foreground">Intenta ajustar los filtros de búsqueda</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className={cn(
          viewMode === "grid" 
            ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
            : "space-y-3"
        )}>
          {filtered.map(person => 
            viewMode === "grid" ? renderPersonCard(person) : renderPersonRow(person)
          )}
        </div>
      )}
    </div>
  );
}