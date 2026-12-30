// Prueba con el ARCA de homologación verdadero: comprobantes sin valor fiscal. La base es la local, en memoria: no toca Supabase.
// No está en «base:probar»: necesita el certificado del dueño e internet. Se corre con «npm run arca:probar».
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { crearArca } from '../../functions/facturar-arca/arca.js';
import { enviarComprobante } from '../../functions/facturar-arca/envio.js';
import { ErrorArca } from '../../functions/facturar-arca/errores.js';
import { empresaParaFacturar } from './apoyo_facturacion.mjs';

export async function probarConArca(datos) {
  try { return await recorrer(datos); } catch (error) {
    if (!(error instanceof ErrorArca)) throw error;
    console.log(`\n MAL   ${error.message}${error.detalles.map((d) => ` · ${d.codigo}: ${d.texto}`).join('')}\nCopiame esto.`);
    return false;
  }
}

async function recorrer({ clave, certificado, cuit, representado, archivoPase }) {
  const emisor = representado ?? cuit;
  const inscripta = Boolean(representado);
  console.log(`Probando con el ARCA de prueba ${inscripta ? 'una empresa Responsable Inscripto (A y B)' : 'tu CUIT, como monotributista (C)'}. Tarda cerca de un minuto.\n`);
  const m = await empresaParaFacturar({ cuit: emisor, condicion: inscripta ? 'responsable_inscripto' : 'monotributista', punto: 1 });
  let bien = true;
  const anotar = (condicion, texto, extra = '') => {
    if (!condicion) bien = false;
    console.log(`${condicion ? ' BIEN ' : ' MAL  '} ${texto}${extra ? ` · ${extra}` : ''}`);
  };

  // ARCA no da otro pase mientras el anterior sirva: se guarda junto al certificado y se reutiliza.
  if (existsSync(archivoPase)) {
    const p = JSON.parse(readFileSync(archivoPase, 'utf8'));
    if (new Date(p.p_vence) > Date.now() + 600000) {
      await m.rpc('facturacion_tomar_acceso', { p_entorno: 'prueba' });
      await m.rpc('facturacion_guardar_acceso', p);
    }
  }
  const base = async (funcion, datos) => {
    if (funcion === 'facturacion_guardar_acceso') writeFileSync(archivoPase, JSON.stringify(datos), { mode: 0o600 });
    return m.rpc(funcion, datos);
  };
  let corte = null;
  let envios = 0;
  const buscar = async (direccion, opciones) => {
    const accion = opciones.headers.SOAPAction;
    const esEnvio = accion.includes('FECAESolicitar');
    if (esEnvio) envios += 1;
    if (corte === 'no_llega' && esEnvio) throw new Error('corte de prueba');
    if (corte && accion.includes('FECompConsultar')) throw new Error('corte de prueba');
    const respuesta = await fetch(direccion, opciones);
    if (corte === 'se_pierde' && esEnvio) { await respuesta.text(); throw new Error('corte de prueba'); }
    return respuesta;
  };
  const crearConexion = (entorno) => crearArca({ entorno, clave, certificado, base, buscar });
  const enviar = (id) => enviarComprobante({ base, crearConexion, empresa: m.E, comprobante: id });
  const arca = crearConexion('prueba');

  const codigos = await arca.codigosDeIva(emisor);
  anotar([3, 4, 5, 6, 8, 9].every((c) => codigos.includes(c)), 'ARCA reconoce el certificado, y los códigos de IVA son los del sistema', codigos.join(', '));

  await m.datosFiscales();
  const A = await m.producto('A', 100, 21);
  const B = await m.producto('B', 33.33, 10.5);
  const Z = await m.producto('Z', 50, 0);
  const final = await m.cliente('Consumidor final', 'consumidor_final');
  // Para la Factura A el cliente es el dueño del certificado: así no se usan datos de otra persona.
  const conCuit = inscripta && await m.cliente('Cliente con CUIT', 'monotributista', 'cuit', cuit);
  const factura = async (cliente, lineas = [[A, 1, 100]]) => m.crear({ clase: 'factura', venta_id: await m.vender(cliente, lineas) });
  const contar = (r) => (r.estado === 'autorizado' ? `Nº ${r.numero}, CAE ${r.cae}` : `${r.estado}: ${r.mensaje}`);
  async function emitir(texto, id) {
    const r = await enviar(id);
    anotar(r.estado === 'autorizado', texto, contar(r));
    return r.estado === 'autorizado';
  }

  for (const [letra, cliente] of inscripta ? [['A', conCuit], ['B', final]] : [['C', final]]) {
    const f = await factura(cliente, [[A, 2, 100], [B, 3, 33.33], [Z, 1, 50]]);
    if (!await emitir(`Factura ${letra}`, f)) continue;
    await emitir(`Nota de crédito ${letra}`, await m.crear({ clase: 'nota_credito', comprobante_id: f, motivo: 'devolución de prueba' }));
    await emitir(`Nota de débito ${letra}`, await m.crear({ clase: 'nota_debito', comprobante_id: f, motivo: 'intereses de prueba',
      conceptos: [{ descripcion: 'Intereses', importe: 10, impuesto_porcentaje: 21 }] }));
  }
  for (const [falla, texto] of [['se_pierde', 'se cortó después de que ARCA autorizó'], ['no_llega', 'se cortó antes de llegar a ARCA']]) {
    const f = await factura(final);
    corte = falla;
    const primero = await enviar(f);
    corte = null;
    const { numero } = await m.ver(f);
    const antes = envios;
    const segundo = await enviar(f);
    const ultimo = await arca.ultimo(await m.rpc('facturacion_para_enviar', { p_empresa: m.E, p_comprobante: f }));
    anotar(primero.estado === 'enviado' && segundo.estado === 'autorizado' && Number(segundo.numero) === Number(numero) && ultimo === Number(numero)
      && envios - antes === (falla === 'se_pierde' ? 0 : 1), `Corte: ${texto}. Una sola factura`, contar(segundo));
  }
  const ajeno = await arca.ultimo({ cuit: '20123456786', punto_venta: 1, codigo_arca: 11 }).then(() => 'ARCA lo aceptó', (error) => error.message);
  anotar(ajeno.includes('autorización'), 'Una empresa que no autorizó a Dromux no puede facturar', ajeno);
  // Informativo: según el tipo de comprobante, ARCA lo rechaza o solo lo observa.
  const inventado = await enviar(await factura(await m.cliente('CUIT inventado', 'responsable_inscripto', 'cuit', '30999999995')));
  const avisos = (inventado.detalles ?? []).map((d) => d.codigo).join(', ');
  console.log(` DATO  Cliente con un CUIT que no existe · ${contar(inventado)}${avisos ? ` · avisos ${avisos}` : ''}`);
  console.log(bien ? '\nTodo bien.' : '\nHubo algo mal: copiame todo lo de arriba.');
  return bien;
}
