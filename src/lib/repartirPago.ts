/**
 * Reparte lo que llegó al banco entre las facturas elegidas, de la más vieja a la más nueva,
 * sin pasar el saldo de cada una (B1, pago que cubre varias facturas). Lo que sobre queda sin repartir.
 */
export function repartirPago(
  recibido: number,
  facturas: { id: string; saldo: number; fecha_emision: string }[]
): { montos: Record<string, number>; sobra: number } {
  const montos: Record<string, number> = {};
  let resta = Math.max(0, Math.round(recibido));
  for (const f of [...facturas].sort((a, b) => a.fecha_emision.localeCompare(b.fecha_emision))) {
    const m = Math.min(resta, Math.max(0, Math.round(f.saldo)));
    montos[f.id] = m;
    resta -= m;
  }
  return { montos, sobra: resta };
}
