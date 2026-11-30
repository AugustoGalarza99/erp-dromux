import { supabase } from '../utilidades/supabase';

/*
 * Logo de la empresa para los documentos (PDF). Devuelve '' si no hay o no se puede leer:
 * un documento siempre se puede imprimir, con el nombre de la empresa en lugar del logo.
 */
export async function logoDocumentos(company) {
  const { data, error } = await supabase.rpc('empresa_logo_documentos', { p_empresa: company });
  if (!error) return data ?? '';
  // Base sin el cambio 012: se usa el logo de documentos de producción, si el rol puede leerlo.
  const { data: config } = await supabase
    .from('produccion_documentos_config')
    .select('logo_data:logo')
    .eq('empresa_id', company)
    .maybeSingle();
  return config?.logo_data ?? '';
}
