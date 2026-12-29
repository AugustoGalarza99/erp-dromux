import { money } from "../financeHelpers";
import { addDays, formatDate } from "../CierreCaja/cashClosingUtils";

export { addDays, formatDate };

/*
 * Flujo de fondos: ayudas de PANTALLA. Nada de acá calcula plata: todo viene de la base (finance_cash_flow_v1).
 * Acá solo se formatea, se ubica en el dibujo y se arma el texto.
 */

// De dónde viene cada importe y a qué pantalla lleva el botón.
export const SOURCES = {
  cuota: { label: "Cuota de plan de pago", to: "/admin/tesoreria/planes-pago", button: "Planes de pago" },
  cheque_tercero: { label: "Cheque de tercero", to: "/admin/tesoreria/cheques", button: "Cheques" },
  cheque_propio: { label: "Cheque propio", to: "/admin/tesoreria/cheques", button: "Cheques" },
  proveedor: { label: "Deuda con proveedor", to: "/admin/tesoreria/proveedores", button: "Proveedores" },
  credito_empresa: { label: "Cuota de crédito de la empresa", to: "/admin/tesoreria/creditos-empresa", button: "Créditos" },
  movimiento_pendiente: { label: "Movimiento pendiente", to: "/admin/tesoreria/movimientos", button: "Movimientos" },
  movimiento_futuro: { label: "Movimiento con fecha futura", to: "/admin/tesoreria/movimientos", button: "Movimientos" },
  cuenta_corriente: { label: "Cuenta corriente de cliente", to: "/admin/tesoreria/cuentas-corrientes", button: "Cuentas corrientes" },
  comision: { label: "Comisión de venta sin pagar", to: "/admin/ventas/listado", button: "Ventas" },
  gasto_fijo: { label: "Gasto o ingreso fijo", to: null, button: "Gastos fijos" },
};

export const sourceInfo = (source) => SOURCES[source] || { label: source, to: null, button: "" };

export const CERTAINTY_LABELS = {
  confirmado: "Con fecha",
  vencido: "Vencido",
  sin_fecha: "Sin fecha",
  estimado: "Estimado",
};

export const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const WEEKDAY_SHORT = ["L", "M", "X", "J", "V", "S", "D"];
const WEEKDAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const parts = (key) => String(key).slice(0, 10).split("-").map(Number);

// 0 = lunes … 6 = domingo
export function weekdayIndex(key) {
  const [y, m, d] = parts(key);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export function dayLabel(key) {
  const [y, m, d] = parts(key);
  const name = WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${name} ${d}/${m}`;
}

export function shortDate(key) {
  const [, m, d] = parts(key);
  return `${d}/${m}`;
}

export function monthKey(key) {
  return String(key).slice(0, 7);
}

export function monthTitle(key) {
  const [y, m] = parts(key);
  return `${MONTHS[m - 1]} ${y}`;
}

export const currencySymbol = (currency) => (currency === "USD" ? "US$" : "$");

// Importes cortos para el eje del gráfico: "$ 3,2 M", "$ 450 mil".
export function compactMoney(value, currency) {
  const n = Number(value || 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const symbol = currencySymbol(currency);
  const fmt = (x) => x.toLocaleString("es-AR", { maximumFractionDigits: x >= 100 ? 0 : 1 });
  if (abs >= 1e6) return `${sign}${symbol} ${fmt(abs / 1e6)} M`;
  if (abs >= 1e3) return `${sign}${symbol} ${fmt(abs / 1e3)} mil`;
  return `${sign}${symbol} ${fmt(abs)}`;
}

export const fullMoney = (value, currency) => money(value, currency);

// Importes "lindos" para el eje vertical.
export function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const rough = span / count;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const base = [1, 2, 2.5, 5, 10].find((m) => m * pow >= rough) * pow;
  const start = Math.ceil(min / base) * base;
  const ticks = [];
  for (let v = start; v <= max + base * 1e-6; v += base) ticks.push(Math.abs(v) < base * 1e-6 ? 0 : v);
  return ticks;
}

// Frase de la fecha más importante, en lenguaje simple.
export function shortageSentence(data, currency) {
  if (!data) return "";
  if (data.short_date) {
    const missing = Math.abs(Number(data.min_balance));
    if (data.short_date === data.today) {
      return `Hoy ya estás en negativo. Lo más bajo: ${fullMoney(data.min_balance, currency)} el ${formatDate(data.min_date)}.`;
    }
    if (data.short_date === data.min_date) {
      return `El ${formatDate(data.short_date)} te van a faltar ${fullMoney(missing, currency)}.`;
    }
    return `El ${formatDate(data.short_date)} te empieza a faltar plata. Lo más bajo: te faltan ${fullMoney(missing, currency)} el ${formatDate(data.min_date)}.`;
  }
  if (data.below_reserve_date && Number(data.reserve) > 0) {
    return `No te falta plata, pero el ${formatDate(data.below_reserve_date)} bajás de tu reserva (${fullMoney(data.reserve, currency)}).`;
  }
  return "Con lo cargado, no te falta plata en este plazo.";
}
