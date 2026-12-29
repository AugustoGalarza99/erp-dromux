import { supabase } from "../../../supabaseClient";
import { fetchAllFinanceRows } from "../financeHelpers";

/*
 * "Qué cambió después del cierre". Solo lee.
 * Ojo (trampa 5 del anexo): en el registro de cambios, created_by_name es quien CREÓ el movimiento, no quien lo
 * editó o borró. Por eso solo se nombra al autor de una edición cuando está en edited_by_name.
 * El saldo a la fecha de cierre arrastra todo lo anterior: también se miran los movimientos con fecha previa al período.
 */

const MOVEMENT_SELECT =
  "id, movement_date, concept, amount, direction, status, created_at, created_by_name, updated_at, edited_at, edited_by_name";

const after = (value, limit) => Boolean(value) && new Date(value) > new Date(limit);

const BALANCE_FIELDS = ["amount", "direction", "status", "movement_date", "entity_id"];

const describe = (movement, what, when) => ({
  id: movement.id,
  date: movement.movement_date,
  concept: movement.concept || "Sin concepto",
  amount: Number(movement.amount || 0),
  direction: movement.direction,
  pending: movement.status !== "posted",
  what,
  when,
});

export async function fetchClosingChanges(dealershipId, closing) {
  const counts = (date) => date <= closing.period_to;

  const logQuery = (action, column) => () =>
    supabase
      .from("finance_movement_logs")
      .select("id, movement_id, action, payload, created_at")
      .eq("dealership_id", dealershipId)
      .eq("action", action)
      .eq(column, closing.entity_id)
      .gt("created_at", closing.closed_at)
      .order("created_at")
      .order("id");

  const [movements, deleted, updated] = await Promise.all([
    fetchAllFinanceRows(
      () =>
        supabase
          .from("finance_movements")
          .select(MOVEMENT_SELECT)
          .eq("dealership_id", dealershipId)
          .eq("entity_id", closing.entity_id)
          .lte("movement_date", closing.period_to)
          .or(`created_at.gt.${closing.closed_at},updated_at.gt.${closing.closed_at}`)
          .order("movement_date")
          .order("id"),
      "Movimientos posteriores al cierre"
    ),
    fetchAllFinanceRows(logQuery("deleted", "payload->>entity_id"), "Movimientos borrados"),
    fetchAllFinanceRows(logQuery("updated", "payload->old->>entity_id"), "Movimientos modificados"),
  ]);

  // Los movimientos que generó este mismo cierre no cuentan.
  const { data: own, error } = await supabase
    .from("finance_movements")
    .select("id")
    .eq("dealership_id", dealershipId)
    .eq("source_module", "cierre_caja")
    .eq("source_id", closing.id);
  if (error) throw error;
  const seen = new Set((own || []).map((row) => row.id));

  const changes = [];
  for (const movement of movements) {
    if (seen.has(movement.id)) continue;
    // De antes del período solo interesa lo cargado después; sus ediciones se revisan más abajo.
    if (movement.movement_date < closing.period_from && !after(movement.created_at, closing.closed_at)) continue;
    seen.add(movement.id);
    let what;
    if (after(movement.created_at, closing.closed_at)) {
      what = `Cargado después${movement.created_by_name ? ` por ${movement.created_by_name}` : ""}`;
    } else if (after(movement.edited_at, closing.closed_at) && movement.edited_by_name) {
      what = `Editado después por ${movement.edited_by_name}`;
    } else {
      what = "Modificado después (no queda registrado quién)";
    }
    changes.push(describe(movement, what, after(movement.created_at, closing.closed_at) ? movement.created_at : movement.updated_at));
  }

  for (const log of deleted) {
    const movement = log.payload;
    if (!movement || seen.has(log.movement_id) || !counts(movement.movement_date)) continue;
    seen.add(log.movement_id);
    changes.push(describe(movement, "Borrado después (no queda registrado quién)", log.created_at));
  }

  // Ediciones que mueven el saldo y todavía no aparecieron: pasados a otra caja o fecha, o anteriores al período.
  for (const log of updated) {
    const old = log.payload?.old;
    const next = log.payload?.new;
    if (!old || !next || seen.has(log.movement_id) || !counts(old.movement_date)) continue;
    if (BALANCE_FIELDS.every((field) => String(old[field]) === String(next[field]))) continue;
    seen.add(log.movement_id);
    let what = "Modificado después (no queda registrado quién)";
    if (next.entity_id !== old.entity_id) what = "Pasado a otra caja (no queda registrado quién)";
    else if (!counts(next.movement_date)) what = "Cambiado a una fecha posterior al cierre (no queda registrado quién)";
    else if (after(next.edited_at, closing.closed_at) && next.edited_by_name) what = `Editado después por ${next.edited_by_name}`;
    changes.push(describe(old, what, log.created_at));
  }

  return changes;
}
