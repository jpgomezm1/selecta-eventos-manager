import { Component, type ReactNode } from "react";

/**
 * QA 21-dic (hallazgo 12): si una pantalla no se puede cargar (mala señal, servidor que falla un
 * momento), en vez de quedar en blanco se dice qué pasó y se ofrece reintentar. Se reinicia al
 * cambiar de dirección (`clave`), para que el menú siga funcionando.
 */
export class ErrorPantalla extends Component<{ children: ReactNode; clave: string }, { error: unknown; clave: string }> {
  state = { error: null as unknown, clave: this.props.clave };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  static getDerivedStateFromProps(props: { clave: string }, state: { error: unknown; clave: string }) {
    return props.clave !== state.clave ? { error: null, clave: props.clave } : null;
  }

  render() {
    if (this.state.error == null) return this.props.children;
    const deCarga = /dynamically imported module|Loading chunk|Importing a module script failed/i.test(String((this.state.error as Error)?.message ?? this.state.error));
    return (
      <div role="alert" className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="font-serif text-[20px] text-foreground">No se pudo abrir esta pantalla</p>
        <p className="max-w-sm text-[14px] text-muted-foreground">
          {deCarga
            ? "Puede ser la señal o una versión nueva de la app. Lo que ya guardaste está a salvo."
            : "Algo falló al mostrarla. Lo que ya guardaste está a salvo; si se repite, avísale a administración."}
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-11 rounded-md bg-primary px-5 text-[14px] font-medium text-primary-foreground hover:bg-primary/90"
          >
            Reintentar
          </button>
          <a href="/" className="inline-flex h-11 items-center rounded-md border border-input px-5 text-[14px] text-foreground hover:bg-muted/40">
            Ir a mi inicio
          </a>
        </div>
      </div>
    );
  }
}
