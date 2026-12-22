/*
 * Qué puede hacer cada rol sobre una orden. No inventa permisos: repite los que exige el servidor.
 */
export function accionesOrden(can, role) {
  const editar = can('produccion_ordenes', 'editar');
  // Con permiso completo (crear órdenes y Stock) se entrega con remito. Quien solo opera órdenes
  // entrega de a un material de la fórmula o ya entregado.
  const entregarRemito = can('produccion_ordenes', 'crear') && can('stock', 'crear');
  const entregarSuelto = editar && can('stock_saldos', 'ver');
  return {
    editar,
    entregarRemito,
    entregarSuelto,
    entregar: entregarRemito || entregarSuelto,
    devolver: editar && (can('stock', 'crear') || can('stock_saldos', 'ver')),
    cancelar: can('produccion_ordenes', 'gestionar'),
    envasar: can('produccion_envasado', 'crear') && can('stock', 'crear'),
    verSaldos: can('stock_saldos', 'ver'),
    verFaltantes: can('produccion_reposicion', 'ver'),
    verRemitos: can('stock_remitos', 'ver'),
    verCostos: role === 'administrador' || can('costos_produccion', 'ver'),
  };
}
