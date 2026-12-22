// Aritmética en centavos: igual al redondeo del servidor (round half up sobre decimales exactos).
export const toCents = (value) => BigInt(Math.round(Number(value) * 100));
export const fromCents = (cents) => Number(cents) / 100;

export const discountOf = (line) => {
  const value = Number(line.discount);
  return Number.isFinite(value) && value > 0 ? value : 0;
};

export const unitPrice = (base, line) =>
  base == null ? null : fromCents((toCents(base) * BigInt(10000 - Math.round(discountOf(line) * 100)) + 5000n) / 10000n);

export const lineTotal = (quantity, unit) =>
  unit == null ? 0 : fromCents((BigInt(Math.round(Number(quantity) * 1e6)) * toCents(unit) + 500000n) / 1000000n);

const taxOfCents = (cents, rate) => (cents * BigInt(Math.round(Number(rate) * 100)) + 5000n) / 10000n;

/* Totales (vista previa; el servidor los recalcula y es el que manda). computed: [{ total, tax }] */
export function totales(computed, taxIncluded) {
  const net = computed.reduce((sum, row) => sum + Number(toCents(row.total)), 0) / 100;
  const groups = new Map();
  // Discriminado: IVA sobre la base de cada alícuota. Sumado sin discriminar: línea por línea (igual que el servidor).
  const lineTaxByRate = new Map();
  computed.forEach((row) => {
    if (row.tax == null) return;
    groups.set(row.tax, (groups.get(row.tax) ?? 0n) + toCents(row.total));
    lineTaxByRate.set(row.tax, (lineTaxByRate.get(row.tax) ?? 0n) + taxOfCents(toCents(row.total), row.tax));
  });
  const breakdown = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([rate, base]) => ({
    rate: Number(rate), base: fromCents(base),
    tax: fromCents(taxIncluded ? lineTaxByRate.get(rate) ?? 0n : taxOfCents(base, rate)),
  }));
  const taxTotal = breakdown.reduce((sum, row) => sum + row.tax, 0);
  return { net, breakdown, taxTotal };
}

export const addDays = (iso, days) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
