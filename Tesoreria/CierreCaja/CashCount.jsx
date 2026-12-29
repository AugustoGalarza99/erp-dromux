import { useState } from "react";
import { Plus, X } from "lucide-react";
import { money } from "../financeHelpers";
import { billsTotal, loadBills, saveBills } from "./cashClosingUtils";

let rowId = 0;
const newRow = (value = "") => ({ id: (rowId += 1), value, qty: "" });

// Estado inicial del conteo. En el banco solo se escribe el saldo; en efectivo se arranca contando billetes.
export function initialCount(dealershipId, entity) {
  const isCash = entity.entity_type === "cash_box";
  return {
    mode: isCash ? "bills" : "total",
    total: "",
    rows: isCash ? loadBills(dealershipId, entity.currency).map((value) => newRow(value)) : [],
  };
}

// Lo contado como número, o null si todavía no se cargó nada.
export function countedValue(count) {
  if (count.mode === "bills") {
    return count.rows.some((row) => row.qty !== "") ? billsTotal(count.rows) : null;
  }
  return count.total === "" ? null : Math.round(Number(count.total) * 100) / 100;
}

export function countDetail(count) {
  if (count.mode !== "bills") return { mode: "total" };
  return {
    mode: "bills",
    bills: count.rows
      .filter((row) => Number(row.qty) > 0 && Number(row.value) > 0)
      .map((row) => ({ value: Number(row.value), qty: Math.floor(Number(row.qty)) })),
  };
}

export default function CashCount({ dealershipId, entity, count, onChange }) {
  const [editBills, setEditBills] = useState(false);
  const isCash = entity.entity_type === "cash_box";
  const counted = countedValue(count);

  const updateRows = (rows, remember) => {
    onChange({ ...count, rows });
    if (remember) {
      saveBills(dealershipId, entity.currency, rows.map((row) => Number(row.value)).filter((value) => value > 0));
    }
  };
  const updateRow = (id, patch, remember) =>
    updateRows(count.rows.map((row) => (row.id === id ? { ...row, ...patch } : row)), remember);

  return (
    <div className="fin-cashCount">
      {isCash && (
        <div className="fin-cashSwitch">
          <button type="button" className={count.mode === "bills" ? "active" : ""} onClick={() => onChange({ ...count, mode: "bills" })}>
            Contar billetes
          </button>
          <button type="button" className={count.mode === "total" ? "active" : ""} onClick={() => onChange({ ...count, mode: "total" })}>
            Escribir el total
          </button>
        </div>
      )}

      {count.mode === "bills" ? (
        <>
          {count.rows.map((row) => (
            <div className="fin-cashBill" key={row.id}>
              {editBills ? (
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  aria-label="Valor del billete"
                  value={row.value}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => updateRow(row.id, { value: e.target.value }, true)}
                />
              ) : (
                <strong>{money(row.value, entity.currency)}</strong>
              )}
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                placeholder="Cant."
                aria-label={`Cantidad de billetes de ${row.value}`}
                value={row.qty}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => updateRow(row.id, { qty: e.target.value.replace(/\D/g, "") })}
              />
              {editBills ? (
                <button type="button" className="fin-cashIcon" aria-label="Quitar billete" onClick={() => updateRows(count.rows.filter((item) => item.id !== row.id), true)}>
                  <X size={16} />
                </button>
              ) : (
                <span>{money(billsTotal([row]), entity.currency)}</span>
              )}
            </div>
          ))}
          <div className="fin-cashLinks">
            {editBills && (
              <button type="button" onClick={() => updateRows([...count.rows, newRow()])}>
                <Plus size={14} /> Agregar billete
              </button>
            )}
            <button type="button" onClick={() => setEditBills((value) => !value)}>
              {editBills ? "Listo" : "Cambiar billetes"}
            </button>
          </div>
        </>
      ) : (
        <div className="fin-field">
          <label>{isCash ? "¿Cuánta plata hay?" : "Saldo que muestra el banco"}</label>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min={isCash ? "0" : undefined}
            value={count.total}
            onWheel={(e) => e.currentTarget.blur()}
            onChange={(e) => onChange({ ...count, total: e.target.value })}
          />
        </div>
      )}

      <div className="fin-cashTotal">
        <span>Contaste</span>
        <strong>{counted === null ? "—" : money(counted, entity.currency)}</strong>
      </div>
    </div>
  );
}
