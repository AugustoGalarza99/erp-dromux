// El recorrido completo de un comprobante hasta ARCA. La regla: ante la duda se pregunta, y no se emite otro número.
//   1. La base fija el número y lo deja «enviado» ANTES de salir. 2. Se anota el intento. 3. Se envía.
//   4. Si no hubo respuesta, se consulta ese número; si ARCA no lo tiene, se repite el MISMO número: solo uno puede entrar.
import { esElMismo } from './arca.js';
import { ErrorArca, esDeLaEmpresa, explicar } from './errores.js';

const ESPERA = 'ARCA todavía no confirmó este comprobante. No hagas otro: volvé a consultar en unos 10 minutos.';
const esperando = (mensaje = ESPERA) => ({ estado: 'enviado', mensaje });

export async function enviarComprobante({ base, crearConexion, empresa, comprobante }) {
  const ids = (id) => ({ p_empresa: empresa, p_comprobante: id });
  let actual = await base('facturacion_para_enviar', ids(comprobante));
  if (!['pendiente', 'enviado'].includes(actual.estado)) return yaResuelto(actual);
  const arca = crearConexion(actual.entorno);
  const iniciar = (id, numero) => base('facturacion_iniciar_envio', { ...ids(id), p_numero: numero });

  async function registrar(id, datos, respuesta) {
    const p = { ...ids(id), p_respuesta: { ...respuesta, numero: datos.numero } };
    for (let vez = 1; ; vez += 1) {
      try { return await base('facturacion_registrar_respuesta', p); } catch (error) {
        // Un corte con la base se reintenta; si no alcanza, queda «enviado» y la próxima consulta lo recupera.
        if (error.codigo !== 'conexion' || vez === 3) throw error;
        await arca.esperar(500 * vez);
      }
    }
  }
  async function anotarEncontrado(id, datos, encontrado) {
    if (!esElMismo(encontrado, datos)) {
      await registrar(id, datos, { resultado: 'no_enviado', numero_ajeno: true });
      return { estado: 'pendiente', otra_vuelta: true };
    }
    return anotarAutorizado(id, datos, encontrado);
  }
  async function anotarAutorizado(id, datos, { cae, cae_vence, observaciones }) {
    const r = await registrar(id, datos, { resultado: 'autorizado', cae, cae_vence, observaciones });
    if (r.estado === 'pendiente') return { estado: 'pendiente', otra_vuelta: true };
    return { estado: r.estado, numero: datos.numero, cae, cae_vence, aviso_cuenta: r.aviso_cuenta, detalles: observaciones, mensaje: 'ARCA autorizó el comprobante.' };
  }
  async function anotarNegativa(id, datos, resultado, errores, mensaje = explicar(errores), extra = {}) {
    const r = await registrar(id, datos, { resultado, errores, mensaje, ...extra });
    return r.esperar ? esperando() : { estado: r.estado, mensaje, detalles: errores };
  }

  // Un comprobante con número ya fijado: averigua qué pasó y, si hace falta, lo envía.
  async function resolver(id, datos) {
    if (datos.ya_enviado) {
      const encontrado = await arca.consultar(datos);
      if (encontrado) return anotarEncontrado(id, datos, encontrado);
      if (await arca.ultimo(datos) >= datos.numero) return esperando();
    }
    await base('facturacion_anotar_intento', { ...ids(id), p_numero: datos.numero });
    const envio = await arca.solicitar(datos);
    if (envio.tipo === 'autorizado') return anotarAutorizado(id, datos, envio);
    const numeroOFecha = envio.tipo === 'rechazado' && envio.errores.some(({ codigo }) => codigo === 10016);
    if (envio.tipo === 'rechazado' && !numeroOFecha) return anotarNegativa(id, datos, esDeLaEmpresa(envio.errores) ? 'no_enviado' : 'rechazado', envio.errores);
    try {
      if (envio.tipo === 'sin_respuesta') await arca.esperar(3000);
      const encontrado = await arca.consultar(datos);
      if (encontrado) return await anotarEncontrado(id, datos, encontrado);
      if (numeroOFecha && await arca.ultimo(datos) < datos.numero) {
        const r = await anotarNegativa(id, datos, 'no_enviado', envio.errores, 'ARCA no aceptó el número o la fecha. Volvé a enviarlo: sale con la fecha de hoy.', { usar_fecha_de_hoy: true });
        return { ...r, otra_vuelta: r.estado === 'pendiente' };
      }
    } catch (error) {
      // Solo se perdona no poder preguntar; un problema de la base sí tiene que verse.
      if (!(error instanceof ErrorArca)) throw error;
    }
    return esperando();
  }

  if (actual.estado === 'pendiente' && actual.esperando) {
    const otro = await resolver(actual.esperando, await iniciar(actual.esperando, null));
    if (otro.estado === 'enviado') return { estado: 'pendiente', mensaje: 'Hay otro comprobante del mismo punto de venta esperando a ARCA. Este sale cuando se resuelva: volvé a probar en unos 10 minutos.' };
    actual = await base('facturacion_para_enviar', ids(comprobante));
  }
  let final;
  for (let vuelta = 0; vuelta < 3; vuelta += 1) {
    const numero = actual.estado === 'pendiente' ? await arca.ultimo(actual) + 1 : null;
    final = await resolver(comprobante, await iniciar(comprobante, numero));
    if (!final.otra_vuelta) break;
    actual = { ...actual, estado: 'pendiente' };
  }
  if (!final.otra_vuelta) return final;
  return { estado: 'pendiente', mensaje: final.mensaje ?? 'Otro sistema está usando los números de este punto de venta. Volvé a probar en unos minutos.' };
}

function yaResuelto(d) {
  if (d.estado === 'autorizado') {
    return { estado: d.estado, numero: d.numero, cae: d.cae, cae_vence: d.cae_vence, aviso_cuenta: d.aviso_cuenta, mensaje: 'ARCA ya había autorizado este comprobante.' };
  }
  return { estado: d.estado, mensaje: d.estado === 'rechazado' ? d.respuesta?.mensaje ?? 'ARCA rechazó este comprobante.' : 'Ese comprobante se descartó.' };
}
