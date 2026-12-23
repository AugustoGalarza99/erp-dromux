import { supabase } from '../../../../compartido/utilidades/supabase';
import { todasLasPaginas } from '../../../../compartido/utilidades/paginas';
import { listFormulas, listProductionItems, saveFormulaWithProcesses } from '../../compartido/production';

/* Lo que hace falta para revisar el archivo. No trae ningún costo, solo si falta. */
export async function leerCatalogo(companyId) {
  const [items, unidades, archivadas, formulas, conCosto] = await Promise.all([
    todasLasPaginas(() => supabase
      .from('stock_items')
      .select('id, codigo, nombre, tipo_item, activo, unidad_id, usa_rendimiento, factor_rendimiento')
      .eq('empresa_id', companyId)
      .eq('archivado', false)
      .order('id')),
    todasLasPaginas(() => supabase
      .from('stock_unidades')
      .select('id, simbolo, nombre')
      .eq('empresa_id', companyId)
      .eq('activo', true)
      .order('id')),
    todasLasPaginas(() => supabase
      .from('produccion_formulas')
      .select('producto_id')
      .eq('empresa_id', companyId)
      .eq('archivado', true)
      .order('producto_id')),
    listFormulas(companyId),
    listProductionItems(companyId),
  ]);
  return {
    items,
    unidades,
    formulas,
    archivadas: new Set(archivadas.map((fila) => fila.producto_id)),
    sinCosto: new Set(conCosto.filter((item) => item.has_reference_cost === false).map((item) => item.id)),
  };
}

export function guardarFormula(companyId, formula) {
  const linea = ({ componentId, cantidad }) => ({ componentId, quantity: cantidad });
  return saveFormulaWithProcesses(companyId, formula.productId, formula.base, {
    lines: formula.lineas.map(linea),
    expectedVersion: formula.versionEsperada,
    loadUnitId: formula.unidadCargaId ?? '',
    yieldEnabled: formula.rendimiento,
    yieldFactor: formula.factor,
    useProcesses: formula.procesos.length > 0,
    processes: formula.procesos.map((proceso) => ({
      name: proceso.nombre,
      instructions: proceso.instrucciones,
      lines: proceso.lineas.map(linea),
    })),
  });
}
