import { supabase } from '../../../compartido/utilidades/supabase';

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

export async function documentSettings(company) {
  return unwrap(
    await supabase
      .from('produccion_documentos_config')
      .select('logo_data:logo, document_code:documento_codigo, revision, observation_labels:observaciones_etiquetas, controls:controles, updated_at:actualizado_en')
      .eq('empresa_id', company)
      .maybeSingle(),
  );
}

export async function saveDocumentSettings(company, form) {
  return unwrap(
    await supabase.rpc('save_production_document_settings', {
      p_company: company,
      p_logo: form.logo_data,
      p_code: form.document_code,
      p_revision: form.revision,
      p_labels: form.labels
        .split('\n')
        .map((label) => label.trim())
        .filter(Boolean),
    }),
  );
}

/* Controles que la hoja de producción deja para anotar: [{ nombre, unidad, referencia, activo }]. */
export async function saveDocumentControls(company, controls) {
  return unwrap(
    await supabase.rpc('produccion_guardar_controles_documento', {
      p_empresa: company,
      p_controles: controls.map(({ nombre, unidad, referencia, activo }) => ({ nombre, unidad, referencia, activo })),
    }),
  );
}

export async function packagingTypes(company, page = 0, search = '', { soloActivos = false } = {}) {
  let query = supabase
    .from('produccion_tipos_envase')
    .select('id, name:nombre, capacity:capacidad, unit_id:unidad_id, active:activo, item_envase_id, unit:stock_unidades!produccion_tipos_envase_empresa_id_unidad_id_fkey(id,name:nombre,symbol:simbolo)', {
      count: 'exact',
    })
    .eq('empresa_id', company)
    .order('nombre')
    .order('id')
    .range(page * 25, page * 25 + 24);
  if (search.trim()) query = query.ilike('nombre', `%${search.trim()}%`);
  if (soloActivos) query = query.eq('activo', true);
  const { data, count, error } = await query;
  if (error) throw error;
  return { rows: data ?? [], count: count ?? 0 };
}

export async function savePackaging(company, form) {
  return unwrap(
    await supabase.rpc('save_production_packaging_type', {
      p_company: company,
      p_id: form.id || null,
      p_name: form.name,
      p_capacity: form.capacity,
      p_unit: form.unit_id,
      p_active: form.active,
    }),
  );
}

/* La base puede no tener todavía el cambio 011: en ese caso la función nueva no existe. */
const functionMissing = (error) =>
  error?.code === 'PGRST202' || error?.code === '42883';

/* Etapas (semielaborados) que se crearían. Devuelve null si la base aún no las admite. */
export async function previewStages(company, product, quantity) {
  const { data, error } = await supabase.rpc('produccion_previsualizar_etapas', {
    p_empresa: company,
    p_producto: product,
    p_cantidad: quantity,
  });
  if (functionMissing(error)) return null;
  if (error) throw error;
  return data ?? [];
}

/*
 * Materiales de todos los niveles, fabricando cada semielaborado como en las órdenes por etapas.
 * Devuelve null si la base aún no tiene el cambio 013.
 */
export async function availabilityByStages(company, product, quantity) {
  const { data, error } = await supabase.rpc('produccion_disponibilidad_por_etapas', {
    p_empresa: company,
    p_producto: product,
    p_cantidad: quantity,
  });
  if (functionMissing(error)) return null;
  if (error) throw error;
  // Mismas claves que la consulta de la fórmula directa, para mostrarlas igual.
  return {
    formula_version: data.version_formula,
    quantity: data.cantidad,
    lines: (data.materiales ?? []).map((material) => ({
      item_id: material.item_id,
      item_code: material.codigo,
      item_name: material.nombre,
      unit_symbol: material.unidad,
      required: material.requerido,
      infinite_stock: material.stock_infinito,
      physical: material.fisico,
      usable: material.utilizable,
      reserved: material.reservado,
      free: material.libre,
      locations: (material.ubicaciones ?? []).map((slot) => ({
        warehouse_id: slot.deposito_id,
        warehouse_name: slot.deposito,
        lot_code: slot.lote,
        expires_on: slot.vence,
        physical: slot.fisico,
        free: slot.libre,
      })),
      used_in: material.usado_en,
    })),
    stages: data.etapas ?? [],
  };
}

export async function createWorkOrderWithStages(company, values, request) {
  return unwrap(
    await supabase.rpc('produccion_crear_orden_con_etapas', {
      p_empresa: company,
      p_producto: values.productId,
      p_cantidad: values.quantity,
      p_deposito: values.warehouseId,
      p_fecha: values.dueOn || null,
      p_nota: values.note.trim(),
      p_solicitud: request,
      p_plan: values.planId || null,
      p_opciones: values.workOptions ?? { packaging: [], observations: {} },
    }),
  );
}

/* Cancela la orden y sus etapas en cola sin material. Devuelve { cancelled, active: [números] }. */
export async function cancelJobWithStages(company, job, reason) {
  return unwrap(
    await supabase.rpc('produccion_cancelar_orden_con_etapas', {
      p_empresa: company,
      p_orden: job,
      p_motivo: reason.trim(),
    }),
  );
}

export async function createWorkOrder(company, values, request, finish = null) {
  return unwrap(
    await supabase.rpc('create_production_work_order', {
      p_company: company,
      p_product: values.productId,
      p_quantity: values.quantity,
      p_warehouse: values.warehouseId,
      p_due: values.dueOn || null,
      p_note: values.note.trim(),
      p_request: request,
      p_plan: values.planId || null,
      p_options: values.workOptions ?? { packaging: [], observations: {} },
      p_finish: finish,
    }),
  );
}
