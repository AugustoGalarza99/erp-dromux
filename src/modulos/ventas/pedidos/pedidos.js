import { supabase } from '../../../compartido/utilidades/supabase';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

const rpc = async (nombre, parametros) => unwrap(await supabase.rpc(nombre, parametros));

export const listOrders = (companyId, { busqueda, filtro, pagina, tamano }) =>
  rpc('ventas_pagina_pedidos', {
    p_empresa: companyId, p_busqueda: busqueda.trim(), p_filtro: filtro, p_pagina: pagina, p_tamano: tamano,
  });

export const getOrder = (companyId, orderId) =>
  rpc('ventas_detalle_pedido', { p_empresa: companyId, p_pedido: orderId });

/* Cómo quedaría el pedido, sin guardarlo: precios, qué falta y si pide autorización. */
export const reviewOrder = (companyId, datos) =>
  rpc('ventas_revisar_pedido', { p_empresa: companyId, p_datos: datos });

export const createOrder = (companyId, datos, solicitud) =>
  rpc('ventas_crear_pedido', { p_empresa: companyId, p_datos: datos, p_solicitud: solicitud });

export const answerOrder = (companyId, orderId, aprobar, motivo, confirmaLimite) =>
  rpc('ventas_autorizar_pedido', {
    p_empresa: companyId, p_pedido: orderId, p_aprobar: aprobar, p_motivo: motivo, p_confirma_limite: confirmaLimite,
  });

export const cancelOrder = (companyId, orderId, motivo) =>
  rpc('ventas_cancelar_pedido', { p_empresa: companyId, p_pedido: orderId, p_motivo: motivo });

export const manufactureMissing = (companyId, orderId, depositoId, fecha, solicitud) =>
  rpc('ventas_fabricar_faltante', {
    p_empresa: companyId, p_pedido: orderId, p_lineas: null, p_deposito: depositoId, p_fecha: fecha || null,
    p_solicitud: solicitud,
  });

export const writeOffReserved = (companyId, datos, solicitud) =>
  rpc('ventas_dar_de_baja_apartado', {
    p_empresa: companyId, p_item: datos.itemId, p_deposito: datos.depositoId, p_cantidad: datos.cantidad,
    p_motivo: datos.motivo, p_solicitud: solicitud, p_lote: datos.lote || null, p_vencimiento: datos.vencimiento || null,
  });

export const listsForCustomer = (companyId, customerId) =>
  rpc('ventas_listas_para_cliente', { p_empresa: companyId, p_cliente: customerId });

export const saveSalesOptions = (companyId, opciones) =>
  rpc('ventas_guardar_opciones', { p_empresa: companyId, p_opciones: opciones });

/* Un renglón guardado de un producto sin cargar, como se vuelve a enviar. */
export const sueltoDe = (l) => ({
  descripcion: l.item_nombre, unidad: l.unidad_simbolo || 'un', precio: Number(l.precio_unitario),
  impuesto_porcentaje: Number(l.impuesto_porcentaje ?? 21),
});

/* Una cotización con sus productos por identificador, para pasarla a pedido o copiarla. */
export async function getQuoteSource(companyId, quoteId) {
  const [cabecera, lineas, pedidos] = await Promise.all([
    supabase.from('ventas_presupuestos')
      .select('id, numero, cliente_id, estado, vigente_hasta')
      .eq('empresa_id', companyId).eq('id', quoteId).maybeSingle(),
    supabase.from('ventas_presupuestos_lineas')
      .select('linea, item_id, item_nombre, unidad_simbolo, impuesto_porcentaje, cantidad, descuento_porcentaje, descuento_motivo, precio_unitario, precio_unitario_lista')
      .eq('empresa_id', companyId).eq('presupuesto_id', quoteId).order('linea').limit(200),
    supabase.from('ventas_pedidos')
      .select('id, numero, estado')
      .eq('empresa_id', companyId).eq('presupuesto_id', quoteId).order('numero').limit(50),
  ]);
  const quote = unwrap(cabecera);
  if (!quote) throw new Error('No se encontró la cotización');
  const historial = unwrap(pedidos);
  return {
    ...quote,
    lineas: unwrap(lineas),
    pedidos: historial,
    // Solo hay un pedido vigente por cotización; uno entregado o cerrado también cuenta.
    pedido: historial.find((p) => ['por_autorizar', 'confirmado', 'entregado', 'cerrado'].includes(p.estado)) ?? null,
  };
}
