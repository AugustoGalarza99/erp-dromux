/* Cómo se nombra cada situación de un pedido. Sin React. */
import { contar } from '../../../compartido/utilidades/plural';

export const FILTROS_PEDIDO = [
  { valor: 'abiertos', nombre: 'Abiertos' },
  { valor: 'por_autorizar', nombre: 'Esperan autorización' },
  { valor: 'con_faltante', nombre: 'Con faltante' },
  { valor: 'entregado', nombre: 'Entregados' },
  { valor: 'cerrado', nombre: 'Cerrados' },
  { valor: 'cancelado', nombre: 'Cancelados' },
  { valor: 'rechazado', nombre: 'No autorizados' },
  { valor: 'todos', nombre: 'Todos' },
];

export const MARCAS = { con_factura: 'Por facturar', presupuesto: 'Presupuesto' };

/* El Presupuesto se cobra sin IVA: el total se rotula según lo que paga el cliente. */
export const rotuloTotal = (sumaIva) => (sumaIva ? 'Total con IVA' : 'Total sin IVA');

export const numeroPedido = (numero) => String(numero).padStart(5, '0');

/* Insignia del pedido. falta, fabricando y enParte salen de la lista o del detalle. */
export function situacion(estado, { falta = 0, fabricando = false, enParte = false } = {}) {
  if (estado === 'por_autorizar') return { nombre: 'Espera autorización', insignia: 'atencion' };
  if (estado === 'rechazado') return { nombre: 'No autorizado', insignia: 'urgente' };
  if (estado === 'cancelado') return { nombre: 'Cancelado', insignia: 'urgente' };
  if (estado === 'entregado') return { nombre: 'Entregado', insignia: 'bien' };
  // Se entregó una parte y el resto se canceló.
  if (estado === 'cerrado') return { nombre: 'Cerrado', insignia: '' };
  if (enParte) return { nombre: 'Entregado en parte', insignia: 'atencion' };
  if (fabricando) return { nombre: 'En fabricación', insignia: '' };
  if (falta > 0) return { nombre: 'Falta mercadería', insignia: 'atencion' };
  return { nombre: 'Confirmado', insignia: 'bien' };
}

/* Por qué un pedido pide autorización, en palabras. */
export function motivosEnPalabras(motivos = []) {
  return motivos.map((m) => {
    if (m.tipo === 'descuento') {
      return `${contar(m.renglones, 'producto tiene', 'productos tienen')} más descuento que el permitido (hasta ${m.mayor} %)`;
    }
    if (m.tipo === 'lista') {
      return `${contar(m.renglones, 'producto sale', 'productos salen')} más barato que en las listas del cliente`;
    }
    if (m.tipo === 'condicion_pago') {
      return `Da más plazo o pide menos anticipo que lo habitual del cliente (${m.plazo_habitual} días, ${m.anticipo_habitual} %)`;
    }
    if (m.tipo === 'limite') return 'El cliente supera su límite de crédito';
    if (m.tipo === 'marca') return 'Va como Presupuesto, sin factura';
    return 'Tiene condiciones especiales';
  });
}
