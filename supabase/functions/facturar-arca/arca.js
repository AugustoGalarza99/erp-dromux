// Conversación con ARCA: pase de acceso (WSAA) y factura electrónica (WSFEv1). Manual v4.8, vigente desde el 1/12/2026.
// Cada consulta distingue tres finales: «sí», «no» y «no se sabe». Lo que no se entiende es siempre «no se sabe».
import { firmarCms } from './firma.js';
import { ErrorArca, INTERNOS, explicar } from './errores.js';
import { escapar, leerXml, lista } from './xml.js';

// Solo el entorno de pruebas. El real se agrega en la sesión 17, con autorización del dueño.
export const DIRECCIONES = {
  prueba: { acceso: 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms', facturas: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx' },
};
const ESPACIO = 'http://ar.gov.afip.dif.FEV1/';
const pausa = (ms) => new Promise((listo) => { setTimeout(listo, ms); });
const importe = (valor) => Number(valor ?? 0).toFixed(2);
const fechaCorta = (valor) => String(valor).replaceAll('-', '');
const fechaLarga = (valor) => (/^\d{8}/.test(valor ?? '') ? `${valor.slice(0, 4)}-${valor.slice(4, 6)}-${valor.slice(6, 8)}` : null);
const etiqueta = (nombre, contenido) => `<ar:${nombre}>${contenido}</ar:${nombre}>`;
const detallesDe = (grupo, nombre) => lista(grupo?.[nombre]).map((x) => ({ codigo: Number(x.Code), texto: x.Msg || '' }));
const horaArgentina = (ms) => `${new Date(ms - 3 * 3600000).toISOString().slice(0, 19)}-03:00`;

export function crearArca({ entorno, clave, certificado, base, limite = Infinity, buscar = fetch, esperar = pausa }) {
  const direcciones = DIRECCIONES[entorno];
  if (!direcciones) throw new ErrorArca('Todavía no se factura de verdad: la conexión funciona solo en modo de prueba.', { codigo: 'entorno' });

  async function pedir(direccion, accion, cuerpo, segundos) {
    const queda = limite - Date.now();
    if (queda < 1000) throw new ErrorArca('ARCA está tardando mucho. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta' });
    try {
      const respuesta = await buscar(direccion, {
        method: 'POST',
        headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${accion}"` },
        body: `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="${ESPACIO}"><soapenv:Header/><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`,
        redirect: 'error',
        signal: AbortSignal.timeout(Math.min(segundos * 1000, queda)),
      });
      return leerXml(await respuesta.text()).Envelope.Body;
    } catch {
      throw new ErrorArca('ARCA no está respondiendo. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta' });
    }
  }

  // ---------- Pase de acceso ----------
  async function pedirPase() {
    const ahora = Date.now();
    const solicitud = `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora / 1000)}</uniqueId>`
      + `<generationTime>${horaArgentina(ahora - 600000)}</generationTime><expirationTime>${horaArgentina(ahora + 600000)}</expirationTime></header><service>wsfe</service></loginTicketRequest>`;
    let firmado;
    try { firmado = await firmarCms(solicitud, clave, certificado); } catch {
      throw new ErrorArca('La clave o el certificado de Dromux están mal guardados en el servidor.', { codigo: 'certificado' });
    }
    const cuerpo = await pedir(direcciones.acceso, '',
      `<w:loginCms xmlns:w="http://wsaa.view.sua.dvadac.desein.afip.gov"><w:in0>${firmado}</w:in0></w:loginCms>`, 20);
    if (cuerpo.Fault) {
      const codigo = String(cuerpo.Fault.faultcode ?? '').split(':').pop();
      const detalles = [{ codigo, texto: String(cuerpo.Fault.faultstring ?? '') }];
      throw new ErrorArca(explicar(detalles), { codigo: 'acceso', detalles });
    }
    let pase;
    try { pase = leerXml(cuerpo.loginCmsResponse.loginCmsReturn).loginTicketResponse; } catch { pase = null; }
    const datos = { token: pase?.credentials?.token, firma: pase?.credentials?.sign, vence: pase?.header?.expirationTime };
    if (!datos.token || !datos.firma || !datos.vence) throw new ErrorArca('ARCA entregó un pase incompleto. Volvé a probar en unos minutos.', { codigo: 'acceso' });
    return datos;
  }

  let pase = null;
  async function acceso() {
    for (let vez = 0; !pase && vez < 6; vez += 1) {
      const actual = await base('facturacion_tomar_acceso', { p_entorno: entorno });
      if (actual.estado === 'listo') pase = actual;
      else if (actual.estado === 'pedir') {
        const nuevo = await pedirPase();
        pase = nuevo;
        // Si no se guarda, ARCA no da otro por horas: se insiste. Aunque falle, este envío sigue con el que tiene.
        for (let intento = 0; intento < 3; intento += 1) {
          try {
            await base('facturacion_guardar_acceso', { p_entorno: entorno, p_token: nuevo.token, p_firma: nuevo.firma, p_vence: nuevo.vence });
            break;
          } catch { await esperar(500); }
        }
      } else await esperar(2000);
    }
    if (!pase) throw new ErrorArca('Se está renovando el pase de ARCA. Volvé a probar en un minuto.', { codigo: 'acceso' });
    return pase;
  }

  async function facturas(metodo, cuit, contenido = '', segundos = 20) {
    const { token, firma } = await acceso();
    const autorizacion = etiqueta('Auth', etiqueta('Token', escapar(token)) + etiqueta('Sign', escapar(firma)) + etiqueta('Cuit', cuit));
    const cuerpo = await pedir(direcciones.facturas, ESPACIO + metodo, etiqueta(metodo, autorizacion + contenido), segundos);
    const resultado = cuerpo[`${metodo}Response`]?.[`${metodo}Result`];
    if (!resultado) throw new ErrorArca('ARCA no pudo atender el pedido. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta' });
    return { resultado, errores: detallesDe(resultado.Errors, 'Err') };
  }
  const frenar = (errores) => {
    if (errores.some(({ codigo }) => INTERNOS.has(codigo))) throw new ErrorArca('ARCA tuvo un problema interno. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta', detalles: errores });
    if (errores.length) throw new ErrorArca(explicar(errores), { codigo: 'arca', detalles: errores });
  };

  return {
    entorno,
    esperar,
    acceso,

    async ultimo({ cuit, punto_venta: punto, codigo_arca: tipo }) {
      const { resultado, errores } = await facturas('FECompUltimoAutorizado', cuit, etiqueta('PtoVta', punto) + etiqueta('CbteTipo', tipo));
      frenar(errores);
      const numero = Number(resultado.CbteNro);
      if (!Number.isInteger(numero) || resultado.CbteNro === '' || Number(resultado.PtoVta) !== Number(punto) || Number(resultado.CbteTipo) !== Number(tipo)) {
        throw new ErrorArca('ARCA no informó el último número. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta' });
      }
      return numero;
    },

    // Devuelve el comprobante que ARCA tiene con ese número, o null si confirma que no hay ninguno.
    async consultar({ cuit, punto_venta: punto, codigo_arca: tipo, numero }) {
      const { resultado, errores } = await facturas('FECompConsultar', cuit,
        etiqueta('FeCompConsReq', etiqueta('CbteTipo', tipo) + etiqueta('CbteNro', numero) + etiqueta('PtoVta', punto)));
      if (errores.some(({ codigo }) => codigo === 602)) return null;
      frenar(errores);
      const x = resultado.ResultGet;
      if (!x?.CodAutorizacion || Number(x.CbteDesde) !== Number(numero) || Number(x.PtoVta) !== Number(punto) || Number(x.CbteTipo) !== Number(tipo)) {
        throw new ErrorArca('ARCA contestó algo que no corresponde a lo consultado. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta' });
      }
      return { ...x, cae: x.CodAutorizacion, cae_vence: fechaLarga(x.FchVto), observaciones: detallesDe(x.Observaciones, 'Obs') };
    },

    // autorizado · rechazado · sin_respuesta. Nunca lanza un error después de haber enviado.
    async solicitar(d) {
      // El pase se consigue antes: si falla, todavía no salió nada.
      await acceso();
      if (limite - Date.now() < 50000) throw new ErrorArca('ARCA está tardando mucho. Volvé a probar en unos minutos.', { codigo: 'sin_respuesta' });
      try {
        const { resultado, errores } = await facturas('FECAESolicitar', d.cuit, etiqueta('FeCAEReq', armarPedido(d)), 45);
        if (errores.some(({ codigo }) => INTERNOS.has(codigo))) return { tipo: 'sin_respuesta' };
        const detalle = lista(resultado.FeDetResp?.FECAEDetResponse)[0];
        const observaciones = detallesDe(detalle?.Observaciones, 'Obs');
        if (detalle?.Resultado === 'A' && Number(detalle.CbteDesde) === Number(d.numero) && /^\d{14}$/.test(detalle.CAE) && fechaLarga(detalle.CAEFchVto)) {
          return { tipo: 'autorizado', cae: detalle.CAE, cae_vence: fechaLarga(detalle.CAEFchVto), observaciones };
        }
        const rechazado = detalle ? detalle.Resultado === 'R' && !detalle.CAE : errores.length > 0;
        return rechazado ? { tipo: 'rechazado', errores: [...errores, ...observaciones] } : { tipo: 'sin_respuesta' };
      } catch { return { tipo: 'sin_respuesta' }; }
    },

    // Solo para la prueba con ARCA: que los códigos guardados en la base sean los que ARCA usa.
    async codigosDeIva(cuit) {
      const { resultado, errores } = await facturas('FEParamGetTiposIva', cuit);
      frenar(errores);
      return lista(resultado.ResultGet?.IvaTipo).map((x) => Number(x.Id));
    },
  };
}

export function armarPedido(d) {
  // Lo exento y lo no gravado van en su propio importe: solo un IVA 0 «gravado» se informa como alícuota.
  const sinGravar = Number(d.exento) + Number(d.no_gravado) > 0;
  const alicuotas = Number(d.codigo_arca) > 10 ? [] : d.impuestos_detalle.filter((x) => Number(x.porcentaje) > 0 || !sinGravar);
  const asociado = d.asociado && etiqueta('CbtesAsoc', etiqueta('CbteAsoc', etiqueta('Tipo', d.asociado.codigo_arca) + etiqueta('PtoVta', d.asociado.punto_venta)
    + etiqueta('Nro', d.asociado.numero) + etiqueta('Cuit', d.asociado.cuit) + etiqueta('CbteFch', fechaCorta(d.asociado.fecha))));
  return etiqueta('FeCabReq', etiqueta('CantReg', 1) + etiqueta('PtoVta', d.punto_venta) + etiqueta('CbteTipo', d.codigo_arca))
    + etiqueta('FeDetReq', etiqueta('FECAEDetRequest', etiqueta('Concepto', 1) + etiqueta('DocTipo', d.receptor.documento_codigo)
      + etiqueta('DocNro', escapar(d.receptor.documento)) + etiqueta('CbteDesde', d.numero) + etiqueta('CbteHasta', d.numero)
      + etiqueta('CbteFch', fechaCorta(d.fecha)) + etiqueta('ImpTotal', importe(d.total)) + etiqueta('ImpTotConc', importe(d.no_gravado))
      + etiqueta('ImpNeto', importe(d.neto_gravado)) + etiqueta('ImpOpEx', importe(d.exento)) + etiqueta('ImpTrib', '0.00')
      + etiqueta('ImpIVA', importe(d.total_impuesto)) + etiqueta('MonId', 'PES') + etiqueta('MonCotiz', 1)
      + etiqueta('CondicionIVAReceptorId', d.receptor.condicion_codigo) + (asociado || '')
      + (alicuotas.length ? etiqueta('Iva', alicuotas.map((x) => etiqueta('AlicIva', etiqueta('Id', x.codigo) + etiqueta('BaseImp', importe(x.base))
        + etiqueta('Importe', importe(x.impuesto)))).join('')) : '')));
}

// ¿Lo que ARCA tiene con ese número es este mismo comprobante?
export function esElMismo(encontrado, d) {
  const iguales = [['DocTipo', d.receptor.documento_codigo], ['DocNro', d.receptor.documento], ['CbteFch', fechaCorta(d.fecha)], ['CbteHasta', d.numero]];
  const importes = [['ImpTotal', d.total], ['ImpNeto', d.neto_gravado], ['ImpIVA', d.total_impuesto], ['ImpOpEx', d.exento], ['ImpTotConc', d.no_gravado]];
  return encontrado.EmisionTipo === 'CAE' && encontrado.Resultado === 'A' && iguales.every(([campo, valor]) => Number(encontrado[campo]) === Number(valor))
    && importes.every(([campo, valor]) => importe(encontrado[campo]) === importe(valor));
}
