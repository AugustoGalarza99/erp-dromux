/* Una entrega de pedido vista como remito (para el PDF) y como venta (para devolver o anular). Sin React. */

export const remitoDeEntrega = (entrega, pedido, marca) => ({
  number: entrega.remito_numero,
  kind: 'venta',
  created_at: entrega.creado_en,
  status: entrega.remito_estado,
  recipient: entrega.destinatario,
  address: entrega.direccion_entrega,
  received_by: entrega.recibido_por,
  mark: marca,
  note: `Pedido Nº ${pedido.numero}`,
  sale: { number: entrega.numero, customer_name: pedido.cliente_nombre },
  delivery_note_lines: (entrega.lineas ?? []).map((l) => ({
    line_no: l.linea, item_code: l.item_codigo, item_name: l.item_nombre, unit_symbol: l.unidad_simbolo,
    quantity: l.cantidad, warehouse_name: l.deposito_codigo, lot_code: l.lote_codigo,
  })),
});

export const ventaDeEntrega = (entrega, pedido) => ({
  id: entrega.venta_id,
  number: entrega.numero,
  total: entrega.total_a_cobrar,
  pedido_id: pedido.id,
  sale_lines: (entrega.lineas ?? []).map((l) => ({
    line_no: l.linea, item_name: l.item_nombre, unit_symbol: l.unidad_simbolo, quantity: l.cantidad,
    // Solo importa saber si salió de un depósito: entonces puede volver al stock.
    warehouse_id: l.deposito_codigo || null,
  })),
  sale_adjustments: [{
    sale_adjustment_lines: (entrega.lineas ?? [])
      .filter((l) => Number(l.devuelto) > 0)
      .map((l) => ({ sale_line_no: l.linea, quantity: l.devuelto })),
  }],
});
