import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../../supabaseClient";
import { fetchAllFinanceRows } from "../financeHelpers";
import EvolutionChart, { SERIES } from "./EvolutionChart";
import { MONTHS, addDays, formatDate, fullMoney, monthKey } from "./cashFlowUtils";

/*
 * Evolución mes a mes y avance del mes.
 *  - La PLATA del pasado se reconstruye con los movimientos (finance_cash_history_v1).
 *  - Lo que te deben y lo que debés vienen de la foto diaria (finance_daily_snapshots, solo lectura). Esa foto
 *    existe desde el día de la migración; antes no hay datos y la pantalla lo dice.
 *  - Las barras del mes se arman leyendo las cuotas, proveedores, créditos y cheques que vencen este mes.
 */

const MONTHS_BACK = 12;

function monthsEndingAt(today) {
  const [year, month] = today.split("-").map(Number);
  const list = [];
  for (let back = MONTHS_BACK - 1; back >= 0; back -= 1) {
    const index = year * 12 + (month - 1) - back;
    const y = Math.floor(index / 12);
    const m = (index % 12) + 1;
    const key = `${y}-${String(m).padStart(2, "0")}`;
    const name = MONTHS[m - 1];
    list.push({
      key,
      label: m === 1 || back === MONTHS_BACK - 1 ? `${name.slice(0, 3)} ${String(y).slice(2)}` : name.slice(0, 3),
      title: back === 0 ? `${name} ${y} (hasta hoy)` : `Fin de ${name} ${y}`,
    });
  }
  return list;
}

// Último dato guardado dentro de ese mes (las filas vienen ordenadas por fecha).
function lastOfMonth(rows, key, field) {
  let found = null;
  rows.forEach((row) => {
    const date = row.date || row.snapshot_date;
    if (monthKey(date) === key) found = row[field];
  });
  return found === null || found === undefined ? null : Number(found);
}

const percent = (done, total) => (total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0);

function Bar({ title, done, total, currency, doneWord, note, empty }) {
  const pct = percent(done, total);
  return (
    <div className="fin-evoBar">
      <div className="fin-evoBarHead">
        <strong>{title}</strong>
        <span>{total > 0 ? `${pct}%` : "—"}</span>
      </div>
      {total > 0 ? (
        <>
          <div className="fin-evoTrack" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${title}: ${pct}%`}>
            <div className="fin-evoFill" style={{ width: `${pct}%` }} />
          </div>
          <small>
            {doneWord} {fullMoney(done, currency)} de {fullMoney(total, currency)}
          </small>
        </>
      ) : (
        <small>{empty}</small>
      )}
      {note && <small className="fin-evoNote">{note}</small>}
    </div>
  );
}

export default function CashFlowEvolution({ dealershipId, currency, today, cash, position }) {
  const [history, setHistory] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [firstSnapshot, setFirstSnapshot] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState({ cash: true, receivable: true, payable: true });
  const [selected, setSelected] = useState(null);
  const [showTable, setShowTable] = useState(false);

  useEffect(() => {
    let active = true;
    if (!dealershipId || !today) return undefined;
    setHistory(null);
    setProgress(null);
    const monthFrom = `${today.slice(0, 7)}-01`;
    const nextMonth = (() => {
      const [y, m] = today.split("-").map(Number);
      return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    })();
    const monthTo = addDays(nextMonth, -1);

    const read = (table, columns, label, filter) =>
      fetchAllFinanceRows(() => filter(supabase.from(table).select(columns).eq("dealership_id", dealershipId)).order("id"), label);

    Promise.all([
      supabase.rpc("finance_cash_history_v1", { p_dealership_id: dealershipId, p_from: addDays(today, -370), p_to: today }),
      supabase.from("finance_daily_snapshots").select("snapshot_date").eq("dealership_id", dealershipId).order("snapshot_date", { ascending: true }).limit(1),
      fetchAllFinanceRows(
        () =>
          supabase
            .from("finance_daily_snapshots")
            .select("snapshot_date, receivable, payable")
            .eq("dealership_id", dealershipId)
            .eq("currency", currency)
            .gte("snapshot_date", addDays(today, -370))
            .order("snapshot_date", { ascending: true }),
        "Fotos diarias",
      ),
      read("finance_installments", "id, total_amount, paid_amount, status, plan:finance_payment_plans(currency, status)", "Cuotas", (q) =>
        q.gte("due_date", monthFrom).lte("due_date", monthTo).neq("status", "cancelled"),
      ),
      read("finance_checks", "id, check_type, status, amount", "Cheques", (q) => q.gte("due_date", monthFrom).lte("due_date", monthTo).eq("currency", currency)),
      read("finance_supplier_expenses", "id, amount, balance_amount, status", "Proveedores", (q) =>
        q.gte("due_date", monthFrom).lte("due_date", monthTo).eq("currency", currency).neq("status", "cancelled"),
      ),
      read("finance_company_credit_installments", "id, amount, paid_amount, status, credit:finance_company_credits(currency, status)", "Cuotas de créditos", (q) =>
        q.gte("due_date", monthFrom).lte("due_date", monthTo).neq("status", "cancelled"),
      ),
    ])
      .then(([historyResult, firstResult, snapshotRows, installments, checks, expenses, creditInstallments]) => {
        if (!active) return;
        // El pasado es un adorno: si falla, la plata del pasado queda sin dato y el resto se dibuja igual.
        setHistory(historyResult.error ? [] : historyResult.data?.currencies?.[currency] || []);
        setFirstSnapshot(firstResult.data?.[0]?.snapshot_date || null);
        setSnapshots(snapshotRows);

        const sum = (rows, pick) => rows.reduce((acc, row) => acc + Number(pick(row) || 0), 0);
        const plans = installments.filter((row) => row.plan?.currency === currency && row.plan?.status !== "cancelled");
        const credits = creditInstallments.filter((row) => row.credit?.currency === currency && row.credit?.status !== "cancelled");
        const alive = (row) => !["cancelled", "rejected"].includes(row.status);
        const third = checks.filter((row) => row.check_type === "third_party" && alive(row));
        const own = checks.filter((row) => row.check_type === "own" && alive(row));
        setProgress({
          collectDue: sum(plans, (r) => r.total_amount),
          collectDone: sum(plans, (r) => Math.min(Number(r.paid_amount), Number(r.total_amount))),
          payDue: sum(expenses, (r) => r.amount) + sum(credits, (r) => r.amount),
          payDone: sum(expenses, (r) => Number(r.amount) - Number(r.balance_amount)) + sum(credits, (r) => Math.min(Number(r.paid_amount), Number(r.amount))),
          thirdDue: sum(third, (r) => r.amount),
          thirdDone: sum(third.filter((r) => ["cleared", "endorsed"].includes(r.status)), (r) => r.amount),
          ownDue: sum(own, (r) => r.amount),
          ownDone: sum(own.filter((r) => ["paid", "cleared"].includes(r.status)), (r) => r.amount),
        });
        setError("");
      })
      .catch((err) => {
        if (active) setError(err.message || "No se pudo leer la evolución");
      });

    return () => {
      active = false;
    };
  }, [dealershipId, currency, today]);

  const months = useMemo(() => {
    if (!history) return [];
    const nowKey = monthKey(today);
    return monthsEndingAt(today).map((month) => {
      const current = month.key === nowKey;
      return {
        ...month,
        cash: current ? Number(cash) : lastOfMonth(history, month.key, "cash"),
        receivable: current ? Number(position?.receivable ?? 0) : lastOfMonth(snapshots, month.key, "receivable"),
        payable: current ? Number(position?.payable ?? 0) : lastOfMonth(snapshots, month.key, "payable"),
      };
    });
  }, [history, snapshots, today, cash, position]);

  if (error) return <div className="fin-panel"><p className="fin-cashWarn">{error}</p></div>;
  if (!history || !progress) return <div className="fin-panel">Cargando la evolución…</div>;

  const toggle = (id) => setShown((prev) => ({ ...prev, [id]: !prev[id] }));
  const monthName = MONTHS[Number(today.slice(5, 7)) - 1];
  const hasDebtHistory = months.some((m, i) => i < months.length - 1 && m.receivable !== null);

  return (
    <div className="fin-flowEvolution">
      <section className="fin-flowCard">
        <div className="fin-flowCardHead">
          <h4>Mes a mes: plata, lo que te deben y lo que debés</h4>
          <button type="button" className="fin-flowGo" onClick={() => setShowTable((v) => !v)}>
            {showTable ? "Ver gráfico" : "Ver como tabla"}
          </button>
        </div>

        <div className="fin-evoToggles" role="group" aria-label="Qué líneas ver">
          {SERIES.map((s) => (
            <button key={s.id} type="button" className={shown[s.id] ? "active" : ""} aria-pressed={shown[s.id]} onClick={() => toggle(s.id)}>
              <i style={{ background: s.color }} /> {s.label}
            </button>
          ))}
        </div>

        {showTable ? (
          <div className="fin-flowTableWrap" tabIndex={0}>
            <table className="fin-flowTable">
              <thead>
                <tr>
                  <th>Mes</th>
                  {SERIES.map((s) => (
                    <th key={s.id}>{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.key}>
                    <td>{m.title}</td>
                    {SERIES.map((s) => (
                      <td key={s.id} className={Number(m[s.id]) < 0 ? "neg" : ""}>
                        {m[s.id] === null ? "sin dato" : fullMoney(m[s.id], currency)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EvolutionChart months={months} currency={currency} shown={shown} selected={selected} onSelect={setSelected} />
        )}

        <p className="fin-flowNote">
          {firstSnapshot ? (
            <>
              <b>Desde qué día hay datos de deudas:</b> {formatDate(firstSnapshot)}. Antes de esa fecha no se guardaba lo que te debían ni lo que debías, así que esas dos
              líneas no muestran nada hacia atrás (no es que fueran cero).{" "}
              {hasDebtHistory ? "Se van completando solas, un punto por mes." : "Hoy tienen un solo punto y se van a ir completando mes a mes."}
            </>
          ) : (
            <>Todavía no hay datos guardados de lo que te deben y lo que debés: se empiezan a guardar solos todas las noches.</>
          )}{" "}
          La plata del pasado se arma con los movimientos cargados; los cargados tarde pueden cambiarla. "Te deben" y "Debés" incluyen todo lo pendiente, tenga fecha o no, y los cheques.
        </p>
      </section>

      <section className="fin-flowCard">
        <div className="fin-flowCardHead">
          <h4>Cómo va {monthName}</h4>
        </div>
        <p className="fin-flowNote">De lo que vencía este mes (del 1 al último día), cuánto ya se cobró y cuánto ya se pagó. Cada fila se cuenta aparte para no repetir plata.</p>
        <div className="fin-evoBars">
          <Bar title="Cuotas cobradas" done={progress.collectDone} total={progress.collectDue} currency={currency} doneWord="Cobraste" empty="Este mes no vencen cuotas de planes de pago en esta moneda." />
          <Bar
            title="Proveedores y créditos pagados"
            done={progress.payDone}
            total={progress.payDue}
            currency={currency}
            doneWord="Pagaste"
            empty="Este mes no vencen deudas con proveedores ni cuotas de créditos en esta moneda."
          />
          <Bar
            title="Cheques de terceros"
            done={progress.thirdDone}
            total={progress.thirdDue}
            currency={currency}
            doneWord="Resueltos"
            note="Cuenta como resuelto el cheque cobrado o entregado a un proveedor."
            empty="Este mes no vencen cheques de terceros en esta moneda."
          />
          <Bar title="Cheques propios" done={progress.ownDone} total={progress.ownDue} currency={currency} doneWord="Pagados" empty="Este mes no vencen cheques propios en esta moneda." />
        </div>
        <p className="fin-flowNote">Si pagaste una deuda con un cheque propio que todavía no se debitó, la deuda figura pagada y el cheque, pendiente: por eso van en filas separadas y no se suman.</p>
      </section>
    </div>
  );
}
