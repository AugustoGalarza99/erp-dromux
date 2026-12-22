/* Estado de cobro de una venta según sus importes. */
export function estadoCobro(sale) {
  if (Number(sale.total) === 0) return { nombre: 'Sin importe', insignia: undefined };
  if (Number(sale.outstanding) === 0) return { nombre: 'Cobrada', insignia: 'bien' };
  if (Number(sale.paid) > 0) return { nombre: 'En parte', insignia: 'atencion' };
  return { nombre: 'Sin cobrar', insignia: 'atencion' };
}
