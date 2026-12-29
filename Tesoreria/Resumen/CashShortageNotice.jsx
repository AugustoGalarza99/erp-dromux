import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../../supabaseClient";
import { formatDate, fullMoney } from "../FlujoFondos/cashFlowUtils";

/*
 * Aviso en Resumen: la próxima fecha en que, según lo cargado, faltaría plata (próximos 90 días).
 * Solo LEE lo que calcula la base (finance_cash_flow_v1). Si la persona no tiene permiso o falla, no muestra nada.
 */
export default function CashShortageNotice({ dealershipId }) {
  const [shortages, setShortages] = useState([]);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    setShortages([]);
    if (!dealershipId) return undefined;
    supabase
      .rpc("finance_cash_flow_v1", { p_dealership_id: dealershipId, p_days: 90 })
      .then(({ data, error }) => {
        if (!active || error || !data) return;
        const today = data.today;
        const list = Object.entries(data.currencies || {})
          .filter(([, value]) => value.short_date)
          .map(([currency, value]) => ({
            currency,
            date: value.short_date,
            missing: Math.abs(Number(value.min_balance)),
            minDate: value.min_date,
            today,
          }))
          .sort((a, b) => a.date.localeCompare(b.date));
        setShortages(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dealershipId]);

  if (shortages.length === 0) return null;
  const first = shortages[0];
  const names = { ARS: "pesos", USD: "dólares" };

  return (
    <div className="fin-closingNotice fin-shortageNotice" role="status">
      <div>
        <strong>
          {first.date === first.today
            ? `Hoy ya estás en negativo en ${names[first.currency] || first.currency}`
            : `El ${formatDate(first.date)} te empezaría a faltar plata en ${names[first.currency] || first.currency}`}
        </strong>
        <p>
          Lo más bajo: te faltarían {fullMoney(first.missing, first.currency)} el {formatDate(first.minDate)}. Según lo cargado, próximos 90 días.
          {shortages.length > 1 && ` También en ${shortages.slice(1).map((s) => names[s.currency] || s.currency).join(" y ")}.`}
        </p>
      </div>
      <button type="button" onClick={() => navigate("/admin/tesoreria/flujo-fondos")}>Ver el flujo</button>
    </div>
  );
}
