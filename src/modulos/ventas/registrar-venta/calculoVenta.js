// Aritmética en enteros (centavos y millonésimas) para coincidir exacto con el redondeo del servidor
// (round half up sobre decimales exactos). Con coma flotante, 10,05 con 50 % daría 5,02 y el servidor 5,03.
export const toCents = (value) => BigInt(Math.round(Number(value) * 100));
const fromCents = (cents) => Number(cents) / 100;

export const discountOf = (line) => {
  const value = Number(line.discount);
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/* Precio final de una unidad: el de la lista menos el descuento, redondeado a 2 decimales (igual que el servidor). */
export const finalPrice = (base, line) => {
  if (base == null) return null;
  const permille = BigInt(10000 - Math.round(discountOf(line) * 100)); // descuento con hasta 2 decimales
  return fromCents((toCents(base) * permille + 5000n) / 10000n);
};

/* Total de una línea: round(cantidad × precio unitario, 2), cantidad con hasta 6 decimales. */
export const lineTotal = (quantity, unit) => {
  if (unit == null) return 0;
  const micro = BigInt(Math.round(Number(quantity) * 1e6));
  return fromCents((micro * toCents(unit) + 500000n) / 1000000n);
};

/* IVA de la venta: por alícuota, sobre la suma de sus renglones (igual que el servidor). */
export const taxTotal = (renglones) => {
  const bases = new Map();
  renglones.forEach(({ importe, alicuota }) => {
    const centesimos = Math.round(Number(alicuota ?? 0) * 100);
    if (centesimos > 0) bases.set(centesimos, (bases.get(centesimos) ?? 0n) + toCents(importe));
  });
  let suma = 0n;
  bases.forEach((base, centesimos) => { suma += (base * BigInt(centesimos) + 5000n) / 10000n; });
  return fromCents(suma);
};

export const newLine = () => ({
  key: crypto.randomUUID(), itemId: '', warehouseId: '', lotCode: '', quantity: '1',
  discount: '', discountReason: '',
});
