import { supabase } from '../../../compartido/utilidades/supabase';

const rpc = async (nombre, parametros) => {
  const { data, error } = await supabase.rpc(nombre, parametros);
  if (error) throw error;
  return data;
};

export const PAPELES = { vendedor: 'Como vendedor', gerente: 'Como gerente', participacion: 'Participación' };

export const ESTADOS_LIQUIDACION = {
  sin_pagar: { nombre: 'Sin pagar', insignia: 'atencion' },
  pagada: { nombre: 'Pagada', insignia: 'bien' },
  anulada: { nombre: 'Anulada', insignia: 'urgente' },
};

export const getCommissionOptions = (empresa) => rpc('ventas_opciones_comisiones', { p_empresa: empresa });

export const saveCommissionOptions = (empresa, datos) =>
  rpc('ventas_guardar_opciones_comisiones', { p_empresa: empresa, p_datos: datos });

export const saveSeller = (empresa, persona, datos) =>
  rpc('ventas_guardar_vendedor', { p_empresa: empresa, p_persona: persona, p_datos: datos });

export const savePercentages = (empresa, porcentajes) =>
  rpc('ventas_guardar_porcentajes', { p_empresa: empresa, p_porcentajes: porcentajes });

export const getCommissionSummary = (empresa, { hasta, busqueda = '', pagina = 0, tamano = 25 }) =>
  rpc('ventas_resumen_comisiones', {
    p_empresa: empresa, p_hasta: hasta || null, p_busqueda: busqueda.trim(), p_pagina: pagina, p_tamano: tamano,
  });

export const getCommissionDetail = (empresa, persona, { hasta, filtro, busqueda = '', pagina = 0, tamano = 25 }) =>
  rpc('ventas_detalle_comisiones', {
    p_empresa: empresa, p_persona: persona, p_hasta: hasta || null, p_filtro: filtro,
    p_busqueda: busqueda.trim(), p_pagina: pagina, p_tamano: tamano,
  });

/* Ventas que quedaron sin vendedor: solo para quien ve las comisiones de todos. */
export const pageSalesWithoutSeller = (empresa, { busqueda = '', pagina = 0, tamano = 25 }) =>
  rpc('ventas_sin_vendedor', { p_empresa: empresa, p_busqueda: busqueda.trim(), p_pagina: pagina, p_tamano: tamano });

export const getSaleCommission = (empresa, venta) =>
  rpc('ventas_comision_de_venta', { p_empresa: empresa, p_venta: venta });

export const fixSaleCommission = (empresa, venta, vendedor, motivo) =>
  rpc('ventas_corregir_comision', { p_empresa: empresa, p_venta: venta, p_vendedor: vendedor || null, p_motivo: motivo.trim() });

/* personas: [{ persona_id, importe }] tal como se vieron: si algo cambió, el servidor no liquida. */
export const settleCommissions = (empresa, hasta, personas, solicitud) =>
  rpc('ventas_liquidar_comisiones', { p_empresa: empresa, p_hasta: hasta, p_personas: personas, p_solicitud: solicitud });

export const pageSettlements = (empresa, { estado, pagina, tamano }) =>
  rpc('ventas_pagina_liquidaciones', {
    p_empresa: empresa, p_persona: null, p_estado: estado, p_pagina: pagina, p_tamano: tamano,
  });

export const getSettlement = (empresa, liquidacion) =>
  rpc('ventas_detalle_liquidacion', { p_empresa: empresa, p_liquidacion: liquidacion });

export const paySettlement = (empresa, liquidacion, datos, solicitud) =>
  rpc('ventas_pagar_liquidacion', { p_empresa: empresa, p_liquidacion: liquidacion, p_datos: datos, p_solicitud: solicitud });

export const cancelSettlement = (empresa, liquidacion, motivo) =>
  rpc('ventas_anular_liquidacion', { p_empresa: empresa, p_liquidacion: liquidacion, p_motivo: motivo.trim() });

export const cancelSettlementPayment = (empresa, liquidacion, motivo) =>
  rpc('ventas_anular_pago_liquidacion', { p_empresa: empresa, p_liquidacion: liquidacion, p_motivo: motivo.trim() });
