import { useMemo, useState } from "react";
import CashFlowChart from "./CashFlowChart";
import { formatDate, fullMoney } from "./cashFlowUtils";

/*
 * "¿Y si…?": probás una compra, un gasto o un ingreso en una fecha y ves cómo se mueve la línea.
 * NO guarda nada y no escribe en la base: toma la línea que ya calculó la base y le suma o resta el importe
 * desde esa fecha en adelante. Informa lo que pasaría con lo cargado; no aconseja.
 */

export default function CashFlowWhatIf({ currency, today, until, data, history }) {
  const [direction, setDirection] = useState("out");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [selected, setSelected] = useState(null);

  const line = data.line || [];
  const reserve = Number(data.reserve || 0);
  const value = Number(amount);
  const valid = Number.isFinite(value) && value > 0 && date >= today && date <= until;

  const result = useMemo(() => {
    if (!valid) return null;
    const signed = direction === "in" ? value : -value;
    const rows = line.map((row) => ({ date: row.date, balance: Number(row.balance) + (row.date >= date ? signed : 0) }));
    if (!rows.length) return null;
    const start = Number(data.cash) + (date <= today ? signed : 0);
    let min = rows[0];
    rows.forEach((row) => {
      if (row.balance < min.balance) min = row;
    });
    const short = rows.find((row) => row.balance < 0);
    return { rows, start, min, short, available: Math.max(0, min.balance - reserve) };
  }, [valid, direction, value, date, line, data.cash, today, reserve]);

  const clear = () => {
    setAmount("");
    setDate(today);
    setDirection("out");
  };

  const baseShort = data.short_date;
  const sentence = (() => {
    if (!result) return "";
    if (result.short) {
      const miss = Math.abs(result.min.balance);
      if (result.short.date === result.min.date) return `Con esta prueba, el ${formatDate(result.short.date)} te faltarían ${fullMoney(miss, currency)}.`;
      return `Con esta prueba, el ${formatDate(result.short.date)} empezaría a faltarte plata. Lo más bajo: te faltarían ${fullMoney(miss, currency)} el ${formatDate(result.min.date)}.`;
    }
    if (reserve > 0 && result.min.balance < reserve) return `Con esta prueba no te faltaría plata, pero el ${formatDate(result.min.date)} quedarías por debajo de tu reserva (${fullMoney(reserve, currency)}).`;
    return "Con esta prueba y con lo cargado, no te faltaría plata en este plazo.";
  })();
  const tone = !result ? "" : result.short ? "danger" : reserve > 0 && result.min.balance < reserve ? "warn" : "ok";

  return (
    <section className="fin-flowCard fin-whatIf">
      <div className="fin-flowCardHead">
        <h4>¿Y si…?</h4>
      </div>
      <p className="fin-flowNote">
        Probá una compra, un gasto o un ingreso con su fecha y mirá cómo se mueve la línea. <b>Es solo una prueba: no se guarda nada ni se carga ningún movimiento.</b>
      </p>

      <div className="fin-whatIfForm">
        <div className="fin-cashSwitch fin-flowSwitch" role="group" aria-label="Tipo de prueba">
          <button type="button" className={direction === "out" ? "active" : ""} aria-pressed={direction === "out"} onClick={() => setDirection("out")}>
            Sale plata
          </button>
          <button type="button" className={direction === "in" ? "active" : ""} aria-pressed={direction === "in"} onClick={() => setDirection("in")}>
            Entra plata
          </button>
        </div>
        <label className="fin-field">
          <span>Importe ({currency === "USD" ? "dólares" : "pesos"})</span>
          <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Ej.: 5000000" />
        </label>
        <label className="fin-field">
          <span>Fecha</span>
          <input type="date" value={date} min={today} max={until} onChange={(event) => setDate(event.target.value || today)} />
        </label>
        <button type="button" className="fin-cashBtn light" onClick={clear} disabled={!amount && date === today && direction === "out"}>
          Borrar la prueba
        </button>
      </div>
      {amount && !valid && <p className="fin-flowNote neg">Poné un importe mayor a 0 y una fecha entre hoy ({formatDate(today)}) y el {formatDate(until)}.</p>}

      {result && (
        <>
          <p className={`fin-flowSentence ${tone}`}>{sentence}</p>
          <div className="fin-whatIfCompare">
            <div>
              <span>Sin la prueba</span>
              <strong className={Number(data.min_balance) < 0 ? "neg" : ""}>{fullMoney(data.min_balance, currency)}</strong>
              <small>Lo mínimo, el {formatDate(data.min_date)}{baseShort ? ` · te faltaría desde el ${formatDate(baseShort)}` : ""}</small>
              <small>Podrías usar: {fullMoney(data.available, currency)}</small>
            </div>
            <div className="sim">
              <span>Con la prueba</span>
              <strong className={result.min.balance < 0 ? "neg" : ""}>{fullMoney(result.min.balance, currency)}</strong>
              <small>Lo mínimo, el {formatDate(result.min.date)}</small>
              <small>Podrías usar: {fullMoney(result.available, currency)}</small>
            </div>
          </div>
          <CashFlowChart
            currency={currency}
            today={today}
            cash={Number(data.cash)}
            history={history}
            line={line}
            reserve={reserve}
            minDate={data.min_date}
            selected={selected}
            onSelect={setSelected}
            compare={{ start: result.start, rows: result.rows }}
          />
          <div className="fin-flowKey" aria-hidden="true">
            <span><i className="future" /> Como está hoy</span>
            <span><i className="compare" /> Con la prueba</span>
            {reserve > 0 && <span><i className="reserve" /> Reserva</span>}
          </div>
          <p className="fin-flowNote">Es información según lo cargado; no es un consejo de compra ni de inversión.</p>
        </>
      )}
      {!result && !amount && <p className="fin-flowHint">Escribí un importe para ver la línea con la prueba.</p>}
    </section>
  );
}
