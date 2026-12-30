// Clave y pedido de certificado (CSR) para ARCA, con los datos en el orden que pide su manual.
import { generateKeyPairSync } from 'node:crypto';
import { RSA_CON_SHA256, aBase64, conjunto, der, firmarRsa, oid, secuencia, texto } from '../supabase/functions/facturar-arca/firma.js';

export const pem = (nombre, bytes) => `-----BEGIN ${nombre}-----\n${aBase64(bytes).match(/.{1,64}/g).join('\n')}\n-----END ${nombre}-----\n`;
const dato = (codigo, tipo, valor) => conjunto(secuencia(oid(codigo), texto(tipo, valor)));
export const nombreDe = (cuit) => secuencia(dato('2.5.4.6', 0x13, 'AR'), dato('2.5.4.10', 0x0c, 'Dromux'), dato('2.5.4.3', 0x0c, 'dromux'), dato('2.5.4.5', 0x13, `CUIT ${cuit}`));

export function crearClave() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { clave: privateKey.export({ type: 'pkcs8', format: 'pem' }), publica: new Uint8Array(publicKey.export({ type: 'spki', format: 'der' })) };
}

export async function crearPedido(cuit, { clave, publica }) {
  const datos = secuencia(der(0x02, Uint8Array.of(0)), nombreDe(cuit), publica, der(0xa0));
  const firma = await firmarRsa(clave, datos);
  return pem('CERTIFICATE REQUEST', secuencia(datos, RSA_CON_SHA256, der(0x03, Uint8Array.of(0), firma)));
}

export function cuitValido(valor) {
  const digitos = String(valor).replace(/[\s.-]/g, '');
  if (!/^\d{11}$/.test(digitos)) return null;
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((total, peso, i) => total + peso * digitos[i], 0);
  return (11 - (suma % 11)) % 11 === Number(digitos[10]) ? digitos : null;
}
