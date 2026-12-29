import { supabase } from '../../../compartido/utilidades/supabase';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

const rpc = async (nombre, parametros) => unwrap(await supabase.rpc(nombre, parametros));

// Solo se cambian los datos que vienen. Sin id es un cliente nuevo.
export const saveCustomer = (companyId, customerId, datos) =>
  rpc('ventas_guardar_cliente', { p_empresa: companyId, p_cliente: customerId ?? null, p_datos: datos });

export const deleteCustomer = (companyId, customerId) =>
  rpc('ventas_eliminar_cliente', { p_empresa: companyId, p_cliente: customerId });

/* Las listas que un cliente puede usar además de la principal. */
export async function listExtraPriceLists(companyId) {
  const todas = [];
  for (;;) {
    const tanda = unwrap(await supabase.from('ventas_clientes_listas')
      .select('cliente_id, lista_id:lista_precio_id')
      .eq('empresa_id', companyId)
      .order('cliente_id')
      .order('lista_precio_id')
      .range(todas.length, todas.length + 999));
    todas.push(...tanda);
    if (tanda.length < 1000) return todas;
  }
}

export async function listCustomerTypes(companyId) {
  return unwrap(await supabase.from('ventas_clientes_tipos')
    .select('id, nombre, lista_id:lista_precio_id, activo')
    .eq('empresa_id', companyId)
    .order('nombre')
    .limit(200));
}

export const saveCustomerType = (companyId, { id, nombre, lista_id: listaId, activo }) =>
  rpc('ventas_guardar_tipo_cliente', {
    p_empresa: companyId, p_tipo: id ?? null, p_nombre: nombre, p_lista: listaId || null, p_activo: activo,
  });

export const deleteCustomerType = (companyId, typeId) =>
  rpc('ventas_eliminar_tipo_cliente', { p_empresa: companyId, p_tipo: typeId });

export const listSellers = (companyId) => rpc('ventas_personas', { p_empresa: companyId });

export const getSalesOptions = (companyId) => rpc('ventas_opciones', { p_empresa: companyId });

export const getCustomerSituation = (companyId, customerId) =>
  rpc('ventas_situacion_cliente', { p_empresa: companyId, p_cliente: customerId });
