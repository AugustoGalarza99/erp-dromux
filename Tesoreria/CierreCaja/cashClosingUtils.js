// Fechas y textos del cierre de caja. Acá no se calcula plata del sistema: eso lo hace la base (036 y 036c).

export const FREQUENCY_LABELS = {
  daily: "Diario",
  weekly: "Semanal",
  monthly: "Mensual",
  custom: "Fechas a elección",
};

export const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export const DEFAULT_BILLS = {
  ARS: [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10],
  USD: [100, 50, 20, 10, 5, 1],
};

// Hoy en Argentina (igual que argentina_today() en la base), como "AAAA-MM-DD".
export function argentinaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

const toDate = (key) => {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};
const toKey = (date) => date.toISOString().slice(0, 10);

export function addDays(key, days) {
  const date = toDate(key);
  date.setUTCDate(date.getUTCDate() + days);
  return toKey(date);
}

export function formatDate(key) {
  if (!key) return "-";
  const [year, month, day] = String(key).slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

// Primer día de cierre igual o posterior a "from", según la frecuencia.
export function closingDateFor(setting, from) {
  if (!setting) return null;
  if (setting.frequency === "daily") return from;
  if (setting.frequency === "weekly") {
    const weekday = ((toDate(from).getUTCDay() + 6) % 7) + 1; // 1 = lunes … 7 = domingo
    return addDays(from, (setting.weekday - weekday + 7) % 7);
  }
  if (setting.frequency === "monthly") {
    const start = toDate(from);
    const inMonth = (offset) => {
      const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset + 1, 0)).getUTCDate();
      return toKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, Math.min(setting.month_day, lastDay))));
    };
    const sameMonth = inMonth(0);
    return sameMonth >= from ? sameMonth : inMonth(1);
  }
  return null;
}

// Desde qué fecha conviene abrir: el día siguiente al último cierre o, si es el primero, el inicio del período en curso.
export function proposedFrom(setting, lastTo, today) {
  if (lastTo) return addDays(lastTo, 1);
  if (!setting || setting.frequency === "daily" || setting.frequency === "custom") return today;
  // Semanal o mensual: el día siguiente al último día de cierre que ya pasó.
  for (let back = 1; back <= 62; back += 1) {
    const day = addDays(today, -back);
    if (closingDateFor(setting, day) === day) return addDays(day, 1);
  }
  return today;
}

// Hasta qué fecha conviene cerrar (nunca una fecha futura).
export function proposedTo(setting, from, today) {
  const due = closingDateFor(setting, from);
  return !due || due > today ? today : due;
}

export function describeSetting(setting) {
  if (!setting) return "Fechas a elección";
  if (setting.frequency === "weekly") return `Semanal (${WEEKDAYS[setting.weekday - 1]})`;
  if (setting.frequency === "monthly") return `Mensual (día ${setting.month_day})`;
  return FREQUENCY_LABELS[setting.frequency] || "Fechas a elección";
}

// La frecuencia que vale para una caja: la propia o, si no tiene, la general.
export function effectiveSetting(settings, entityId) {
  const own = settings.find((row) => row.entity_id === entityId);
  if (own && own.frequency !== "general") return own;
  return settings.find((row) => !row.entity_id) || null;
}

// Total de billetes contados. Se suma en centavos para que no aparezcan errores de redondeo.
export function billsTotal(rows) {
  const cents = rows.reduce(
    (sum, row) => sum + Math.round(Number(row.value || 0) * 100) * Math.floor(Number(row.qty || 0)),
    0
  );
  return cents / 100;
}

const storageKey = (dealershipId, currency) => `dromux-billetes-${dealershipId}-${currency}`;

export function loadBills(dealershipId, currency) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(dealershipId, currency)));
    if (Array.isArray(saved) && saved.length) return saved;
  } catch {
    // Sin almacenamiento del navegador: se usan los billetes de fábrica.
  }
  return DEFAULT_BILLS[currency] || DEFAULT_BILLS.ARS;
}

export function saveBills(dealershipId, currency, values) {
  try {
    localStorage.setItem(storageKey(dealershipId, currency), JSON.stringify(values));
  } catch {
    // Si el navegador no deja guardar, la lista vale solo por esta vez.
  }
}
