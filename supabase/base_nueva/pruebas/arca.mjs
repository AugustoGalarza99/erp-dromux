// Conexión con ARCA (026 y supabase/functions/facturar-arca), con un ARCA simulado que se corta en cualquier punto.
// Lo que se controla: lo que ARCA autorizó y lo que el sistema muestra como «Facturado» es siempre lo mismo, uno a uno.
import { createVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { armarPedido } from '../../functions/facturar-arca/arca.js';
import { atender } from '../../functions/facturar-arca/atender.js';
import { RSA_CON_SHA256, aBytes, der, firmarCms, firmarRsa, secuencia, texto } from '../../functions/facturar-arca/firma.js';
import { leerXml, lista } from '../../functions/facturar-arca/xml.js';
import { crearClave, crearPedido, cuitValido, nombreDe, pem } from '../../../scripts/arca-certificado.mjs';
import { crearArcaSimulado } from './arca_simulado.mjs';
import { crearBase } from './base.mjs';
import { empresaParaFacturar } from './apoyo_facturacion.mjs';

let ok = 0;
const fallas = [];
const J = JSON.stringify;
const espera = (condicion, nota) => { if (condicion) ok += 1; else fallas.push(nota); };
const igual = (real, esperado, nota) => espera(J(real) === J(esperado), `${nota}: dio ${J(real)}, se esperaba ${J(esperado)}`);
const cuit = (base) => { for (let n = base * 10; ; n += 1) if (cuitValido(n)) return String(n); };
const CUIT = cuit(3079000001);
const AJENO = cuit(3079000500);

// ---------- Firma ----------
const par = crearClave();
const fecha = (año) => texto(0x17, `${String(año).slice(2)}0101000000Z`);
const cuerpoCert = secuencia(der(0xa0, der(0x02, Uint8Array.of(2))), der(0x02, Uint8Array.of(0, 200, 7)), RSA_CON_SHA256, nombreDe(CUIT), secuencia(fecha(2026), fecha(2040)), nombreDe(CUIT), par.publica);
const certificado = pem('CERTIFICATE', secuencia(cuerpoCert, RSA_CON_SHA256, der(0x03, Uint8Array.of(0), await firmarRsa(par.clave, cuerpoCert))));
const cms = aBytes(await firmarCms('<hola>ñ</hola>', par.clave, certificado));
const clavePublica = `-----BEGIN PUBLIC KEY-----\n${Buffer.from(par.publica).toString('base64')}\n-----END PUBLIC KEY-----`;
espera(createVerify('sha256').update('<hola>ñ</hola>').verify(clavePublica, cms.slice(-256)), 'la firma corresponde al mensaje');
espera((await crearPedido(CUIT, par)).startsWith('-----BEGIN CERTIFICATE REQUEST-----'), 'pedido de certificado');
igual([cuitValido('20-12345678-6'), cuitValido('20-12345678-5'), cuitValido('123')], ['20123456786', null, null], 'CUIT con dígito verificador');

// ---------- Lector de respuestas ----------
igual(leerXml('<?xml version="1.0"?><a:x n="1"><b>1 &lt; 2 &#241;</b><b/><c><![CDATA[<z>]]></c></a:x>'), { x: { b: ['1 < 2 ñ', ''], c: '<z>' } }, 'lee');
for (const roto of ['', 'hola', '<a><b></a>', '<a><b>1</b>', '</a>', '<html><p>Error</html>']) {
  let error = false;
  try { leerXml(roto); } catch { error = true; }
  espera(error, `respuesta rota: ${roto}`);
}

// ---------- Puente: la función real, con la base local y el ARCA simulado ----------
const secretos = { SUPABASE_URL: 'https://base.test', SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', ARCA_PRUEBA_CLAVE: par.clave, ARCA_PRUEBA_CERTIFICADO: certificado };
const m = await empresaParaFacturar({ cuit: CUIT });
const arca = crearArcaSimulado(espera);
let cortarBase = () => null;
const buscar = async (direccion, { headers, body, signal }) => {
  await new Promise((r) => { setTimeout(r, Math.random() * 3); });
  if (!direccion.startsWith('https://base.test')) {
    espera(/^https:\/\/(wsaahomo|wswhomo)\.afip\.gov\.ar\//.test(direccion) && signal, `solo el entorno de pruebas: ${direccion}`);
    const r = arca.contestar(headers.SOAPAction.replaceAll('"', ''), body);
    return new Response(r);
  }
  const funcion = direccion.split('/').pop();
  const usuario = headers.apikey === 'sb_secret_x' ? null : headers.Authorization.slice(7);
  if (usuario === 'vencida') return Response.json({ code: 'PGRST301', message: 'JWT expired' }, { status: 401 });
  const corte = usuario === null && cortarBase(funcion);
  if (corte === 'antes') throw new Error('corte');
  try {
    const r = await m.rpc(funcion, JSON.parse(body), usuario);
    if (corte === 'despues') throw Object.assign(new Error('corte'), { corte: true });
    return Response.json(r);
  } catch (error) {
    if (error.corte) throw error;
    return Response.json({ code: error.code, message: error.message }, { status: error.code === '42501' ? 403 : 400 });
  }
};
const llamar = async (cuerpo, { quien = 'jefa', metodo = 'POST', cabeceras = {}, leer = (n) => secretos[n] } = {}) => {
  const r = await atender(new Request('https://f.test', { method: metodo, headers: { ...(quien && { Authorization: `Bearer ${m.usuarios[quien] ?? quien}` }), ...cabeceras }, ...(metodo === 'POST' && { body: J(cuerpo) }) }), leer, buscar, { esperar: async () => {} });
  const contenido = await r.text();
  return { http: r.status, cabeceras: r.headers, ...(contenido && JSON.parse(contenido)) };
};
const enviar = (id, opciones) => llamar({ empresa_id: m.E, comprobante_id: id }, opciones);
console.error = () => {};

// ---------- H-V11 ----------
const A = await m.producto('A', 100, 21);
const B = await m.producto('B', 33.33, 10.5);
const Z = await m.producto('Z', 50, 0);
const inscripto = await m.cliente('Inscripto', 'responsable_inscripto', 'cuit', cuit(3071000001));
const final = await m.cliente('Final', 'consumidor_final');
let mensaje = '';
try { await m.vender(inscripto, [[A, 1, 100]]); } catch (error) { mensaje = error.message; }
espera(mensaje.includes('condición de IVA de la empresa'), `sin condición de IVA no se vende con factura: ${mensaje}`);
mensaje = '';
try { await m.persona('select public.ventas_crear_pedido($1,$2::jsonb,gen_random_uuid())', [m.E, J({ cliente_id: inscripto, marca: 'con_factura', lineas: [{ item_id: A, cantidad: 1, precio_esperado: 100 }] })]); } catch (error) { mensaje = error.message; }
espera(mensaje.includes('condición de IVA de la empresa'), `tampoco un pedido: ${mensaje}`);
await m.datosFiscales();
const factura = async (cliente = inscripto, lineas = [[A, 1, 100]]) => m.crear({ clase: 'factura', venta_id: await m.vender(cliente, lineas) });

// ---------- Quién puede ----------
const f1 = await factura();
igual((await enviar(f1, { quien: null })).http, 401, 'sin sesión');
igual((await enviar(f1, { quien: 'sb_publishable_x' })).http, 401, 'la clave pública no es una persona');
igual((await enviar(f1, { quien: 'vencida' })).http, 401, 'sesión vencida');
igual((await enviar(f1, { quien: 'ajena' })).http, 403, 'otra empresa');
igual((await enviar(f1, { quien: 'consulta' })).http, 403, 'solo consulta');
igual((await llamar({ empresa_id: m.E, comprobante_id: 'x' })).http, 400, 'dato raro');
igual((await enviar(m.E)).http, 404, 'comprobante inexistente');
igual((await enviar(f1, { metodo: 'GET' })).http, 405, 'solo POST');
igual((await enviar(f1, { leer: (n) => (n.startsWith('ARCA') ? undefined : secretos[n]) })).mensaje, 'Falta cargar el certificado de ARCA en el servidor.', 'sin certificado');
igual((await enviar(f1, { leer: (n) => (n === 'ARCA_PRUEBA_CLAVE' ? 'AAAA' : secretos[n]) })).http, 503, 'clave dañada');
igual([arca.pases, arca.envios], [0, 0], 'nada de eso llegó a ARCA');
const permiso = await enviar(f1, { metodo: 'OPTIONS', cabeceras: { Origin: 'https://erp.dromux.com' } });
igual([permiso.http, permiso.cabeceras.get('Access-Control-Allow-Origin')], [204, 'https://erp.dromux.com'], 'el sitio puede llamar');
igual((await enviar(f1, { metodo: 'OPTIONS', cabeceras: { Origin: 'https://otro.test' } })).cabeceras.get('Access-Control-Allow-Origin'), null, 'otro sitio no');
await m.dueno(`update private.facturacion_accesos set pedido_en = null`);

// ---------- Todo bien ----------
let r = await enviar(f1);
igual([r.http, r.estado, r.numero, r.cae_vence, r.detalles[0].codigo, r.aviso_cuenta], [200, 'autorizado', 1, '2027-01-20', 10217, null], 'autorizada');
espera(!J(r).includes('TT=='), 'el pase no sale del servidor');
r = await enviar(f1);
igual([r.estado, r.mensaje, arca.envios], ['autorizado', 'ARCA ya había autorizado este comprobante.', 1], 'apretar de nuevo no manda otra');
const mixta = await factura(inscripto, [[A, 3, 100], [B, 7, 33.33], [Z, 2, 50]]);
igual((await enviar(mixta)).estado, 'autorizado', 'varias alícuotas y un exento');
const enLibro = arca.libro.get(`${CUIT}/3/1/2`);
igual([enLibro.ImpOpEx, enLibro.ImpNeto, lista(enLibro.Iva.AlicIva).map((x) => x.Id)], ['100.00', '533.31', ['4', '5']], 'lo exento no va como alícuota');
const soloExento = await factura(inscripto, [[Z, 1, 50]]);
await enviar(soloExento);
igual(arca.libro.get(`${CUIT}/3/1/3`).Iva, undefined, 'solo exento: sin alícuotas');
const nc = await m.crear({ clase: 'nota_credito', comprobante_id: f1, motivo: 'devolución de prueba' });
const nd = await m.crear({ clase: 'nota_debito', comprobante_id: mixta, motivo: 'intereses de prueba', conceptos: [{ descripcion: 'Intereses', importe: 10, impuesto_porcentaje: 21 }] });
const fb = await factura(final);
igual([(await enviar(nc)).estado, (await enviar(nd)).estado, (await enviar(fb)).estado], ['autorizado', 'autorizado', 'autorizado'], 'notas y Factura B');
igual([arca.libro.get(`${CUIT}/3/3/1`).CbtesAsoc.CbteAsoc.Nro, arca.libro.get(`${CUIT}/3/6/1`).DocTipo, arca.pases], ['1', '99', 1], 'nota unida, consumidor final y un solo pase');
espera(!armarPedido({ codigo_arca: 11, exento: 0, no_gravado: 0, neto_gravado: 5, total: 5, total_impuesto: 0, fecha: '2026-12-30', receptor: {}, impuestos_detalle: [{ porcentaje: 0 }] }).includes('Iva>'), 'Factura C sin alícuotas');

// ---------- Cortes, uno por uno ----------
const unaVez = (metodo, falla, veces = 1) => { let quedan = veces; arca.fallar = (cual) => { if (cual !== metodo || !quedan) return null; quedan -= 1; return falla; }; };
const llaveA = `${CUIT}/3/1`;
const control = async (nota) => {
  const base = (await m.dueno(`select emisor->>'cuit' || '/' || punto_venta || '/' || codigo_arca || '/' || numero as k, cae from public.facturacion_comprobantes where estado='autorizado' order by 1`)).map((x) => [x.k, x.cae]);
  const propios = [...arca.libro].filter(([, d]) => !d.ajeno).map(([k, d]) => [k, d.cae]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  igual(base.sort((a, b) => (a[0] < b[0] ? -1 : 1)), propios, `${nota}: ARCA y el sistema coinciden`);
};
unaVez('FECAESolicitar', 'se_pierde');
let f = await factura();
r = await enviar(f);
igual([r.estado, r.numero], ['autorizado', 4], 'ARCA autorizó y la respuesta se perdió: la encuentra sola');
for (const corte of ['se_pierde', 'cortado', 'html']) {
  let primera = true;
  arca.fallar = (cual) => { if (cual === 'FECAESolicitar' && primera) { primera = false; return corte; } return cual === 'FECompConsultar' ? 'corta' : null; };
  f = await factura();
  const antes = arca.envios;
  igual((await enviar(f)).estado, 'enviado', `${corte}, sin poder consultar: queda esperando`);
  const otro = await factura();
  await enviar(otro);
  igual((await m.ver(otro)).estado, 'pendiente', 'el siguiente espera su turno');
  mensaje = '';
  try { await m.persona('select public.facturacion_descartar($1,$2)', [m.E, f]); } catch (error) { mensaje = error.message; }
  espera(mensaje.includes('todavía no se envió'), 'lo enviado no se descarta');
  arca.fallar = () => null;
  igual([(await enviar(otro)).estado, (await m.ver(f)).estado], ['autorizado', 'autorizado'], 'enviar el siguiente resuelve primero el que esperaba');
  igual(arca.envios - antes, 2, `${corte}: ni un envío de más`);
}
unaVez('FECAESolicitar', 'no_llega');
f = await factura();
igual((await enviar(f)).estado, 'enviado', 'nunca llegó: tampoco se da por perdida');
const numeroFijo = (await m.ver(f)).numero;
r = await enviar(f);
igual([r.estado, r.numero], ['autorizado', numeroFijo], 'se repite el mismo número');
await control('cortes');

// El primer envío llega tarde, después de haber vuelto a enviar.
unaVez('FECAESolicitar', 'llega_tarde');
f = await factura();
await enviar(f);
let primera = true;
arca.fallar = (cual) => { if (cual === 'FECAESolicitar' && primera) { primera = false; arca.soltarDemorados(); } return null; };
igual((await enviar(f)).estado, 'autorizado', 'llegó tarde y se cruzó con el reintento: una sola factura');
await control('llega tarde');
// Peor caso: el reintento sale rechazado y el primero todavía viaja.
unaVez('FECAESolicitar', 'llega_tarde');
f = await factura();
await enviar(f);
unaVez('FECAESolicitar', 10015);
igual([(await enviar(f)).estado, (await m.ver(f)).estado], ['enviado', 'enviado'], 'un rechazo no es definitivo mientras el primero pueda llegar');
arca.soltarDemorados();
igual((await enviar(f)).estado, 'autorizado', 'llegó el primero: se recupera');
await control('rechazo cruzado');

// ---------- Rechazos ----------
unaVez('FECAESolicitar', 10015);
f = await factura();
r = await enviar(f);
igual([r.estado, r.mensaje.startsWith('ARCA no encuentra el documento')], ['rechazado', true], 'rechazo explicado');
igual((await enviar(f)).mensaje, r.mensaje, 'el motivo queda guardado');
unaVez('FECAESolicitar', 10000);
f = await factura();
igual((await enviar(f)).estado, 'pendiente', 'problema de la empresa: el comprobante sigue sirviendo');
igual((await enviar(f)).estado, 'autorizado', 'arreglado, sale');
unaVez('FECAESolicitar', 501);
f = await factura();
igual([(await enviar(f)).estado, (await enviar(f)).estado], ['enviado', 'autorizado'], 'error interno de ARCA: no se sabe, se consulta');
unaVez('FECAESolicitar', 99999);
f = await factura();
espera((await enviar(f)).mensaje.includes('texto 99999 (código 99999)'), 'lo desconocido va con las palabras de ARCA');
arca.sinPermiso.add(CUIT);
f = await factura();
r = await enviar(f);
igual([r.http, r.mensaje.includes('autorización de esta empresa'), (await m.ver(f)).estado], [503, true, 'pendiente'], 'empresa sin autorizar en ARCA');
arca.sinPermiso.clear();
unaVez('FECompUltimoAutorizado', 'corta');
igual([(await enviar(f)).http, (await m.ver(f)).estado], [503, 'pendiente'], 'ARCA caído antes de empezar: no pasó nada');
arca.fallar = () => null;
await enviar(f);

// ---------- Otro sistema usa el mismo punto de venta ----------
f = await factura();
let metido = false;
arca.fallar = (cual) => { if (cual === 'FECAESolicitar' && !metido) { metido = true; Object.assign(arca.asentar(llaveA, { CbteDesde: arca.ultimo(llaveA) + 1, CbteHasta: arca.ultimo(llaveA) + 1, DocTipo: 80, DocNro: 1, CbteFch: '20261230', ImpTotal: 1, ImpNeto: 1, ImpIVA: 0, ImpOpEx: 0, ImpTotConc: 0 }), { ajeno: true }); } return null; };
r = await enviar(f);
igual([r.estado, r.numero], ['autorizado', arca.ultimo(llaveA)], 'le ganaron el número: toma el siguiente');
arca.fallar = () => null;
// ARCA no acepta la fecha elegida porque ya tiene uno más nuevo: sale con la de hoy.
const ventaVieja = await m.vender(inscripto, [[A, 1, 100]]);
const ayer = (await m.dueno(`select ((now() at time zone 'America/Argentina/Buenos_Aires')::date - 1)::text as d`))[0].d;
f = await m.crear({ clase: 'factura', venta_id: ventaVieja, fecha: ayer });
primera = true;
arca.fallar = (cual) => { if (cual === 'FECAESolicitar' && primera) { primera = false; return 10016; } return null; };
igual((await enviar(f)).estado, 'autorizado', 'fecha no aceptada: se corrige y sale');
await control('otro sistema');

// ---------- Cortes con la base ----------
for (const [funcion, corte] of [['facturacion_registrar_respuesta', 'antes'], ['facturacion_registrar_respuesta', 'despues'], ['facturacion_iniciar_envio', 'despues'], ['facturacion_anotar_intento', 'antes']]) {
  f = await factura();
  let quedan = 3;
  cortarBase = (cual) => { if (cual !== funcion || !quedan) return null; quedan -= 1; return corte; };
  const primerIntento = await enviar(f);
  espera(primerIntento.http === 500 || primerIntento.estado === 'autorizado', `corte ${funcion} ${corte}: ${J(primerIntento)}`);
  cortarBase = () => null;
  igual((await enviar(f)).estado, 'autorizado', `corte ${funcion} ${corte}: se recupera`);
}
await control('cortes con la base');

// ---------- Pase de acceso ----------
const vencerPase = async () => { arca.vigente = null; await m.dueno(`update private.facturacion_accesos set vence_en = now() - interval '1 minute', pedido_en = null`); };
await vencerPase();
let pasesAntes = arca.pases;
const varias = [];
for (let n = 0; n < 4; n += 1) varias.push(await factura(n % 2 ? final : inscripto));
const juntas = await Promise.all(varias.map((id) => enviar(id)));
igual(arca.pases - pasesAntes, 1, 'cuatro a la vez con el pase vencido: se pide uno solo');
espera(juntas.every((x) => ['autorizado', 'pendiente'].includes(x.estado) || x.http === 409), `a la vez: ${J(juntas.map((x) => [x.http, x.estado, x.mensaje]))}`);
for (const id of varias) await enviar(id);
await vencerPase();
unaVez('acceso', 'coe.notAuthorized');
f = await factura();
espera((await enviar(f)).mensaje.includes('Crear autorización a servicio'), 'certificado sin autorizar');
pasesAntes = arca.pases;
igual([(await enviar(f)).http, arca.pases], [503, pasesAntes], 'no insiste antes de un minuto');
await vencerPase();
igual((await enviar(f)).estado, 'autorizado', 'después sí');

// ---------- Dos personas aprietan a la vez ----------
f = await factura();
let enviosAntes = arca.envios;
const dobles = await Promise.all([enviar(f), enviar(f), enviar(f)]);
espera(dobles.some((x) => x.estado === 'autorizado'), `a la vez: ${J(dobles.map((x) => [x.http, x.estado, x.mensaje]))}`);
igual((await m.ver(f)).estado, 'autorizado', 'queda autorizada');
await control('a la vez');

// ---------- Al azar ----------
let semilla = 20261230;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };
const elegir = (opciones) => opciones[Math.floor(azar() * opciones.length)];
const CORTES = ['se_pierde', 'no_llega', 'llega_tarde', 'cortado', 'html', 501, 10015, 10000];
arca.fallar = (cual) => {
  if (azar() < 0.15) arca.soltarDemorados();
  if (azar() > 0.35) return null;
  if (cual === 'FECAESolicitar') return elegir(CORTES);
  if (cual === 'acceso') return null;
  return elegir(['corta', 'html', 501]);
};
cortarBase = () => (azar() < 0.04 ? elegir(['antes', 'despues']) : null);
const vivos = [];
const abiertos = async () => (await m.dueno(`select id from public.facturacion_comprobantes where estado in ('pendiente','enviado') order by creado_en`)).map((x) => x.id);
const clientes = [inscripto, final];
for (let n = 0; n < 120; n += 1) {
  let sueltos = await abiertos();
  while (sueltos.length < 4) { vivos.push(await factura(elegir(clientes), [[A, 1 + Math.floor(azar() * 5), 100]])); sueltos = await abiertos(); }
  await Promise.all(Array.from({ length: 1 + Math.floor(azar() * 3) }, () => enviar(elegir(sueltos))));
  if (azar() < 0.2) { const id = elegir(sueltos); await m.persona('select public.facturacion_descartar($1,$2)', [m.E, id]).catch(() => {}); }
  if (azar() < 0.1) { arca.soltarDemorados(); await m.pasarTiempo(); }
}
// Vuelve la calma: todo se resuelve.
arca.fallar = () => null;
cortarBase = () => null;
arca.soltarDemorados();
await m.pasarTiempo();
for (let vuelta = 0; vuelta < 2; vuelta += 1) for (const id of await abiertos()) await enviar(id);
const estados = Object.fromEntries((await m.dueno('select estado, count(*)::int as n from public.facturacion_comprobantes group by 1')).map((x) => [x.estado, x.n]));
igual([estados.enviado ?? 0, estados.pendiente ?? 0], [0, 0], `nada queda colgado: ${J(estados)}`);
await control('al azar');

// ---------- Permisos y pase, en la base ----------
for (const [sql, p] of [["select public.facturacion_tomar_acceso('prueba')", []], ['select public.facturacion_para_enviar($1,$2)', [m.E, f]], ['select * from private.facturacion_accesos', []]]) {
  mensaje = '';
  try { await m.persona(sql, p); } catch (error) { mensaje = error.message; }
  espera(mensaje.includes('permission denied'), `la administradora no llega: ${sql}`);
}
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');
const CAMBIO = '026_facturacion_conexion_con_arca.sql';
const controles = await m.dueno(leer(`cambios/comprobaciones/${CAMBIO}`));
espera(controles.length === 6 && controles.every((c) => c.correcto), `comprobación 026: ${J(controles)}`);

// ---------- Deshacer ----------
const limpia = await crearBase({ mostrar: false, hasta: '025' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const original = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== original, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
igual(await huella(), original, 'deshacer deja la estructura igual que antes');

console.log(`ARCA simulado: ${ok} correctas, ${fallas.length} fallas (${arca.envios} envíos, ${arca.libro.size} autorizados por ARCA, estados ${J(estados)})`);
if (fallas.length) { console.log([...new Set(fallas)].slice(0, 40).join('\n')); process.exitCode = 1; }
