// Lector mínimo para las respuestas de ARCA. Devuelve objetos por nombre, sin prefijos; lo repetido queda como lista.
// Una respuesta cortada o rara da error: quien llama la trata como «sin respuesta», nunca como un «no».
const SIGNOS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const escapar = (valor) => String(valor).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const desescapar = (valor) => valor.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (entero, clave) => {
  if (clave[0] !== '#') return SIGNOS[clave] ?? entero;
  return String.fromCodePoint(clave[1].toLowerCase() === 'x' ? parseInt(clave.slice(2), 16) : Number(clave.slice(1)));
});

export function leerXml(origen) {
  const limpio = String(origen).replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, contenido) => escapar(contenido));
  const raiz = { hijos: {}, texto: '' };
  const pila = [raiz];
  for (const [, cierra, nombre, sola, suelto] of limpio.matchAll(/<(\/?)([\w:.-]+)[^>]*?(\/?)>|([^<]+)/g)) {
    const actual = pila[pila.length - 1];
    if (suelto !== undefined) { actual.texto += suelto; continue; }
    const corto = nombre.split(':').pop();
    if (cierra) {
      if (pila.length === 1 || actual.nombre !== corto) throw new Error('Respuesta de ARCA ilegible');
      pila.pop();
      const valor = Object.keys(actual.hijos).length ? actual.hijos : desescapar(actual.texto.trim());
      agregar(pila[pila.length - 1].hijos, corto, valor);
    } else if (sola) agregar(actual.hijos, corto, '');
    else pila.push({ nombre: corto, hijos: {}, texto: '' });
  }
  if (pila.length !== 1 || !Object.keys(raiz.hijos).length) throw new Error('Respuesta de ARCA incompleta');
  return raiz.hijos;
}
function agregar(hijos, nombre, valor) {
  if (!Object.hasOwn(hijos, nombre)) hijos[nombre] = valor;
  else if (Array.isArray(hijos[nombre])) hijos[nombre].push(valor);
  else hijos[nombre] = [hijos[nombre], valor];
}
export const lista = (valor) => (valor === undefined || valor === '' ? [] : [valor].flat());
