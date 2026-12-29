
export function money(value, currency = "ARS") {
  const amount = Number(value || 0);

  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function addMonths(dateString, months) {
  const date = new Date(`${dateString}T00:00:00`);
  date.setMonth(date.getMonth() + months);

  return date.toISOString().slice(0, 10);
}

export function statusTone(status) {
  if (
    [
      "paid",
      "cleared",
      "posted",
      "active",
      "completed",
    ].includes(status)
  ) {
    return "good";
  }

  if (
    [
      "pending",
      "partial",
      "to_deposit",
      "in_portfolio",
      "draft",
    ].includes(status)
  ) {
    return "warn";
  }

  if (
    [
      "rejected",
      "cancelled",
      "overdue",
    ].includes(status)
  ) {
    return "bad";
  }

  return "neutral";
}

export function getCheckStatusLabel(status) {
  const labels = {
    pending: "Pendiente",
    in_portfolio: "En cartera",
    to_deposit: "A depositar",
    deposited: "Depositado",
    cleared: "Cobrado",
    rejected: "Rechazado",
    cancelled: "Cancelado",
    delivered: "Entregado",
    endorsed: "Ent. a proveedor",
    paid: "Pagado",
  };

  return labels[status] || status || "-";
}

export function isOwnCheck(check) {
  return check?.check_type === "own";
}

export function isThirdPartyCheck(check) {
  return check?.check_type === "third_party";
}

export function getCheckDirection(check) {
  return isOwnCheck(check) ? "out" : "in";
}

export function getCheckBusinessLabel(check) {
  return isOwnCheck(check)
    ? "Cheque propio emitido"
    : "Cheque de tercero recibido";
}

export function isCheckCloseToDue(check) {
  if (!check?.due_date) return false;

  const todayString = new Date()
    .toISOString()
    .slice(0, 10);

  const today = new Date(
    `${todayString}T00:00:00`
  );

  const due = new Date(
    `${check.due_date}T00:00:00`
  );

  const diffMs = due - today;

  const diffDays = Math.ceil(
    diffMs / (1000 * 60 * 60 * 24)
  );

  return diffDays >= 0 && diffDays <= 2;
}

export function getInstallmentStatusLabel(status) {
  const map = {
    pending: "Pendiente",
    paid: "Pagada",
    overdue: "Vencida",
    partial: "Parcial",
    cancelled: "Cancelada",
  };

  return map[status] || status || "-";
}

export function formatEntityType(entityType) {
  return entityType === "cash_box"
    ? "Caja"
    : "Cuenta bancaria";
}

export function formatMovementDirection(direction) {
  return direction === "in"
    ? "Ingreso"
    : "Egreso";
}

export function getExpenseKindLabel(kind) {
  const map = {
    fixed: "Gasto fijo",
    occasional: "Gasto ocasional",
  };

  return map[kind] || "Gasto ocasional";
}

export function getExpenseScopeLabel(scope) {
  const map = {
    agency: "Gasto agencia",
    personal: "Gasto personal",
  };

  return map[scope] || "Gasto agencia";
}

export function getDefaultExportRange() {
  const today = new Date();

  const year = today.getFullYear();

  const month = String(
    today.getMonth() + 1
  ).padStart(2, "0");

  const firstDay = `${year}-${month}-01`;

  const lastDay = new Date(
    year,
    today.getMonth() + 1,
    0
  )
    .toISOString()
    .slice(0, 10);

  return {
    from: firstDay,
    to: lastDay,
  };
}

export const EMPTY_BANK = {
  name: "",
  short_name: "",
};

export const EMPTY_ENTITY = {
  entity_type: "bank_account",
  bank_id: "",
  name: "",
  currency: "ARS",
  account_number: "",
  cbu: "",
  alias: "",
  opening_balance: "",
  notes: "",
};

export const EMPTY_MOVEMENT = {
  entity_id: "",
  movement_type: "income",
  direction: "in",
  concept: "",
  category: "",
  amount: "",
  currency: "ARS",

  movement_date: new Date()
    .toISOString()
    .slice(0, 10),

  counterpart_name: "",
  counterpart_type: "",
  reference: "",
  source_module: "manual",
  source_table: "",
  source_id: "",
  vehicle_id: "",
  customer_id: "",

  settlement_status:
    "settled",

  settlement_label:
    "cobro",

  due_date: new Date()
    .toISOString()
    .slice(0, 10),

  settled_at: new Date()
    .toISOString()
    .slice(0, 10),

  affects_balance: true,

  expense_kind:
    "occasional",

  expense_scope:
    "agency",
};

export const EMPTY_TRANSFER = {
  from_entity_id: "",
  to_entity_id: "",
  amount: "",
  currency: "ARS",

  movement_date: new Date()
    .toISOString()
    .slice(0, 10),

  concept: "",
  reference: "",
};

export const EMPTY_CHECK = {
  check_type: "third_party",
  bank_id: "",
  entity_id: "",
  number: "",
  amount: "",
  currency: "ARS",
  issuer_name: "",
  issuer_document: "",
  holder_name: "",

  issue_date: new Date()
    .toISOString()
    .slice(0, 10),

  received_date: "",
  due_date: "",
  deposit_date: "",
  payment_date: "",
  concept: "",
  notes: "",
  status: "pending",
};

export const EMPTY_CUSTOMER = {
  full_name: "",
  document_number: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
};

export const EMPTY_PLAN = {
  customer_id: "",
  plan_name: "",
  plan_type: "installments",
  financed_amount: "",
  interest_percent: "",
  installments_count: "",
  first_due_date: "",
  next_due_date: "",
  notes: "",
};

export function getDefaultDirectionByType(
  type
) {
  if (type === "expense") {
    return "out";
  }

  return "in";
}

export function getDefaultSettlementLabel(
  type
) {
  if (type === "expense") {
    return "pago";
  }

  return "cobro";
}

export function getPendingSettlementText(
  movement
) {
  if (
    movement.direction === "in"
  ) {
    return movement.settlement_status ===
      "pending"
      ? "No cobrado"
      : "Cobrado";
  }

  return movement.settlement_status ===
    "pending"
    ? "No pagado"
    : "Pagado";
}

export function isMovementPending(
  movement
) {
  return (
    movement.settlement_status ===
      "pending" ||
    movement.affects_balance ===
      false
  );
}
/**
 * Lee TODAS las filas de una consulta en tandas de 1.000 (S9, PERF-12).
 * La API corta en silencio en 1.000 filas: sin esto, un rango de fechas amplio
 * devolvía totales incompletos sin avisar. buildQuery debe devolver una consulta
 * NUEVA cada vez, ordenada de forma estable (con "id" como último orden).
 */
export const FINANCE_PAGE_SIZE = 1000;
export const FINANCE_MAX_ROWS = 50000;

export async function fetchAllFinanceRows(buildQuery, label = "Registros") {
  const rows = [];
  for (let offset = 0; offset < FINANCE_MAX_ROWS; offset += FINANCE_PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + FINANCE_PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < FINANCE_PAGE_SIZE) return rows;
  }
  throw new Error(`${label}: hay más de ${FINANCE_MAX_ROWS.toLocaleString("es-AR")} registros. Acotá el rango de fechas.`);
}

/**
 * Igual que fetchAllFinanceRows pero devuelve { data, error } (como una consulta normal de supabase)
 * para poder usarla en lugares que ya leen `{ data, error }` (S10, PERF-12 en los dashboards).
 * Siempre agrega "id" como último orden para que las tandas no repitan ni se salteen filas.
 */
export async function readAllRows(buildQuery, label = "Registros") {
  try {
    const data = await fetchAllFinanceRows(() => buildQuery().order("id", { ascending: true }), label);
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
}
