import { supabase } from '../../../compartido/utilidades/supabase';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

const rpc = async (nombre, parametros) => unwrap(await supabase.rpc(nombre, parametros));

/* Clientes con saldo, lo vencido primero. */
export const pageDebtors = (companyId, { busqueda, filtro, marca, vendedor, pagina, tamano }) =>
  rpc('ventas_pagina_deudores', {
    p_empresa: companyId, p_busqueda: busqueda.trim(), p_filtro: filtro, p_marca: marca || null,
    p_vendedor: vendedor || null, p_pagina: pagina, p_tamano: tamano,
  });

export const getAccount = (companyId, customerId, { desde, hasta, pagina = 0 } = {}) =>
  rpc('ventas_cuenta_cliente', {
    p_empresa: companyId, p_cliente: customerId, p_desde: desde || null, p_hasta: hasta || null, p_pagina: pagina,
  });

export const getReceipt = (companyId, receiptId) =>
  rpc('ventas_detalle_recibo', { p_empresa: companyId, p_recibo: receiptId });

export const createReceipt = (companyId, datos, solicitud) =>
  rpc('ventas_registrar_recibo', { p_empresa: companyId, p_datos: datos, p_solicitud: solicitud });

export const cancelReceipt = (companyId, receiptId, motivo) =>
  rpc('ventas_anular_recibo', { p_empresa: companyId, p_recibo: receiptId, p_motivo: motivo.trim() });

export const applyCredit = (companyId, customerId, aplicaciones, solicitud) =>
  rpc('ventas_aplicar_a_favor', {
    p_empresa: companyId, p_cliente: customerId, p_aplicaciones: aplicaciones, p_solicitud: solicitud,
  });

export const refundMoney = (companyId, customerId, datos, solicitud) =>
  rpc('ventas_devolver_dinero', { p_empresa: companyId, p_cliente: customerId, p_datos: datos, p_solicitud: solicitud });

/* Para anotar a qué proveedor le pagó el cliente. Lo ve quien tiene permiso sobre proveedores. */
export async function listPaymentSuppliers(companyId) {
  return unwrap(await supabase.from('compras_proveedores')
    .select('id, name:nombre')
    .eq('empresa_id', companyId).eq('activo', true)
    .order('nombre').limit(1000));
}
