import { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  CERTAINTY_LABELS,
  WEEKDAY_SHORT,
  addDays,
  compactMoney,
  dayLabel,
  formatDate,
  fullMoney,
  monthKey,
  monthTitle,
  sourceInfo,
  weekdayIndex,
} from "./cashFlowUtils";

/*
 * Calendario, lista por día y listas aparte (vencido, sin fecha). Todo se LEE de lo que devuelve la base;
 * acá no se calcula ningún saldo. Solo se agrupan filas por fecha para mostrarlas.
 */

export function ItemRow({ item, currency, onOpen }) {
  const info = sourceInfo(item.source);
  const isIn = item.direction === "in";
  return (
    <li className={`fin-flowItem ${isIn ? "in" : "out"}`}>
      <div className="fin-flowItemMain">
        <strong>{item.label}</strong>
        <small>
          {info.label}
          {item.detail ? ` · ${item.detail}` : ""}
        </small>
        <div className="fin-flowTags">
          {item.certainty !== "confirmado" && <span className={`fin-flowTag ${item.certainty}`}>{CERTAINTY_LABELS[item.certainty]}</span>}
          {item.certainty === "vencido" && item.due_date && <span className="fin-flowTag plain">venció el {formatDate(item.due_date)}</span>}
          {item.scope === "personal" && <span className="fin-flowTag plain">Personal</span>}
        </div>
      </div>
      <div className="fin-flowItemSide">
        <b>
          {isIn ? "+" : "−"} {fullMoney(item.amount, currency)}
        </b>
        {info.button && (
          <button type="button" className="fin-flowGo" onClick={() => onOpen(item)}>
            {info.button} <ArrowUpRight size={14} />
          </button>
        )}
      </div>
    </li>
  );
}

// Detalle de un día (se abre al tocar el gráfico, el calendario o la lista).
export function DayDetail({ date, today, currency, dayRow, pastCash, items, onOpen, onClose }) {
  if (!date) return null;
  const isPast = date < today;
  return (
    <section className="fin-flowDay" id="fin-flow-day" aria-live="polite">
      <div className="fin-flowDayHead">
        <div>
          <h4>
            {dayLabel(date)} <small>{formatDate(date)}</small>
            {date === today && <span className="fin-flowTag plain">Hoy</span>}
          </h4>
          {isPast ? (
            <p>Día pasado. La plata al cierre de ese día era <b>{fullMoney(pastCash, currency)}</b>.</p>
          ) : (
            dayRow && (
              <p>
                Entra <b className="pos">{fullMoney(dayRow.in, currency)}</b> · Sale <b className="neg">{fullMoney(dayRow.out, currency)}</b> · Te queda{" "}
                <b className={Number(dayRow.balance) < 0 ? "neg" : ""}>{fullMoney(dayRow.balance, currency)}</b>
              </p>
            )
          )}
        </div>
        <button type="button" className="fin-cashIcon" aria-label="Cerrar detalle del día" onClick={onClose}>
          ×
        </button>
      </div>
      {!isPast &&
        (items.length ? (
          <ul className="fin-flowItems">
            {items.map((item) => (
              <ItemRow key={`${item.source}-${item.id}-${item.line_date}`} item={item} currency={currency} onOpen={onOpen} />
            ))}
          </ul>
        ) : (
          <p className="fin-flowEmpty">No hay nada cargado para este día.</p>
        ))}
    </section>
  );
}

// Calendario: un cuadro por mes, con lo que entra y sale cada día.
export function CashCalendar({ today, until, line, currency, selected, onSelect }) {
  const byDate = useMemo(() => new Map((line || []).map((row) => [row.date, row])), [line]);
  const months = useMemo(() => {
    const list = [];
    for (let key = today; key <= until; key = addDays(key, 1)) {
      const mk = monthKey(key);
      if (!list.includes(mk)) list.push(mk);
    }
    return list;
  }, [today, until]);

  return (
    <div className="fin-flowCalendar">
      {months.map((mk) => {
        const first = `${mk}-01`;
        const [year, month] = mk.split("-").map(Number);
        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const blanks = weekdayIndex(first);
        const cells = [];
        for (let i = 0; i < blanks; i += 1) cells.push(<span key={`b${i}`} className="fin-flowCell blank" />);
        for (let d = 1; d <= daysInMonth; d += 1) {
          const key = `${mk}-${String(d).padStart(2, "0")}`;
          const inRange = key >= today && key <= until;
          const row = byDate.get(key);
          if (!inRange) {
            cells.push(
              <span key={key} className="fin-flowCell out-of-range">
                <i>{d}</i>
              </span>,
            );
            continue;
          }
          const hasIn = row && Number(row.in) > 0;
          const hasOut = row && Number(row.out) > 0;
          const negative = row && Number(row.balance) < 0;
          cells.push(
            <button
              type="button"
              key={key}
              className={`fin-flowCell ${selected === key ? "selected" : ""} ${negative ? "negative" : ""} ${key === today ? "today" : ""}`}
              onClick={() => onSelect(key)}
              aria-pressed={selected === key}
              aria-label={`${dayLabel(key)}: entra ${row ? row.in : 0}, sale ${row ? row.out : 0}, queda ${row ? row.balance : 0}${negative ? ", no alcanza" : ""}`}
            >
              <i>{d}</i>
              {hasIn && <span className="in">▲ <em>{compactMoney(row.in, currency).replace(/^(US)?\$ /, "")}</em></span>}
              {hasOut && <span className="out">▼ <em>{compactMoney(row.out, currency).replace(/^(US)?\$ /, "")}</em></span>}
            </button>,
          );
        }
        return (
          <div key={mk} className="fin-flowMonth">
            <h5>{monthTitle(first)}</h5>
            <div className="fin-flowWeek">
              {WEEKDAY_SHORT.map((w, i) => (
                <b key={`${w}${i}`}>{w}</b>
              ))}
            </div>
            <div className="fin-flowGrid">{cells}</div>
          </div>
        );
      })}
      <p className="fin-flowLegend">▲ entra plata · ▼ sale plata · borde rojo: ese día no alcanza. Tocá un día para ver el detalle.</p>
    </div>
  );
}

// Lista por día: solo los días con algo.
export function DayList({ line, items, currency, selected, onSelect, onOpen }) {
  const [limit, setLimit] = useState(14);
  const grouped = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      if (!item.line_date) return;
      if (!map.has(item.line_date)) map.set(item.line_date, []);
      map.get(item.line_date).push(item);
    });
    return map;
  }, [items]);
  const rows = (line || []).filter((row) => grouped.has(row.date));
  if (!rows.length) return <p className="fin-flowEmpty">No hay nada con fecha en este plazo.</p>;
  return (
    <div className="fin-flowDays">
      {rows.slice(0, limit).map((row) => (
        <section key={row.date} className={`fin-flowDayBlock ${selected === row.date ? "selected" : ""}`}>
          <button type="button" className="fin-flowDayTitle" onClick={() => onSelect(row.date)}>
            <span>
              <strong>{dayLabel(row.date)}</strong> <small>{formatDate(row.date)}</small>
            </span>
            <span className={Number(row.balance) < 0 ? "neg" : ""}>Te queda {fullMoney(row.balance, currency)}</span>
          </button>
          <ul className="fin-flowItems">
            {grouped.get(row.date).map((item) => (
              <ItemRow key={`${item.source}-${item.id}-${item.line_date}`} item={item} currency={currency} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      ))}
      {rows.length > limit && (
        <button type="button" className="fin-cashBtn light" onClick={() => setLimit((n) => n + 14)}>
          Ver más días ({rows.length - limit} más)
        </button>
      )}
    </div>
  );
}

function Group({ title, note, items, currency, onOpen, tone }) {
  const [limit, setLimit] = useState(20);
  if (!items.length) return null;
  const total = items.reduce((sum, item) => sum + Number(item.amount), 0);
  return (
    <section className={`fin-flowAside ${tone || ""}`}>
      <div className="fin-flowAsideHead">
        <div>
          <h4>{title}</h4>
          <p>{note}</p>
        </div>
        <strong>{fullMoney(total, currency)}</strong>
      </div>
      <ul className="fin-flowItems">
        {items.slice(0, limit).map((item) => (
          <ItemRow key={`${item.source}-${item.id}-${item.due_date}`} item={item} currency={currency} onOpen={onOpen} />
        ))}
      </ul>
      {items.length > limit && (
        <button type="button" className="fin-cashBtn light" onClick={() => setLimit((n) => n + 20)}>
          Ver más ({items.length - limit} más)
        </button>
      )}
    </section>
  );
}

// Lo que no entra en la línea: vencido por cobrar, sin fecha y fechas imposibles.
export function AsideLists({ items, currency, laterIn, laterOut, onOpen }) {
  const overdueIn = items.filter((i) => i.direction === "in" && i.certainty === "vencido" && !i.line_date && !i.bad_date);
  const undatedIn = items.filter((i) => i.direction === "in" && i.certainty === "sin_fecha");
  const undatedOut = items.filter((i) => i.direction === "out" && i.certainty === "sin_fecha");
  const bad = items.filter((i) => i.bad_date);
  const nothing = !overdueIn.length && !undatedIn.length && !undatedOut.length && !bad.length;
  return (
    <div className="fin-flowAsides">
      <Group
        title="Vencido por cobrar"
        note="Cuotas y cheques que te deben y ya vencieron. No los contamos como plata segura."
        items={overdueIn}
        currency={currency}
        onOpen={onOpen}
        tone="warn"
      />
      <Group
        title="Te deben, sin fecha"
        note="Cuentas corrientes de clientes: no tienen fecha de cobro."
        items={undatedIn}
        currency={currency}
        onOpen={onOpen}
      />
      <Group
        title="Debés, sin fecha"
        note="Comisiones de venta sin pagar: no tienen fecha de pago."
        items={undatedOut}
        currency={currency}
        onOpen={onOpen}
      />
      <Group
        title="Fechas que parecen un error"
        note="Fecha a más de 10 años. Conviene corregirlas en su pantalla."
        items={bad}
        currency={currency}
        onOpen={onOpen}
        tone="warn"
      />
      {(Number(laterIn) > 0 || Number(laterOut) > 0) && (
        <p className="fin-flowNote">
          Después de este plazo: te entran {fullMoney(laterIn, currency)} y salen {fullMoney(laterOut, currency)}. No están en el gráfico.
        </p>
      )}
      {nothing && <p className="fin-flowEmpty">No hay nada vencido por cobrar ni sin fecha.</p>}
    </div>
  );
}

