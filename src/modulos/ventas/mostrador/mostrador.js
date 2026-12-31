import { supabase } from '../../../compartido/utilidades/supabase';

/*
 * Vende y cobra en un solo paso. Con la misma solicitud devuelve la venta ya hecha: nunca la repite.
 * Devuelve { venta_id, numero, total, recibo_id, recibo_numero }.
 */
export async function venderEnMostrador(empresa, datos, solicitud) {
  const { data, error } = await supabase.rpc('ventas_vender_mostrador', {
    p_empresa: empresa, p_datos: datos, p_solicitud: solicitud,
  });
  if (error) throw error;
  return data;
}
