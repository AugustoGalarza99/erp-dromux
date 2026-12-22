/* Consultas que cambian al crear, confirmar o anular un pago. */
const AFECTADAS = [
  'supplier-account', 'supplier-payments', 'supplier-payables',
  'treasury-balances', 'treasury-entries', 'treasury-activity', 'erp-dashboard',
];

export const actualizarPagos = (client) => client.invalidateQueries({
  predicate: (query) => AFECTADAS.includes(query.queryKey[0]),
});
