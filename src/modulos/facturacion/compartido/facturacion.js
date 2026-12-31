/* Datos de Facturación. El servidor decide permisos, importes, números y la marca «Facturado». */
import { supabase } from '../../../compartido/utilidades/supabase';

async function rpc(nombre, parametros) {
  const { data, error } = await supabase.rpc(nombre, parametros);
  if (error) throw error;
  return data;
}

export const getOpciones = (empresa) => rpc('facturacion_opciones', { p_empresa: empresa });

export const guardarOpciones = (empresa, datos) => rpc('facturacion_guardar_opciones', { p_empresa: empresa, p_datos: datos });

export const guardarPunto = (empresa, punto, datos) =>
  rpc('facturacion_guardar_punto_venta', { p_empresa: empresa, p_punto: punto, p_datos: datos });

export const eliminarPunto = (empresa, punto) =>
  rpc('facturacion_eliminar_punto_venta', { p_empresa: empresa, p_punto: punto });

export const paginaPorFacturar = (empresa, { busqueda = '', filtro = 'por_facturar', pagina = 0, tamano = 25 } = {}) =>
  rpc('facturacion_pagina_por_facturar', {
    p_empresa: empresa, p_busqueda: busqueda.trim(), p_filtro: filtro, p_pagina: pagina, p_tamano: tamano,
  });

export const paginaComprobantes = (empresa, { busqueda = '', estado = 'todos', desde, hasta, pagina = 0, tamano = 25 } = {}) =>
  rpc('facturacion_pagina_comprobantes', {
    p_empresa: empresa, p_busqueda: busqueda.trim(), p_estado: estado, p_desde: desde || null, p_hasta: hasta || null,
    p_pagina: pagina, p_tamano: tamano,
  });

export const getComprobante = (empresa, id) => rpc('facturacion_detalle', { p_empresa: empresa, p_comprobante: id });

export const revisarComprobante = (empresa, datos) => rpc('facturacion_revisar', { p_empresa: empresa, p_datos: datos });

/* Una venta sin cliente cargado: a quién se factura se puede indicar en el momento. */
export async function getVentaMostrador(empresa, venta) {
  const { data, error } = await supabase.from('ventas')
    .select('mostrador, nombre:cliente_nombre, documento_tipo:cliente_documento_tipo, documento:cliente_identificacion_fiscal')
    .eq('empresa_id', empresa).eq('id', venta).maybeSingle();
  if (error) throw error;
  return data?.mostrador ? data : null;
}

export const crearComprobante = (empresa, datos, solicitud) =>
  rpc('facturacion_crear', { p_empresa: empresa, p_datos: datos, p_solicitud: solicitud });

export const descartarComprobante = (empresa, id) =>
  rpc('facturacion_descartar', { p_empresa: empresa, p_comprobante: id });

export const reintentarCuenta = (empresa, id) =>
  rpc('facturacion_reintentar_cuenta', { p_empresa: empresa, p_comprobante: id });

export const getMarcas = (empresa, pedidos, ventas) =>
  rpc('facturacion_marcas', { p_empresa: empresa, p_pedidos: pedidos, p_ventas: ventas });

/*
 * Manda un comprobante a ARCA, o averigua qué pasó con uno ya mandado: la función del servidor
 * nunca emite dos veces. Devuelve { estado, mensaje }.
 */
export async function enviarAArca(empresa, comprobante) {
  const { data, error } = await supabase.functions.invoke('facturar-arca', {
    body: { empresa_id: empresa, comprobante_id: comprobante },
  });
  if (!error) return data;
  let cuerpo = null;
  try { cuerpo = await error.context?.json(); } catch { /* la respuesta no traía explicación */ }
  if (cuerpo?.mensaje) throw new Error(cuerpo.mensaje);
  throw new Error('No se pudo hablar con el servidor. Antes de hacer otro comprobante, volvé a consultar este: no se emite dos veces.');
}

export const getLibroIva = (empresa, desde, hasta) =>
  rpc('facturacion_libro_iva', { p_empresa: empresa, p_desde: desde, p_hasta: hasta });
