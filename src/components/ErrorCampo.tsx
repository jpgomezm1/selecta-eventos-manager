/** Mensaje de error junto al campo (F0.7.16). Se asocia con aria-describedby. */
export function ErrorCampo({ id, mensaje }: { id: string; mensaje?: string | null }) {
  if (!mensaje) return null;
  return (
    <p id={id} role="alert" className="text-xs font-medium text-destructive">
      {mensaje}
    </p>
  );
}
