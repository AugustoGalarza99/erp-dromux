/* Estados de una orden de compra y su avance. Sin React: lo usan la lista, el detalle y el resumen. */
export const ESTADOS_COMPRA = {
  abierta: { nombre: 'Abierta', insignia: '' },
  parcial: { nombre: 'Llegó una parte', insignia: 'atencion' },
  recibida: { nombre: 'Recibida', insignia: 'bien' },
  cancelada: { nombre: 'Cancelada', insignia: 'urgente' },
};

export const PASOS_COMPRA = ['Pedida', 'Llegó una parte', 'Recibida'];

/* Una compra sin llegar completa se considera demorada a partir de estos días. */
export const DIAS_DEMORA = 14;

export const limiteDemora = () => new Date(Date.now() - DIAS_DEMORA * 86_400_000).toISOString();

export const diasDesde = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));

/* Cuántas líneas ya llegaron completas. */
export function lineasRecibidas(orden) {
  const lines = orden.lines ?? [];
  const done = lines.filter((line) => Number(line.received_quantity ?? 0) >= Number(line.quantity) - 0.000001).length;
  return { done, total: lines.length };
}

export const totalCompra = (orden) => (orden.lines ?? []).reduce(
  (suma, line) => suma + Number(line.quantity) * Number(line.unit_price),
  0,
);
