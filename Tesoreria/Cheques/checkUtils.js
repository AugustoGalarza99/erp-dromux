import { money } from "../financeHelpers";

// Utilidades de la pantalla de Cheques (sesión 8): fechas, avisos, recorrido y textos del rechazo.

export const FORMAT_LABELS = { physical: "Físico", echeq: "eCheq" };
export const THIRD_OPEN = ["pending", "in_portfolio", "to_deposit"]; // cheques de tercero que todavía no se presentaron
export const OWN_FINISHED = ["paid", "cleared", "cancelled", "rejected"];
export const THIRD_LIMIT_DAYS = 30; // plazo habitual para presentar un cheque, contado desde su fecha de pago
export const THIRD_WARN_FROM_DAYS = 20; // se avisa desde el día 20

export const todayAR = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());

// Fechas de vencimiento razonables (OPS-16): evita años mal tipeados como 20226. Devuelve un texto de error o null.
export const dueDateProblem = (value) => {
  if (!value) return null;
  const year = Number(String(value).slice(0, 4));
  if (!Number.isFinite(year) || String(value).slice(0, 10).split("-")[0].length !== 4 || year < 2000 || year > Number(todayAR().slice(0, 4)) + 5) {
    return "La fecha de vencimiento no es válida: revisá el año";
  }
  return null;
};
export const DUE_DATE_MIN = "2000-01-01";
export const dueDateMax = () => `${Number(todayAR().slice(0, 4)) + 5}-12-31`;

export const formatDateAR = (v) => {
  if (!v) return "-";
  const [y, m, d] = String(v).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : String(v);
};

export const formatDateTimeAR = (v) => {
  if (!v) return "-";
  return new Date(v).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" });
};

// Días que pasaron desde "from" hasta "to" (fechas AAAA-MM-DD). Positivo si "to" es después.
export const daysBetween = (from, to) => {
  const a = Date.UTC(
    ...String(from)
      .slice(0, 10)
      .split("-")
      .map((n, i) => (i === 1 ? Number(n) - 1 : Number(n))),
  );
  const b = Date.UTC(
    ...String(to)
      .slice(0, 10)
      .split("-")
      .map((n, i) => (i === 1 ? Number(n) - 1 : Number(n))),
  );
  return Math.round((b - a) / 86400000);
};

// Suma por moneda (nunca se mezclan pesos con dólares)
export const sumByCurrency = (rows) => {
  const totals = {};
  rows.forEach((r) => {
    const cur = r.currency || "ARS";
    totals[cur] = (totals[cur] || 0) + Number(r.amount || 0);
  });
  return totals;
};

export const formatTotals = (totals) =>
  Object.entries(totals)
    .map(([cur, amount]) => money(amount, cur))
    .join(" + ");

/**
 * Avisos de la pantalla.
 * - Propios vencidos que nadie marcó como pagados.
 * - De terceros que se acercan (o pasaron) los 30 días desde su fecha de pago.
 */
export function buildCheckAlerts(ownRows, thirdRows, today) {
  const ownOverdue = ownRows
    .filter((c) => c.check_type === "own" && !OWN_FINISHED.includes(c.status) && c.due_date && c.due_date < today)
    .map((c) => ({ check: c, daysLate: daysBetween(c.due_date, today) }))
    .sort((a, b) => b.daysLate - a.daysLate);

  const thirdSoon = [];
  const thirdExpired = [];
  thirdRows.forEach((c) => {
    if (c.check_type !== "third_party" || !THIRD_OPEN.includes(c.status) || !c.due_date || c.due_date > today) return;
    const elapsed = daysBetween(c.due_date, today);
    if (elapsed > THIRD_LIMIT_DAYS) thirdExpired.push({ check: c, elapsed });
    else if (elapsed >= THIRD_WARN_FROM_DAYS) thirdSoon.push({ check: c, daysLeft: THIRD_LIMIT_DAYS - elapsed });
  });
  thirdSoon.sort((a, b) => a.daysLeft - b.daysLeft);
  thirdExpired.sort((a, b) => b.elapsed - a.elapsed);

  return { ownOverdue, thirdSoon, thirdExpired };
}

// ---------------------------------------------------------------------------------------------------------------
// Rechazo: texto en palabras simples según la vista previa que devuelve la base y lo que la persona fue eligiendo
// ---------------------------------------------------------------------------------------------------------------
export const REJECTION_CASE_LABELS = {
  tercero_sin_cobrar: "Cheque de tercero sin cobrar",
  tercero_cobrado: "Cheque de tercero ya cobrado",
  tercero_entregado: "Cheque de tercero entregado a un proveedor",
  propio_sin_debitar: "Cheque propio que todavía no se debitó",
  propio_debitado: "Cheque propio que ya se debitó",
};

export function describeRejection(
  plan,
  { customerName, noCustomer, supplierName, noSupplier, feeAmount, feeEntityName } = {},
) {
  if (!plan) return [];
  const amount = money(plan.amount, plan.currency);
  const lines = [];

  // Caja
  if (Number(plan.cash_total) > 0) {
    const cajas = [...new Set((plan.cash || []).map((c) => c.entity).filter(Boolean))].join(", ") || "la caja";
    const total = money(plan.cash_total, plan.currency);
    lines.push(
      plan.cash_direction === "in"
        ? {
            kind: "caja",
            title: "Caja",
            text: `Vuelven ${total} a ${cajas}, porque el cheque ya se había descontado de ahí.`,
          }
        : {
            kind: "caja",
            title: "Caja",
            text: `Se descuentan ${total} de ${cajas}, porque ese cheque ya se había cobrado ahí.`,
          },
    );
  } else {
    lines.push({ kind: "caja", title: "Caja", text: "No cambia: este cheque nunca movió plata de ninguna caja." });
  }
  if (Number(plan.cost_already_paid) > 0) {
    lines.push({
      kind: "caja",
      title: "Costo ya pagado",
      text: `Los ${money(plan.cost_already_paid, plan.currency)} que se pagaron por cobrarlo antes de tiempo no vuelven: quedan como gasto.`,
    });
  }
  if (Number(feeAmount) > 0) {
    lines.push({
      kind: "caja",
      title: "Gasto del banco",
      text: `Se anota un gasto de ${money(feeAmount, plan.currency)}${feeEntityName ? ` en ${feeEntityName}` : ""}.`,
    });
  }

  // Deudas
  if (plan.needs_customer) {
    lines.push(
      noCustomer
        ? {
            kind: "aviso",
            title: "Cliente",
            text: "No se crea ninguna deuda del cliente. Tendrás que anotarla vos a mano.",
          }
        : {
            kind: "deuda",
            title: "Cliente",
            text: `${customerName || "El cliente que elijas"} vuelve a deberte ${amount}. Se crea una cuenta corriente nueva «Cheque rechazado N° ${plan.number}».`,
          },
    );
  }
  if (plan.credit_lender) {
    lines.push({
      kind: "aviso",
      title: "Crédito de la empresa",
      text: `Este cheque pagó una cuota del crédito de ${plan.credit_lender}. No se crea ninguna deuda con el proveedor ni se toca el crédito: eso lo tenés que resolver a mano.`,
    });
  } else if (plan.needs_supplier) {
    lines.push(
      noSupplier
        ? {
            kind: "aviso",
            title: "Proveedor",
            text: "No se crea ninguna deuda con el proveedor. Tendrás que anotarla vos a mano.",
          }
        : {
            kind: "deuda",
            title: "Proveedor",
            text: `Le volvés a deber ${amount} ${supplierName ? `a ${supplierName}` : "al proveedor que elijas"}. Se crea una deuda nueva «Cheque rechazado N° ${plan.number}» que vence hoy.`,
          },
    );
  }
  return lines;
}

// ---------------------------------------------------------------------------------------------------------------
// Recorrido (línea de tiempo)
// ---------------------------------------------------------------------------------------------------------------
const FIELD_LABELS = {
  number: "Número",
  amount: "Importe",
  currency: "Moneda",
  bank_id: "Banco",
  entity_id: "Cuenta asociada",
  issuer_name: "Emisor",
  issuer_document: "Documento del emisor",
  holder_name: "Titular / endosante",
  received_date: "Fecha de ingreso",
  due_date: "Vencimiento",
  deposit_date: "Fecha de depósito",
  delivered_to: "Entregado a",
  delivered_at: "Fecha de entrega",
  format: "Físico / eCheq",
  concept: "Concepto",
};

const showValue = (key, v) => {
  if (v === null || v === undefined || v === "") return "vacío";
  if (key === "format") return FORMAT_LABELS[v] || v;
  if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return formatDateAR(v);
  return String(v);
};

export function describeEditedFields(detail) {
  return Object.entries(detail || {}).map(([key, pair]) => {
    const label = FIELD_LABELS[key] || key;
    if (key === "bank_id" || key === "entity_id") return `${label}: cambió`;
    const [before, after] = Array.isArray(pair) ? pair : [null, pair];
    return `${label}: ${showValue(key, before)} → ${showValue(key, after)}`;
  });
}

/**
 * Convierte un evento de la base en una línea de la línea de tiempo.
 * statusLabel = getCheckStatusLabel
 */
export function describeEvent(ev, statusLabel, currency = "ARS") {
  const d = ev.detail || {};
  switch (ev.event_type) {
    case "created":
      return {
        tone: "info",
        title: "Se cargó el cheque",
        lines: [`Estado inicial: ${statusLabel(ev.to_status)}`],
      };
    case "status": {
      const lines = [];
      if (d.delivered_to) lines.push(`Entregado a: ${d.delivered_to}`);
      if (d.entity) lines.push(`Cuenta: ${d.entity}`);
      if (d.deposit_date) lines.push(`Depósito: ${formatDateAR(d.deposit_date)}`);
      if (d.payment_date) lines.push(`Fecha de pago o cobro: ${formatDateAR(d.payment_date)}`);
      return {
        tone: ["cleared", "paid"].includes(ev.to_status) ? "good" : "info",
        title: `Pasó de «${statusLabel(ev.from_status)}» a «${statusLabel(ev.to_status)}»`,
        lines,
      };
    }
    case "delivered":
      return {
        tone: "info",
        title: `Se entregó a ${d.delivered_to || "un proveedor"}`,
        lines: d.delivered_at ? [`Fecha de entrega: ${formatDateAR(d.delivered_at)}`] : [],
      };
    case "edited":
      return { tone: "neutral", title: "Se corrigieron datos del cheque", lines: describeEditedFields(d) };
    case "rejected": {
      const lines = [];
      if (d.date) lines.push(`Fecha del rechazo: ${formatDateAR(d.date)}`);
      if (d.reason) lines.push(`Motivo: ${d.reason}`);
      if (d.case && REJECTION_CASE_LABELS[d.case]) lines.push(`Caso: ${REJECTION_CASE_LABELS[d.case]}`);
      if (Number(d.cash_total) > 0) {
        lines.push(
          `${d.cash_direction === "in" ? "Volvieron a la caja" : "Se descontaron de la caja"} ${money(d.cash_total, currency)}`,
        );
      }
      if (Number(d.fee_amount) > 0) lines.push(`Gasto del banco: ${money(d.fee_amount, currency)}`);
      if (d.customer_id) lines.push("Se creó una deuda nueva del cliente");
      if (d.supplier_id) lines.push("Se creó una deuda nueva con el proveedor");
      if (d.credit_lender) lines.push(`Pagó un crédito de ${d.credit_lender}: se resuelve a mano`);
      return { tone: "bad", title: "Cheque rechazado", lines };
    }
    case "replaced":
      return {
        tone: "good",
        title: `Lo reemplazó el cheque N° ${d.number || "-"}`,
        lines: d.amount ? [`Importe del cheque nuevo: ${money(d.amount, currency)}`] : [],
      };
    case "replacement":
      return {
        tone: "info",
        title: `Reemplaza al cheque rechazado N° ${d.number || "-"}`,
        lines: d.amount ? [`Importe del cheque rechazado: ${money(d.amount, currency)}`] : [],
      };
    default:
      return { tone: "neutral", title: ev.event_type, lines: [] };
  }
}

/** Para cheques anteriores a la 038: fechas que ya tiene el cheque. */
export function datesTimeline(check) {
  const items = [];
  if (check.received_date) {
    items.push({
      date: check.received_date,
      tone: "info",
      title: check.check_type === "own" ? "Se emitió el cheque" : "Ingresó el cheque",
      lines: [],
    });
  }
  if (check.deposit_date) items.push({ date: check.deposit_date, tone: "info", title: "Fecha de depósito", lines: [] });
  if (check.delivered_at || check.delivered_to) {
    items.push({
      date: check.delivered_at || null,
      tone: "info",
      title: `Entregado a ${check.delivered_to || "un proveedor"}`,
      lines: [],
    });
  }
  if (check.due_date) items.push({ date: check.due_date, tone: "neutral", title: "Fecha de vencimiento", lines: [] });
  if (check.payment_date) {
    items.push({
      date: check.payment_date,
      tone: "good",
      title: check.check_type === "own" ? "Se pagó (se debitó)" : "Se cobró",
      lines: [],
    });
  }
  return items.sort((a, b) => String(a.date || "9999").localeCompare(String(b.date || "9999")));
}
