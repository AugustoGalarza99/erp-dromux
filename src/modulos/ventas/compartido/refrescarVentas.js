/* Todo lo que cambia al vender, cobrar, devolver o entregar una venta. */
const CONSULTAS = [
  'sales-history', 'delivery-notes', 'deudores', 'cuenta-cliente', 'sale-balances', 'sale-lots', 'stock',
  'treasury-balances', 'treasury-entries', 'erp-dashboard', 'operational-alerts', 'production-reservations',
  'planning-availability', 'sales-profit', 'sales-profit-detail', 'operational-report',
];

export const refrescarVentas = (client) =>
  Promise.all(CONSULTAS.map((clave) => client.invalidateQueries({ queryKey: [clave] })));
