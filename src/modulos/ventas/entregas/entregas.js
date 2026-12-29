import { supabase } from '../../../compartido/utilidades/supabase';

const rpc = async (nombre, parametros) => {
  const { data, error } = await supabase.rpc(nombre, parametros);
  if (error) throw error;
  return data;
};

/* Pedidos con algo por entregar, lo más urgente primero. Sin precios: la usa quien despacha. */
export const pageDeliveries = (companyId, { busqueda, filtro, pagina, tamano }) =>
  rpc('ventas_pagina_entregas', {
    p_empresa: companyId, p_busqueda: busqueda.trim(), p_filtro: filtro, p_pagina: pagina, p_tamano: tamano,
  });

/* Qué se puede entregar hoy de un pedido, desde dónde, y lo ya entregado. */
export const prepareDelivery = (companyId, orderId) =>
  rpc('ventas_preparar_entrega', { p_empresa: companyId, p_pedido: orderId });

export const deliverOrder = (companyId, orderId, datos, solicitud) =>
  rpc('ventas_entregar_pedido', { p_empresa: companyId, p_pedido: orderId, p_datos: datos, p_solicitud: solicitud });

export const confirmReceipt = (companyId, noteId, recibio) =>
  rpc('ventas_confirmar_recepcion', { p_empresa: companyId, p_remito: noteId, p_recibio: recibio });
