import { supabase } from '../../../compartido/utilidades/supabase';

export async function getReplenishmentForecast(companyId) {
  const { data, error } = await supabase.rpc('erp_replenishment_forecast', {
    p_company: companyId,
  });

  if (error) throw error;
  return data ?? [];
}

/* Semielaborado con fórmula. Sin el cambio 013 la base no lo informa y todo se trata como compra. */
export const seFabrica = (row) => row.accion === 'fabricar';
