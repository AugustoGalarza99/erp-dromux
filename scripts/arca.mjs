// Trámite y prueba con ARCA, paso a paso, para el dueño. La clave nunca se muestra ni entra al proyecto: queda en una carpeta del usuario.
//   npm run arca:pedido        crea la clave y copia el pedido de certificado
//   npm run arca:certificado   guarda el certificado que se pega en la ventana
//   npm run arca:probar        emite comprobantes de prueba (sin valor) con una base de mentira, en la memoria de esta computadora
//   npm run arca:subir         pone la conexión en Supabase
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { crearClave, crearPedido, cuitValido } from './arca-certificado.mjs';

const PROYECTO = 'nummzswhycklmzbgacnl';
const carpeta = join(homedir(), 'DromuxARCA', 'prueba');
const archivo = (nombre) => join(carpeta, nombre);
const leer = (nombre) => readFileSync(archivo(nombre), 'utf8');
class Aviso extends Error {}

async function preguntar(texto) {
  const consola = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await consola.question(texto)).trim(); } finally { consola.close(); }
}
// El certificado viene en varios renglones: se lee hasta el que dice END.
async function pegarCertificado() {
  console.log('Pegá acá el certificado que te dio ARCA (Ctrl+V) y apretá Enter:\n');
  const consola = createInterface({ input: process.stdin });
  let texto = '';
  try {
    for await (const renglon of consola) {
      texto += `${renglon}\n`;
      if (renglon.includes('-----END CERTIFICATE-----')) break;
    }
  } finally { consola.close(); }
  return texto;
}
const cuitDe = (certificado) => cuitValido(/CUIT (\d{11})/.exec(new X509Certificate(certificado).subject)?.[1] ?? '');
function certificadoListo() {
  if (!existsSync(archivo('clave.pem')) || !existsSync(archivo('certificado.pem'))) {
    throw new Aviso('Falta el certificado. Primero: npm run arca:pedido y después npm run arca:certificado');
  }
  const certificado = leer('certificado.pem');
  if (new Date(new X509Certificate(certificado).validTo) < new Date()) throw new Aviso('El certificado está vencido: hay que crear otro.');
  return { clave: leer('clave.pem'), certificado, cuit: cuitDe(certificado) };
}

const pasos = {
  async pedido() {
    mkdirSync(carpeta, { recursive: true });
    if (!existsSync(archivo('clave.pem')) || !existsSync(archivo('pedido.txt'))) {
      const cuit = cuitValido(await preguntar('Escribí tu CUIT y apretá Enter: '));
      if (!cuit) throw new Aviso('Ese CUIT no es válido: revisá los 11 números y volvé a empezar.');
      const par = crearClave();
      const pedido = await crearPedido(cuit, par);
      // «wx»: una clave que ya existe nunca se pisa.
      writeFileSync(archivo('clave.pem'), par.clave, { flag: 'wx', mode: 0o600 });
      writeFileSync(archivo('pedido.txt'), pedido);
    } else console.log('Ya tenías un pedido hecho: se usa el mismo.');
    execFileSync('clip', { input: leer('pedido.txt') });
    console.log('\nListo. El pedido ya está copiado: en la página de ARCA apretá Ctrl+V en «Solicitud de certificado en formato PKCS10».');
  },

  async certificado() {
    if (!existsSync(archivo('clave.pem'))) throw new Aviso('Primero hacé el pedido: npm run arca:pedido');
    const copiado = await pegarCertificado();
    const certificado = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(copiado)?.[0];
    if (!certificado) {
      throw new Aviso('Eso no es un certificado. En ARCA, copiá todo el texto, desde «-----BEGIN CERTIFICATE-----» hasta «-----END CERTIFICATE-----», y repetí este paso.');
    }
    let datos;
    try { datos = new X509Certificate(certificado); } catch { throw new Aviso('El certificado se copió incompleto. Copialo de nuevo, entero.'); }
    if (!datos.checkPrivateKey(createPrivateKey(leer('clave.pem')))) throw new Aviso('Ese certificado es de otro pedido. Usá el que ARCA te dio con el último pedido.');
    writeFileSync(archivo('certificado.pem'), `${certificado}\n`);
    rmSync(archivo('pase.json'), { force: true });
    console.log(`Certificado guardado. Vence el ${new Date(datos.validTo).toLocaleDateString('es-AR')}.`);
  },

  async probar(representado) {
    if (representado && !cuitValido(representado)) throw new Aviso('El CUIT de la empresa a representar no es válido.');
    const listo = certificadoListo();
    const { probarConArca } = await import('../supabase/base_nueva/pruebas/arca_real.mjs');
    const bien = await probarConArca({ ...listo, representado: cuitValido(representado ?? ''), archivoPase: archivo('pase.json') });
    if (!bien) process.exitCode = 1;
  },

  async subir() {
    const { clave, certificado } = certificadoListo();
    console.log(`Se van a guardar la clave y el certificado de PRUEBA en los secretos de Supabase y a publicar la función «facturar-arca» en el proyecto ${PROYECTO}.`);
    if ((await preguntar('Para seguir escribí SI: ')).toUpperCase() !== 'SI') throw new Aviso('No se hizo nada.');
    const enUnaLinea = (pem) => pem.replace(/-----[^-]+-----|\s/g, '');
    const secretos = archivo('secretos.env');
    const correr = (orden) => {
      if (spawnSync(`npx supabase ${orden} --project-ref ${PROYECTO}`, { shell: true, stdio: 'inherit' }).status !== 0) {
        throw new Aviso('Supabase no lo aceptó. Si pide iniciar sesión, corré: npx supabase login. Si es otra cosa, copiame el mensaje de arriba.');
      }
    };
    try {
      writeFileSync(secretos, `ARCA_PRUEBA_CLAVE=${enUnaLinea(clave)}\nARCA_PRUEBA_CERTIFICADO=${enUnaLinea(certificado)}\n`, { mode: 0o600 });
      correr(`secrets set --env-file "${secretos}"`);
    } finally { rmSync(secretos, { force: true }); }
    correr('functions deploy facturar-arca --use-api --no-verify-jwt');
    console.log('\nListo: la conexión de prueba está en Supabase.');
  },
};

const [paso, dato] = process.argv.slice(2);
try {
  if (!pasos[paso]) throw new Aviso('Pasos: pedido, certificado, probar, subir');
  await pasos[paso](dato);
} catch (error) {
  if (!(error instanceof Aviso)) throw error;
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}
