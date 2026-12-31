/*
 * Cuánto sale de cada depósito y lote en una entrega. Sin React.
 * «ajuste» es lo que la persona cambió en un producto: { texto, manual: { clave: texto } | null, deposito }.
 * Las cuentas se hacen en millonésimas para no perder decimales.
 */
const MILLON = 1000000;
const NUMERO = /^\d{1,12}(\.\d{1,6})?$/;

const aEntero = (valor) => Math.round(Number(valor) * MILLON);
const aTexto = (entero) => String(entero / MILLON);
const valido = (texto) => texto === '' || NUMERO.test(texto);

export const claveUbicacion = (u) => `${u.deposito_id}|${u.lote_codigo ?? ''}`;

/* Cuánto se propone entregar: todo lo que hoy se puede. */
export const sugerida = (linea) => aTexto(aEntero(linea.se_puede_entregar));

/* Cantidad elegida para un producto, como texto del campo. */
export function cantidadElegida(linea, ajuste) {
  if (ajuste?.manual) {
    return aTexto(Object.values(ajuste.manual).reduce((suma, texto) => suma + (NUMERO.test(texto) ? aEntero(texto) : 0), 0));
  }
  return ajuste?.texto ?? sugerida(linea);
}

/*
 * Renglones que se envían para un producto, o el motivo por el que no se puede.
 * Sin elegir a mano, se toma en el orden recibido (primero lo que vence antes).
 */
export function repartir(linea, ajuste, { usaStock, depositoPorDefecto = '' }) {
  const texto = cantidadElegida(linea, ajuste);
  const manual = ajuste?.manual ? Object.entries(ajuste.manual) : null;
  if (!valido(texto) || (manual && !manual.every(([, t]) => valido(t)))) {
    return { partes: [], error: 'Revisá la cantidad (hasta 6 decimales).' };
  }
  const total = aEntero(texto || 0);
  if (total === 0) return { partes: [], error: '' };
  if (total > aEntero(linea.pendiente)) return { partes: [], error: 'Es más de lo que queda por entregar.' };
  if (total > aEntero(linea.se_puede_entregar)) return { partes: [], error: 'No hay tanto para entregar.' };
  const parte = (cantidad, deposito, lote) => ({
    linea: linea.linea, cantidad: aTexto(cantidad), deposito_id: deposito, lote,
  });

  // Un producto sin cargar no está en ningún depósito.
  if (!usaStock || linea.suelto) return { partes: [parte(total, null, null)], error: '' };
  if (linea.sin_control_de_stock) {
    const deposito = ajuste?.deposito || depositoPorDefecto;
    return deposito
      ? { partes: [parte(total, deposito, null)], error: '' }
      : { partes: [], error: 'Elegí de qué depósito sale.' };
  }

  const ubicaciones = linea.ubicaciones ?? [];
  if (manual) {
    const partes = [];
    for (const u of ubicaciones) {
      const pedido = aEntero(ajuste.manual[claveUbicacion(u)] || 0);
      if (pedido > aEntero(u.disponible)) {
        return { partes: [], error: `En ${u.deposito_nombre} no hay tanto.` };
      }
      if (pedido > 0) partes.push(parte(pedido, u.deposito_id, u.lote_codigo));
    }
    return { partes, error: '' };
  }

  const partes = [];
  let resta = total;
  for (const u of ubicaciones) {
    const toma = Math.min(resta, aEntero(u.disponible));
    if (toma > 0) partes.push(parte(toma, u.deposito_id, u.lote_codigo));
    resta -= toma;
    if (!resta) break;
  }
  return resta > 0 ? { partes: [], error: 'No hay tanto en los depósitos.' } : { partes, error: '' };
}
