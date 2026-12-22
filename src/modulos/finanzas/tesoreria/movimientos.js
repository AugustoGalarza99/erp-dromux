/* Nombres visibles de los movimientos de Caja y bancos. */
export const TIPOS_MOVIMIENTO = {
  ingreso: 'Otro ingreso', egreso: 'Gasto', pago_proveedor: 'Pago a proveedor',
  customer_payment: 'Cobro de cliente', annulled_payment: 'Cobro anulado',
  transferencia_salida: 'Transferencia entre cuentas', transferencia_entrada: 'Transferencia recibida',
};

export const SALIDAS = ['egreso', 'pago_proveedor', 'transferencia_salida'];

export const TIPOS_CUENTA = { banco: 'Banco', caja: 'Efectivo', otra: 'Otra cuenta' };
