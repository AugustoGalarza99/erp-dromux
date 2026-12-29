import { useEffect, useMemo, useRef, useState } from "react";
import { compactMoney, fullMoney, niceTicks } from "./cashFlowUtils";

/*
 * Evolución mes a mes: tres líneas en la misma moneda y la misma escala (plata, lo que te deben, lo que debés).
 * SVG a mano, sin librerías. Solo dibuja lo que le pasan; no calcula nada de plata.
 * Los colores pasaron la prueba de daltonismo (validate_palette) y además cada línea tiene su propia forma de punto.
 */

export const SERIES = [
  { id: "cash", label: "Plata", color: "#257de0", shape: "circle" },
  { id: "receivable", label: "Te deben", color: "#0e8a6a", shape: "square" },
  { id: "payable", label: "Debés", color: "#b45309", shape: "diamond" },
];

const MARGIN = { top: 16, right: 16, bottom: 30 };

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

function Marker({ shape, cx, cy, color }) {
  const common = { fill: color, stroke: "#ffffff", strokeWidth: 2 };
  if (shape === "square") return <rect x={cx - 4.5} y={cy - 4.5} width="9" height="9" rx="1.5" {...common} />;
  if (shape === "diamond") return <path d={`M ${cx} ${cy - 6} L ${cx + 6} ${cy} L ${cx} ${cy + 6} L ${cx - 6} ${cy} Z`} {...common} />;
  return <circle cx={cx} cy={cy} r="5" {...common} />;
}

// months: [{ key, label, cash, receivable, payable }]  (valor nulo = no hay dato ese mes)
export default function EvolutionChart({ months, currency, shown, selected, onSelect }) {
  const boxRef = useRef(null);
  const width = useWidth(boxRef);
  const [hover, setHover] = useState(null);

  const leftMargin = width < 480 ? 58 : 74;
  const height = width < 480 ? 280 : 330;
  const plotW = Math.max(width - leftMargin - MARGIN.right, 10);
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const total = months.length;
  const active = SERIES.filter((s) => shown[s.id]);

  const scale = useMemo(() => {
    const values = [0];
    months.forEach((m) => active.forEach((s) => m[s.id] !== null && m[s.id] !== undefined && values.push(Number(m[s.id]))));
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) max = min + 1;
    const pad = (max - min) * 0.08;
    if (min < 0) min -= pad;
    return { min, max: max + pad };
  }, [months, active]);

  const x = (i) => leftMargin + (total <= 1 ? plotW / 2 : (i / (total - 1)) * plotW);
  const y = (v) => MARGIN.top + (1 - (v - scale.min) / (scale.max - scale.min)) * plotH;
  const ticks = niceTicks(scale.min, scale.max, width < 480 ? 3 : 4);
  // En pantallas angostas se muestra un mes de cada 3 (siempre el último) para que las fechas no se pisen.
  const showLabel = (i) => (width < 480 ? (total - 1 - i) % 3 === 0 : width < 640 ? (total - 1 - i) % 2 === 0 : true);
  const firstLabel = months.findIndex((_, i) => showLabel(i));

  // Cada línea se corta donde no hay dato: los meses sin dato no se rellenan con ceros.
  const pathFor = (id) => {
    let d = "";
    let pen = false;
    months.forEach((m, i) => {
      const v = m[id];
      if (v === null || v === undefined) {
        pen = false;
        return;
      }
      d += `${pen ? " L" : " M"} ${x(i)} ${y(Number(v))}`;
      pen = true;
    });
    return d.trim();
  };

  const activeIndex = hover ?? selected;
  const activeMonth = activeIndex !== null && activeIndex !== undefined ? months[activeIndex] : null;
  const indexFromEvent = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left - leftMargin) / plotW;
    return Math.min(total - 1, Math.max(0, Math.round(ratio * (total - 1))));
  };
  const onKeyDown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const base = activeIndex ?? total - 1;
    onSelect(Math.min(total - 1, Math.max(0, base + (event.key === "ArrowRight" ? 1 : -1))));
  };

  const tooltipLeft = activeMonth ? Math.min(Math.max(x(activeIndex) - 90, 4), Math.max(width - 184, 4)) : 0;
  const last = months[total - 1];
  const ariaLabel = `Gráfico de la evolución mes a mes en ${currency === "USD" ? "dólares" : "pesos"}: plata, lo que te deben y lo que debés. Usá las flechas para recorrer los meses.`;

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
          onPointerMove={(event) => event.pointerType === "mouse" && setHover(indexFromEvent(event))}
          onPointerLeave={() => setHover(null)}
          onPointerDown={(event) => {
            onSelect(indexFromEvent(event));
            if (event.pointerType !== "mouse") setHover(null);
          }}
          style={{ touchAction: "pan-y", display: "block" }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={leftMargin} x2={leftMargin + plotW} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#94a3b8" : "#e2e8f0"} strokeWidth={t === 0 ? 1.2 : 1} />
              <text x={leftMargin - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#64748b">
                {compactMoney(t, currency)}
              </text>
            </g>
          ))}

          {months.map((m, i) =>
            showLabel(i) ? (
              <text key={m.key} x={x(i)} y={height - 9} textAnchor={i === total - 1 ? "end" : i === 0 ? "start" : "middle"} fontSize="11" fill="#64748b">
                {i === firstLabel && !/\d/.test(m.label) ? `${m.label} ${m.key.slice(2, 4)}` : m.label}
              </text>
            ) : null,
          )}

          {activeMonth && <line x1={x(activeIndex)} x2={x(activeIndex)} y1={MARGIN.top} y2={MARGIN.top + plotH} stroke="#64748b" strokeWidth="1" />}

          {active.map((s) => (
            <path key={s.id} d={pathFor(s.id)} fill="none" stroke={s.color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
          ))}

          {active.map((s) =>
            months.map((m, i) =>
              m[s.id] === null || m[s.id] === undefined ? null : <Marker key={`${s.id}-${m.key}`} shape={s.shape} cx={x(i)} cy={y(Number(m[s.id]))} color={s.color} />,
            ),
          )}
        </svg>
      )}

      {activeMonth && width > 0 && (
        <div className="fin-flowTip" style={{ left: tooltipLeft }} aria-hidden="true">
          <small>{activeMonth.title}</small>
          {active.map((s) => (
            <span key={s.id} className="fin-evoTipRow">
              <i style={{ background: s.color }} /> {s.label}:{" "}
              <b className={Number(activeMonth[s.id]) < 0 ? "neg" : ""}>{activeMonth[s.id] === null || activeMonth[s.id] === undefined ? "sin dato" : fullMoney(activeMonth[s.id], currency)}</b>
            </span>
          ))}
        </div>
      )}
      {last && <span className="fin-srOnly">{`Hoy: ${active.map((s) => `${s.label} ${last[s.id] === null || last[s.id] === undefined ? "sin dato" : fullMoney(last[s.id], currency)}`).join(", ")}`}</span>}
    </div>
  );
}
