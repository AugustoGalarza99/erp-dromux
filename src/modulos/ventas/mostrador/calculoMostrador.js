/* Cuentas de la pantalla de mostrador. Sin React: el servidor las repite y es el que manda. */
import { centavos, pesos } from '../cobranzas/calculoCobranza.js';

export const CANTIDAD = /^\d{1,12}(\.\d{1,6})?$/;

/*
 * Qué queda en cada medio de pago y cuánto es el vuelto. Un medio con «auto» toma lo que falta cubrir.
 * El vuelto solo sale del efectivo: si se pasa con otro medio, es un exceso y no se puede cobrar así.
 */
export function repartirCobro(medios, total) {
  const escrito = medios.reduce((suma, m) => suma + (m.auto ? 0 : centavos(m.importe) ?? 0), 0);
  let resta = Math.max(0, total - escrito);
  const vistos = medios.map((m) => {
    if (!m.auto) return m;
    const toma = resta;
    resta = 0;
    return { ...m, importe: String(pesos(toma)) };
  });
  const entregado = vistos.reduce((suma, m) => suma + (centavos(m.importe) ?? 0), 0);
  const sobra = Math.max(0, entregado - total);
  const efectivo = vistos.reduce((suma, m) => suma + (m.medio === 'efectivo' ? centavos(m.importe) ?? 0 : 0), 0);
  const vuelto = Math.min(sobra, efectivo);
  let quita = vuelto;
  const netos = vistos.map((m) => {
    if (m.medio !== 'efectivo' || !quita) return m;
    const importe = centavos(m.importe) ?? 0;
    const baja = Math.min(quita, importe);
    quita -= baja;
    return { ...m, importe: String(pesos(importe - baja)) };
  }).filter((m) => centavos(m.importe) !== 0);
  return { vistos, netos, vuelto, exceso: sobra - vuelto, cobrado: entregado - sobra, falta: Math.max(0, total - entregado) };
}

const comparar = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/* El producto cuyo código o código de barras es exactamente lo leído. */
export function porCodigo(productos, texto) {
  const buscado = comparar(texto);
  if (!buscado) return null;
  return productos.find((p) => comparar(p.barcode) === buscado) ?? productos.find((p) => comparar(p.code) === buscado) ?? null;
}

/* Hasta «tope» productos que contienen todas las palabras. */
export function buscarProductos(productos, texto, tope = 8) {
  const palabras = comparar(texto).split(/\s+/).filter(Boolean);
  if (!palabras.length) return [];
  const encontrados = [];
  for (const p of productos) {
    const donde = comparar(`${p.name} ${p.code} ${p.barcode ?? ''}`);
    if (palabras.every((palabra) => donde.includes(palabra))) encontrados.push(p);
    if (encontrados.length === tope) break;
  }
  return encontrados;
}

/*
 * De qué lote sale: el elegido a mano o, si no, el que ya tenía mientras alcance, y si no el primero que alcance.
 * Los lotes llegan en el orden en que conviene usarlos.
 */
export function loteDe(linea, deposito, lotes) {
  const conSaldo = lotes.filter((lote) => Number(lote.available) > 0);
  const actual = linea.lotDeposito === deposito ? conSaldo.find((lote) => lote.code === linea.lotCode) : undefined;
  if (actual && linea.loteManual) return actual;
  const alcanza = (lote) => Number(lote.available) >= Number(linea.quantity);
  if (actual && alcanza(actual)) return actual;
  return conSaldo.find(alcanza) ?? actual ?? conSaldo[0] ?? null;
}

/* De qué depósito sale: el elegido a mano o, si no, el último usado cuando alcanza, y si no otro que alcance. */
export function depositoDe(linea, item, saldos, depositos, preferido) {
  if (linea.warehouseId) return linea.warehouseId;
  const habitual = depositos.find((d) => d.id === preferido)?.id ?? depositos[0]?.id ?? '';
  if (item?.infinite_stock) return habitual;
  const hay = (id) => Number(saldos.find((s) => s.item_id === linea.itemId && s.warehouse_id === id)?.quantity ?? 0);
  const pide = Number(linea.quantity) || 0;
  if (hay(habitual) >= pide) return habitual;
  const conMas = [...depositos].sort((a, b) => hay(b.id) - hay(a.id))[0]?.id ?? habitual;
  return hay(conMas) > hay(habitual) ? conMas : habitual;
}
