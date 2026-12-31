import { supabase } from "../../../compartido/utilidades/supabase";
import { TIPOS_ITEM } from "../../../compartido/valores";

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

/* Quien despacha no puede leer la venta (tiene importes): el número y el cliente se piden aparte. */
async function completarVentas(companyId, notes) {
  const faltan = [...new Set(notes.filter((note) => note.sale_id && !note.sale).map((note) => note.sale_id))];
  if (!faltan.length) return notes;
  // Sin permiso de entregas no vuelve ninguna: el remito se muestra igual, sin esos datos.
  const datos = unwrap(await supabase.rpc("ventas_datos_de_remitos", { p_empresa: companyId, p_ventas: faltan }));
  const ventas = new Map(datos.map((venta) => [venta.id, {
    number: venta.numero, customer_name: venta.cliente_nombre, pedido_id: venta.pedido_id,
  }]));
  return notes.map((note) => (note.sale ? note : { ...note, sale: ventas.get(note.sale_id) ?? null }));
}

export async function listDeliveryNotes(companyId) {
  const notes = unwrap(
    await supabase
      .from("stock_remitos")
      .select(
        `id, number:numero, kind:tipo, job_id:orden_id, sale_id:venta_id,
      sale:ventas(number:numero, customer_name:cliente_nombre, pedido_id, sales_order:ventas_pedidos!ventas_pedido_fkey(mark:marca)),
      recipient:destinatario, address:direccion_entrega, received_by:recibido_por,
      note:nota, status:estado, void_reason:motivo_anulacion, created_at:creado_en,
      delivery_note_lines:stock_remitos_lineas(line_no:linea, item_id, sale_line_no:venta_linea,
        item_code:item_codigo, item_name:item_nombre, unit_symbol:unidad_simbolo,
        warehouse_id:deposito_id, warehouse_name:deposito_nombre, lot_code:lote_codigo,
        quantity:cantidad)`,
      )
      .eq("empresa_id", companyId)
      .eq("archivado", false)
      .order("creado_en", { ascending: false })
      .limit(100),
  );
  return completarVentas(companyId, notes);
}

export async function issueDeliveryNote(companyId, values, requestId) {
  return unwrap(
    await supabase.rpc("issue_delivery_note", {
      p_company: companyId,
      p_kind: values.kind,
      p_job: values.jobId || null,
      p_recipient: values.recipient.trim(),
      p_note: values.note.trim(),
      p_lines: values.lines.map((line) => ({
        item_id: line.itemId,
        warehouse_id: line.warehouseId,
        lot_code: line.lotCode || null,
        quantity: line.quantity,
      })),
      p_request: requestId,
    }),
  );
}

export async function voidDeliveryNote(companyId, noteId, reason) {
  return unwrap(
    await supabase.rpc("void_delivery_note", {
      p_company: companyId,
      p_note: noteId,
      p_reason: reason.trim(),
    }),
  );
}

export async function listDeliveryItems(companyId) {
  return unwrap(
    await supabase
      .from("stock_items")
      .select(
        "id, code:codigo, name:nombre, item_type:tipo_item, track_lots:usa_lotes, infinite_stock:stock_infinito, units:stock_unidades!stock_items_unit_company_fk(symbol:simbolo)",
      )
      .eq("empresa_id", companyId)
      .eq("activo", true)
      .in("tipo_item", TIPOS_ITEM)
      .order("nombre")
      .limit(600),
  );
}

export async function issueSaleDeliveryNote(companyId, values, requestId) {
  return unwrap(
    await supabase.rpc("issue_sale_delivery_note", {
      p_company: companyId,
      p_sale: values.saleId,
      p_recipient: values.recipient.trim(),
      p_note: values.note.trim(),
      p_lines: values.lines.map((line) => ({
        line_no: line.line_no,
        quantity: line.quantity,
      })),
      p_request: requestId,
    }),
  );
}
