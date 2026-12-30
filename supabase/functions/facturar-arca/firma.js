// Firma del pedido de acceso a ARCA (CMS SignedData, RSA + SHA-256) y armado del pedido de certificado.
// Sin librerías: solo la criptografía estándar, que es igual en Supabase y en Node.
const unir = (partes) => {
  const total = new Uint8Array(partes.reduce((suma, p) => suma + p.length, 0));
  let lugar = 0;
  for (const p of partes) { total.set(p, lugar); lugar += p.length; }
  return total;
};

// ---------- DER: cada dato va como tipo + largo + contenido ----------
export function der(tipo, ...partes) {
  const contenido = unir(partes);
  const largo = [];
  if (contenido.length < 128) largo.push(contenido.length);
  else {
    for (let n = contenido.length; n > 0; n = Math.floor(n / 256)) largo.unshift(n % 256);
    largo.unshift(128 + largo.length);
  }
  return unir([Uint8Array.of(tipo, ...largo), contenido]);
}
export const secuencia = (...partes) => der(0x30, ...partes);
export const conjunto = (...partes) => der(0x31, ...partes);
export const texto = (tipo, valor) => der(tipo, new TextEncoder().encode(valor));
export function oid(codigo) {
  const [a, b, ...resto] = codigo.split('.').map(Number);
  const bytes = [a * 40 + b];
  for (const numero of resto) {
    const grupo = [numero % 128];
    for (let n = Math.floor(numero / 128); n > 0; n = Math.floor(n / 128)) grupo.unshift(128 + (n % 128));
    bytes.push(...grupo);
  }
  return der(0x06, Uint8Array.from(bytes));
}
const VACIO = Uint8Array.of(0x05, 0x00);
const SHA256 = secuencia(oid('2.16.840.1.101.3.4.2.1'), VACIO);
const RSA = secuencia(oid('1.2.840.113549.1.1.1'), VACIO);
export const RSA_CON_SHA256 = secuencia(oid('1.2.840.113549.1.1.11'), VACIO);

function leer(bytes, desde) {
  let largo = bytes[desde + 1];
  let inicio = desde + 2;
  if (largo >= 128) {
    const cuantos = largo - 128;
    largo = 0;
    for (let n = 0; n < cuantos; n += 1) largo = largo * 256 + bytes[inicio + n];
    inicio += cuantos;
  }
  const fin = inicio + largo;
  if (!(fin <= bytes.length)) throw new Error('El certificado está incompleto');
  return { tipo: bytes[desde], inicio, fin, entero: bytes.slice(desde, fin) };
}

// ---------- Formatos ----------
export function aBytes(pem) {
  const limpio = String(pem ?? '').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(limpio), (c) => c.charCodeAt(0));
}
export function aBase64(bytes) {
  let binario = '';
  for (const b of bytes) binario += String.fromCharCode(b);
  return btoa(binario);
}

// Del certificado hacen falta quién lo emitió y su número de serie.
function emisorYSerie(certificado) {
  const datos = leer(certificado, leer(certificado, 0).inicio);
  let campo = leer(certificado, datos.inicio);
  if (campo.tipo === 0xa0) campo = leer(certificado, campo.fin);
  const algoritmo = leer(certificado, campo.fin);
  return secuencia(leer(certificado, algoritmo.fin).entero, campo.entero);
}

export async function firmarRsa(clave, contenido) {
  const RSA_WEB = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const llave = await crypto.subtle.importKey('pkcs8', aBytes(clave), RSA_WEB, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign(RSA_WEB.name, llave, contenido));
}

export async function firmarCms(mensaje, clave, certificado) {
  const contenido = new TextEncoder().encode(mensaje);
  const cert = aBytes(certificado);
  const version = der(0x02, Uint8Array.of(1));
  const firmante = secuencia(version, emisorYSerie(cert), SHA256, RSA, der(0x04, await firmarRsa(clave, contenido)));
  return aBase64(secuencia(oid('1.2.840.113549.1.7.2'), der(0xa0, secuencia(
    version, conjunto(SHA256), secuencia(oid('1.2.840.113549.1.7.1'), der(0xa0, der(0x04, contenido))), der(0xa0, cert), conjunto(firmante),
  ))));
}
