/*
 * Dinero, cantidades y fechas para mostrar en pantalla (guía visual, sección 9).
 * Las pantallas los adoptan cuando se rediseñan.
 */
import { formatQuantity } from '../../modulos/stock/compartido/stockNumber';

const ZONA = 'America/Argentina/Buenos_Aires';
const SIN_DATO = '—';
const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

const falta = (valor) => valor === null || valor === undefined || valor === '';

export function dinero(valor, { moneda = 'ARS', vacio = SIN_DATO } = {}) {
  if (falta(valor)) return vacio;
  return Number(valor).toLocaleString('es-AR', { style: 'currency', currency: moneda });
}

/* Conserva todos los decimales que envía la base: no redondea. */
export function cantidad(valor, { unidad, vacio = SIN_DATO } = {}) {
  if (falta(valor)) return vacio;
  const texto = formatQuantity(valor);
  return unidad ? `${texto} ${unidad}` : texto;
}

/* "2026-11-23" es un día calendario: se muestra sin pasarlo por zonas horarias. */
export function fecha(valor, { vacio = SIN_DATO } = {}) {
  if (falta(valor)) return vacio;
  const dia = String(valor).match(SOLO_FECHA);
  if (dia) return `${dia[3]}/${dia[2]}/${dia[1]}`;
  return new Date(valor).toLocaleDateString('es-AR', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function fechaHora(valor, { vacio = SIN_DATO } = {}) {
  if (falta(valor)) return vacio;
  return new Date(valor).toLocaleString('es-AR', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/* Recibe el porcentaje ya calculado: 21 → "21 %". */
export function porcentaje(valor, { decimales = 2, vacio = SIN_DATO } = {}) {
  if (falta(valor)) return vacio;
  return `${Number(valor).toLocaleString('es-AR', { maximumFractionDigits: decimales })} %`;
}

/* Día actual en Argentina, en el formato de los campos de fecha: "2026-12-22". */
export function hoy() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: ZONA }).format(new Date());
}
