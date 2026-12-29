import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../../supabaseClient";
import { fetchAllFinanceRows } from "../financeHelpers";
import { addDays, argentinaToday, closingDateFor, effectiveSetting } from "../CierreCaja/cashClosingUtils";

/*
 * Aviso "tenés N cajas sin cerrar": cajas activas cuya fecha de cierre (según su frecuencia) ya pasó.
 * No cuenta las que nunca se abrieron, para no molestar a quien todavía no usa el cierre.
 */
export default function PendingClosingsNotice({ dealershipId }) {
  const [pending, setPending] = useState([]);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    setPending([]);
    if (!dealershipId) return undefined;

    const read = (table, columns, label) =>
      fetchAllFinanceRows(() => supabase.from(table).select(columns).eq("dealership_id", dealershipId).order("id"), label);

    Promise.all([
      read("finance_entities", "id, name, is_active", "Cajas"),
      read("finance_cash_closings", "id, entity_id, status, period_from, period_to", "Cierres"),
      read("finance_cash_settings", "id, entity_id, frequency, weekday, month_day", "Frecuencias"),
    ])
      .then(([entities, closings, settings]) => {
        if (!active) return;
        const today = argentinaToday();
        setPending(
          entities.filter((entity) => {
            if (!entity.is_active) return false;
            const own = closings.filter((row) => row.entity_id === entity.id && row.status !== "annulled");
            const open = own.find((row) => row.status === "open");
            const lastTo = own.map((row) => row.period_to).filter(Boolean).sort().pop();
            const from = open ? open.period_from : lastTo && addDays(lastTo, 1);
            if (!from) return false;
            const due = closingDateFor(effectiveSetting(settings, entity.id), from);
            return Boolean(due) && due < today;
          })
        );
      })
      .catch((error) => console.error("Error revisando cierres pendientes:", error));

    return () => {
      active = false;
    };
  }, [dealershipId]);

  if (pending.length === 0) return null;

  return (
    <div className="fin-closingNotice">
      <div>
        <strong>Tenés {pending.length} {pending.length === 1 ? "caja" : "cajas"} sin cerrar</strong>
        <p>{pending.map((entity) => entity.name).join(" · ")}</p>
      </div>
      <button type="button" onClick={() => navigate("/admin/tesoreria/cierre-caja")}>Ir a cerrar</button>
    </div>
  );
}
