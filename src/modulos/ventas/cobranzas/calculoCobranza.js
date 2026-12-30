/* Nombres y cuentas de la pantalla de Cobranzas. Sin React. */
import { dinero } from '../../../compartido/utilidades/formato.js';

/* Importes en centavos enteros: nunca sumar pesos con coma flotante. null si el texto no es un importe. */
export function centavos(valor) {
  const texto = String(valor ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(texto)) return null;
  const [entero, decimales = ''] = texto.split('.');
  return Number(entero) * 100 + Number(decimales.padEnd(2, '0'));
}

export const aCentavos = (numero) => Math.round(Number(numero ?? 0) * 100);
export const pesos = (enCentavos) => enCentavos / 100;

/* Reparte un importe sobre las ventas pendientes, en el orden en que llegan (lo que vence antes primero). */
export function repartir(pendientes, totalCentavos) {
  let resta = totalCentavos;
  const reparto = {};
  for (const venta of pendientes) {
    if (resta <= 0) break;
    const toma = Math.min(resta, aCentavos(venta.pendiente));
    if (toma > 0) reparto[venta.venta_id] = String(pesos(toma));
    resta -= toma;
  }
  return reparto;
}

export const saldoEnPalabras = (saldo) => (Number(saldo) < 0
  ? `saldo a favor ${dinero(-Number(saldo))}` : `saldo ${dinero(saldo)}`);

export const MARCAS_COBRO = { con_factura: 'Por facturar', presupuesto: 'Presupuesto', sin_marca: 'Sin marca' };

export const ESTADOS_CHEQUE = { en_cartera: 'En cartera', cobrado: 'Cobrado', anulado: 'Anulado' };

export const MOVIMIENTOS_CUENTA = {
  venta: 'Venta',
  cargo: 'Cargo por comprobante',
  nota_credito: 'Nota de crédito sobre venta',
  devolucion: 'Devolución',
  anulacion: 'Anulación de venta',
  recibo: 'Recibo',
  recibo_anulado: 'Recibo anulado',
  dinero_devuelto: 'Dinero devuelto',
};

export function nombreMovimiento(movimiento) {
  const nombre = MOVIMIENTOS_CUENTA[movimiento.tipo] ?? movimiento.tipo;
  return movimiento.numero ? `${nombre} Nº ${movimiento.numero}` : nombre;
}

/* Insignia de un cliente de la lista. */
export function situacionDeudor(fila) {
  if (Number(fila.vencido) > 0) {
    const dias = Number(fila.dias_vencido);
    return { nombre: dias > 0 ? `Vencido ${dias} d` : 'Vencido', insignia: 'urgente' };
  }
  if (Number(fila.pendiente) > 0) return { nombre: 'Por vencer', insignia: 'atencion' };
  return { nombre: 'A favor', insignia: 'bien' };
}

/* Cómo viene pagando, en una frase. */
export function comoPaga(pagos) {
  if (!pagos || !Number(pagos.ventas)) return 'Todavía no hay ventas cobradas por completo en el último año.';
  const base = `En el último año pagó en término ${pagos.en_termino} de ${pagos.ventas} ventas`;
  const atraso = Number(pagos.dias_atraso_promedio);
  return atraso > 0 ? `${base}; atraso promedio: ${atraso} días.` : `${base}.`;
}
