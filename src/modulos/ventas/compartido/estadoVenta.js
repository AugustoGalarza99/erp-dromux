/* Lo que le pasó a una venta después de registrarla: devoluciones y entregas con remito. */

export const estaAnulada = (sale) =>
  (sale.sale_adjustments ?? []).some((entry) => entry.kind === 'anulacion');

/* Cantidad de una línea que sigue vendida (sin lo devuelto). */
export function cantidadVigente(sale, line) {
  const returned = (sale.sale_adjustments ?? [])
    .flatMap((adjustment) => adjustment.sale_adjustment_lines ?? [])
    .filter((entry) => entry.sale_line_no === line.line_no)
    .reduce((sum, entry) => sum + Number(entry.quantity), 0);
  return Math.max(0, Number(line.quantity) - returned);
}

/* Cantidad de una línea que todavía no figura en un remito. */
export function cantidadSinRemito(sale, line, notes) {
  const delivered = notes
    .filter((entry) => entry.sale_id === sale.id && entry.status === 'emitido')
    .flatMap((entry) => entry.delivery_note_lines ?? [])
    .filter((entry) => entry.sale_line_no === line.line_no)
    .reduce((sum, entry) => sum + Number(entry.quantity), 0);
  return Math.max(0, cantidadVigente(sale, line) - delivered);
}

/*
 * Entrega con remito. Devuelve null si no se puede saber: la lista de remitos trae los últimos 100
 * y la venta es anterior al más viejo de ellos.
 */
export function entregaDe(sale, notes) {
  // En el mostrador la persona se lleva la mercadería: el remito es optativo.
  if (sale.mostrador) return { nombre: 'Entregada en el acto', insignia: 'bien', completas: 0, total: 0, completa: true, enElActo: true };
  if (!notes) return null;
  if (notes.length >= 100 && sale.created_at < notes.at(-1).created_at) return null;
  const vigentes = sale.sale_lines.filter((line) => cantidadVigente(sale, line) > 0.000001);
  const completas = vigentes.filter((line) => cantidadSinRemito(sale, line, notes) <= 0.000001).length;
  const conRemito = notes.some((entry) => entry.sale_id === sale.id && entry.status === 'emitido');
  let estado = { nombre: 'Sin remito', insignia: 'atencion' };
  if (completas === vigentes.length) estado = { nombre: 'Entregada', insignia: 'bien' };
  else if (conRemito) estado = { nombre: 'Entregada en parte', insignia: 'atencion' };
  return { ...estado, completas, total: vigentes.length, completa: completas === vigentes.length, conRemito };
}
