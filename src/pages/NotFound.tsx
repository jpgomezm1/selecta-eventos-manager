import { useLocation, Link } from "react-router-dom";

/** Página no encontrada, en español y con salida (F0.7.5). */
const NotFound = () => {
  const location = useLocation();
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-paper px-6">
      <div className="max-w-sm space-y-3 text-center">
        <p className="kicker text-muted-foreground">Error 404</p>
        <h1 className="font-serif text-3xl text-foreground">Esta página no existe</h1>
        <p className="text-sm text-muted-foreground">
          La dirección <span className="font-mono">{location.pathname}</span> no lleva a ninguna parte de la app.
        </p>
        <Link to="/" className="inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
          Volver al inicio
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
