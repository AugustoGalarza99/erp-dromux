import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { money } from "../financeHelpers";
import { THIRD_LIMIT_DAYS, formatDateAR, formatTotals, sumByCurrency } from "./checkUtils";

function AlertGroup({ tone, title, help, items, renderNote, onOpen }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 5);
  const totals = formatTotals(sumByCurrency(items.map((i) => i.check)));
  return (
    <div className={`fin-chkAlert ${tone}`}>
      <div className="fin-chkAlertHead">
        <AlertTriangle size={18} aria-hidden="true" />
        <div>
          <strong>
            {title} ({items.length})
          </strong>
          <small>Total: {totals}</small>
        </div>
      </div>
      <p>{help}</p>
      <ul>
        {shown.map((it) => (
          <li key={it.check.id}>
            <span>
              <strong>N° {it.check.number}</strong> · {money(it.check.amount, it.check.currency)} · vence{" "}
              {formatDateAR(it.check.due_date)}
              <em> · {renderNote(it)}</em>
            </span>
            <button type="button" className="mini-btn fin-btn-light" onClick={() => onOpen(it.check)}>
              Ver
            </button>
          </li>
        ))}
      </ul>
      {items.length > 5 && (
        <button type="button" className="fin-chkMore" onClick={() => setAll((v) => !v)}>
          {all ? "Ver menos" : `Ver los ${items.length}`}
        </button>
      )}
    </div>
  );
}

export default function CheckAlerts({ alerts, onOpen }) {
  const { ownOverdue, thirdSoon, thirdExpired } = alerts;
  if (!ownOverdue.length && !thirdSoon.length && !thirdExpired.length) return null;
  return (
    <div className="fin-chkAlerts">
      <AlertGroup
        tone="warn"
        title="Cheques propios vencidos sin marcar como pagados"
        help="Si ya se debitaron del banco, marcalos como pagados: hasta entonces la caja no los descontó y el flujo de fondos los cuenta como deuda de hoy."
        items={ownOverdue}
        renderNote={(it) => `hace ${it.daysLate} ${it.daysLate === 1 ? "día" : "días"}`}
        onOpen={onOpen}
      />
      <AlertGroup
        tone="warn"
        title={`Cheques de terceros cerca de los ${THIRD_LIMIT_DAYS} días`}
        help={`El plazo para presentar un cheque suele ser de ${THIRD_LIMIT_DAYS} días corridos desde su fecha de pago. Confirmalo con tu banco o contador. Depositalo o cobralo antes de que se pase.`}
        items={thirdSoon}
        renderNote={(it) => `quedan ${it.daysLeft} ${it.daysLeft === 1 ? "día" : "días"}`}
        onOpen={onOpen}
      />
      <AlertGroup
        tone="bad"
        title={`Cheques de terceros que pasaron los ${THIRD_LIMIT_DAYS} días`}
        help="Puede que el banco ya no los acepte. Revisalos con el cliente o con tu banco."
        items={thirdExpired}
        renderNote={(it) => `pasaron ${it.elapsed - THIRD_LIMIT_DAYS} días del plazo`}
        onOpen={onOpen}
      />
    </div>
  );
}
