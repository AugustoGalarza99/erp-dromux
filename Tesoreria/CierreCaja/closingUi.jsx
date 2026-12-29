import { X } from "lucide-react";
import { money } from "../financeHelpers";

// Piezas compartidas por el cierre y el historial.

// Verde justo, rojo falta, azul sobra.
export function resultOf(difference, currency) {
  const value = Number(difference);
  if (value === 0) return { tone: "ok", title: "Caja justa", amount: money(0, currency) };
  if (value < 0) return { tone: "short", title: "Falta", amount: money(Math.abs(value), currency) };
  return { tone: "over", title: "Sobra", amount: money(value, currency) };
}

export function ResultBanner({ difference, currency }) {
  const result = resultOf(difference, currency);
  return (
    <div className={`fin-cashResult ${result.tone}`}>
      <span>{result.title}</span>
      <strong>{result.amount}</strong>
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children }) {
  return (
    <div className="fin-modalOverlay fin-cashOverlay">
      <div className="fin-modal fin-cashModal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="fin-cashModalHeader">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="fin-cashIcon" aria-label="Cerrar ventana" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
