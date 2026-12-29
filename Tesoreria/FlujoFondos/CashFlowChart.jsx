import { useEffect, useMemo, useRef, useState } from "react";
import { compactMoney, formatDate, fullMoney, niceTicks, shortDate } from "./cashFlowUtils";

/*
 * Gráfico de línea hecho a mano (SVG), sin librerías.
 * Solo DIBUJA lo que manda la base: el pasado (finance_cash_history_v1) y lo que viene (finance_cash_flow_v1).
 * Tocar o pasar el mouse por un día muestra la plata de ese día; las flechas del teclado también.
 */

const COLORS = {
  past: "#64748b",
  future: "#257de0",
  danger: "#d92d2e",
  dangerFill: "rgba(236,70,71,0.10)",
  reserve: "#c2540a",
  compare: "#7c3aed",
  grid: "#e2e8f0",
  axis: "#64748b",
  ink: "#0f172a",
  surface: "#ffffff",
};

const MARGIN = { top: 18, right: 14, bottom: 28 };

function useWidth(ref) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return undefined;
    const update = () => setWidth(Math.round(ref.current.getBoundingClientRect().width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

// compare (opcional): la línea de la prueba "¿Y si…?" { start, rows:[{date,balance}] }. Solo se dibuja, no se guarda.
export default function CashFlowChart({ currency, today, cash, history, line, reserve, minDate, selected, onSelect, compare = null }) {
  const boxRef = useRef(null);
  const width = useWidth(boxRef);
  const [hover, setHover] = useState(null);

  // Un punto por día: primero lo que pasó (plata al cierre del día), después lo que viene (hoy incluido).
  const model = useMemo(() => {
    const past = (history || []).filter((p) => p.date < today).map((p) => ({ date: p.date, balance: Number(p.cash), kind: "past" }));
    const future = (line || []).map((p) => ({ date: p.date, balance: Number(p.balance), in: Number(p.in), out: Number(p.out), kind: "future" }));
    return [...past, ...future];
  }, [history, line, today]);

  const pastCount = model.filter((d) => d.kind === "past").length;
  const forecast = model.filter((d) => d.kind === "future");
  const total = model.length;
  const leftMargin = width < 480 ? 58 : 74;
  const height = width < 480 ? 280 : 340;
  const plotW = Math.max(width - leftMargin - MARGIN.right, 10);
  const plotH = height - MARGIN.top - MARGIN.bottom;

  const scale = useMemo(() => {
    const values = [
      ...model.map((d) => d.balance),
      Number(cash),
      0,
      Number(reserve || 0),
      ...(compare ? [compare.start, ...compare.rows.map((r) => r.balance)] : []),
    ];
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) max = min + 1;
    const pad = (max - min) * 0.08;
    if (min < 0) min -= pad;
    max += pad;
    return { min, max };
  }, [model, cash, reserve, compare]);

  const x = (i) => leftMargin + (total <= 1 ? 0 : (i / (total - 1)) * plotW);
  const y = (v) => MARGIN.top + (1 - (v - scale.min) / (scale.max - scale.min)) * plotH;
  const dayIndex = (date) => model.findIndex((d) => d.date === date);

  const todayX = x(pastCount);
  const ticks = niceTicks(scale.min, scale.max, width < 480 ? 3 : 4);

  // Línea escalonada: la plata cambia el día en que algo entra o sale. Arranca con la plata de hoy.
  let futurePath = "";
  if (forecast.length) {
    futurePath = `M ${x(pastCount)} ${y(cash)}`;
    let prev = Number(cash);
    forecast.forEach((d, k) => {
      const i = pastCount + k;
      futurePath += ` L ${x(i)} ${y(prev)} L ${x(i)} ${y(d.balance)}`;
      prev = d.balance;
    });
  }
  let comparePath = "";
  if (compare && compare.rows.length) {
    comparePath = `M ${x(pastCount)} ${y(compare.start)}`;
    let prevSim = Number(compare.start);
    compare.rows.forEach((d, k) => {
      const i = pastCount + k;
      comparePath += ` L ${x(i)} ${y(prevSim)} L ${x(i)} ${y(d.balance)}`;
      prevSim = d.balance;
    });
  }
  const compareAt = (date) => compare?.rows.find((r) => r.date === date)?.balance;
  const pastPath = [...model.filter((d) => d.kind === "past"), { balance: Number(cash) }]
    .map((d, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(d.balance)}`)
    .join(" ");

  // Fechas abajo: unas 4 a 7, según el ancho.
  const labelEvery = Math.max(1, Math.ceil(total / (width < 480 ? 4 : 7)));
  const xLabels = model.map((d, i) => ({ d, i })).filter(({ i }) => i % labelEvery === 0);

  const minIndex = minDate ? dayIndex(minDate) : -1;
  const activeDate = hover ?? selected;
  const activeIndex = activeDate ? dayIndex(activeDate) : -1;
  const activePoint = activeIndex >= 0 ? model[activeIndex] : null;

  const pointFromEvent = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left - leftMargin) / plotW;
    return model[Math.min(total - 1, Math.max(0, Math.round(ratio * (total - 1))))];
  };

  const onKeyDown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const base = activeIndex >= 0 ? activeIndex : pastCount;
    const next = Math.min(total - 1, Math.max(0, base + (event.key === "ArrowRight" ? 1 : -1)));
    onSelect(model[next].date);
  };

  const ariaLabel = `Gráfico de la plata en ${currency === "USD" ? "dólares" : "pesos"}, del ${formatDate(model[0]?.date)} al ${formatDate(
    model[total - 1]?.date,
  )}. Usá las flechas para recorrer los días.`;

  const tooltipLeft = activeIndex >= 0 ? Math.min(Math.max(x(activeIndex) - 90, 4), Math.max(width - 184, 4)) : 0;
  const dotColor = (value) => (value < 0 ? COLORS.danger : COLORS.future);

  return (
    <div className="fin-flowChartBox" ref={boxRef}>
      {width > 0 && total > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={ariaLabel}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerMove={(event) => event.pointerType === "mouse" && setHover(pointFromEvent(event).date)}
          onPointerLeave={() => setHover(null)}
          onPointerDown={(event) => {
            onSelect(pointFromEvent(event).date);
            if (event.pointerType !== "mouse") setHover(null);
          }}
          style={{ touchAction: "pan-y", display: "block" }}
        >
          <defs>
            <clipPath id={`flow-below-${currency}`}>
              <rect x={leftMargin} y={y(0)} width={plotW} height={Math.max(height - y(0), 0)} />
            </clipPath>
          </defs>

          {/* Zona roja: abajo de cero la plata no alcanza */}
          {scale.min < 0 && (
            <g>
              <rect x={leftMargin} y={y(0)} width={plotW} height={Math.max(MARGIN.top + plotH - y(0), 0)} fill={COLORS.dangerFill} />
              <text x={leftMargin + 8} y={Math.min(y(0) + 16, MARGIN.top + plotH - 4)} fontSize="12" fontWeight="700" fill={COLORS.danger}>
                ▼ Zona roja: no alcanza
              </text>
            </g>
          )}

          {/* Cuadrícula y eje vertical */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={leftMargin} x2={leftMargin + plotW} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#94a3b8" : COLORS.grid} strokeWidth={t === 0 ? 1.2 : 1} />
              <text x={leftMargin - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={COLORS.axis}>
                {compactMoney(t, currency)}
              </text>
            </g>
          ))}

          {/* Eje horizontal */}
          {xLabels.map(({ d, i }) => (
            <text key={`${d.date}-${i}`} x={x(i)} y={height - 8} textAnchor={i === 0 ? "start" : "middle"} fontSize="11" fill={COLORS.axis}>
              {shortDate(d.date)}
            </text>
          ))}

          {/* Reserva */}
          {reserve > 0 && (
            <g>
              <line x1={leftMargin} x2={leftMargin + plotW} y1={y(reserve)} y2={y(reserve)} stroke={COLORS.reserve} strokeWidth="1.5" strokeDasharray="6 4" />
              <text x={leftMargin + plotW - 4} y={y(reserve) - 5} textAnchor="end" fontSize="11" fontWeight="700" fill={COLORS.reserve}>
                Reserva {compactMoney(reserve, currency)}
              </text>
            </g>
          )}

          {/* Hoy */}
          <line x1={todayX} x2={todayX} y1={MARGIN.top} y2={MARGIN.top + plotH} stroke={COLORS.ink} strokeWidth="1.2" strokeDasharray="3 3" />
          <text x={todayX + (pastCount === 0 ? 4 : 0)} y={MARGIN.top - 5} textAnchor={pastCount === 0 ? "start" : "middle"} fontSize="11" fontWeight="800" fill={COLORS.ink}>
            Hoy
          </text>

          {/* Lo que pasó y lo que viene */}
          {pastCount > 0 && <path d={pastPath} fill="none" stroke={COLORS.past} strokeWidth="2" strokeLinejoin="round" />}
          <path d={futurePath} fill="none" stroke={COLORS.future} strokeWidth="2.5" strokeLinejoin="round" />
          {comparePath && <path d={comparePath} fill="none" stroke={COLORS.compare} strokeWidth="2.5" strokeDasharray="7 4" strokeLinejoin="round" />}
          {scale.min < 0 && <path d={futurePath} fill="none" stroke={COLORS.danger} strokeWidth="2.5" strokeLinejoin="round" clipPath={`url(#flow-below-${currency})`} />}

          {/* Punto más bajo */}
          {minIndex >= 0 && <circle cx={x(minIndex)} cy={y(model[minIndex].balance)} r="5" fill={dotColor(model[minIndex].balance)} stroke={COLORS.surface} strokeWidth="2" />}

          {/* Día elegido */}
          {activePoint && (
            <g>
              <line x1={x(activeIndex)} x2={x(activeIndex)} y1={MARGIN.top} y2={MARGIN.top + plotH} stroke={COLORS.axis} strokeWidth="1" />
              <circle cx={x(activeIndex)} cy={y(activePoint.balance)} r="5" fill={dotColor(activePoint.balance)} stroke={COLORS.surface} strokeWidth="2" />
            </g>
          )}
        </svg>
      )}

      {activePoint && width > 0 && (
        <div className="fin-flowTip" style={{ left: tooltipLeft }} aria-hidden="true">
          <small>
            {formatDate(activePoint.date)}
            {activePoint.kind === "past" ? " · pasado" : ""}
          </small>
          <strong className={activePoint.balance < 0 ? "neg" : ""}>{fullMoney(activePoint.balance, currency)}</strong>
          {activePoint.kind === "future" && (
            <>
              <span>Entra: {fullMoney(activePoint.in || 0, currency)}</span>
              <span>Sale: {fullMoney(activePoint.out || 0, currency)}</span>
              {compareAt(activePoint.date) !== undefined && (
                <span style={{ color: COLORS.compare, fontWeight: 700 }}>Con la prueba: {fullMoney(compareAt(activePoint.date), currency)}</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
