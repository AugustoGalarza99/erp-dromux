// Un ARCA de mentira: lleva su propio libro de comprobantes, controla números e importes y falla cuando se le pide.
import { escapar, leerXml, lista } from '../../functions/facturar-arca/xml.js';

const J = JSON.stringify;
const sobre = (contenido) => `<?xml version="1.0"?><soap:Envelope xmlns:soap="x"><soap:Body>${contenido}</soap:Body></soap:Envelope>`;
const errores = (...codigos) => (codigos.length ? `<Errors>${codigos.map((c) => `<Err><Code>${c}</Code><Msg>texto ${c}</Msg></Err>`).join('')}</Errors>` : '');
const ORDEN = ['Concepto', 'DocTipo', 'DocNro', 'CbteDesde', 'CbteHasta', 'CbteFch', 'ImpTotal', 'ImpTotConc', 'ImpNeto', 'ImpOpEx', 'ImpTrib', 'ImpIVA', 'MonId', 'MonCotiz', 'CondicionIVAReceptorId', 'CbtesAsoc', 'Iva'];
// «espera(condición, nota)»: cómo anota la prueba lo que no cierra.
export function crearArcaSimulado(espera) {
  const libro = new Map();
  const arca = { libro, pases: 0, envios: 0, vigente: null, fallar: () => null, sinPermiso: new Set(), demorados: [], caeSiguiente: 70000000000000 };
  const llave = (c, p, t) => `${c}/${Number(p)}/${Number(t)}`;
  arca.ultimo = (k) => Math.max(0, ...[...libro.keys()].filter((x) => x.startsWith(`${k}/`)).map((x) => Number(x.split('/')[3])));
  arca.asentar = (k, d) => {
    const n = Number(d.CbteDesde);
    if (n !== arca.ultimo(k) + 1) return null;
    arca.caeSiguiente += 1;
    const x = { ...d, cae: String(arca.caeSiguiente) };
    libro.set(`${k}/${n}`, x);
    return x;
  };
  arca.soltarDemorados = () => { for (const [k, d] of arca.demorados.splice(0)) arca.asentar(k, d); };
  arca.contestar = (accion, cuerpo) => {
    const pedido = leerXml(cuerpo).Envelope.Body;
    if (pedido.loginCms) {
      arca.pases += 1;
      const falla = arca.fallar('acceso');
      if (falla === 'corta') throw new Error('corte');
      if (falla) return sobre(`<soap:Fault><faultcode>ns1:${falla}</faultcode><faultstring>no</faultstring></soap:Fault>`);
      if (arca.vigente > Date.now()) return sobre('<soap:Fault><faultcode>ns1:coe.alreadyAuthenticated</faultcode><faultstring>ya</faultstring></soap:Fault>');
      arca.vigente = Date.now() + 12 * 3600000;
      return sobre(`<loginCmsResponse><loginCmsReturn>${escapar(`<?xml version="1.0"?><loginTicketResponse version="1.0"><header><expirationTime>${new Date(arca.vigente).toISOString()}</expirationTime></header><credentials><token>TT==</token><sign>SS&amp;</sign></credentials></loginTicketResponse>`)}</loginCmsReturn></loginCmsResponse>`);
    }
    const metodo = accion.split('/').pop();
    const x = pedido[metodo];
    const responder = (r) => sobre(`<${metodo}Response><${metodo}Result>${r}</${metodo}Result></${metodo}Response>`);
    if (x.Auth.Token !== 'TT==' || x.Auth.Sign !== 'SS&' || arca.sinPermiso.has(x.Auth.Cuit)) return responder(errores(600));
    const falla = arca.fallar(metodo);
    if (falla === 'corta') throw new Error('corte');
    if (falla === 'html') return '<html><body>Mantenimiento<br></body></html>';
    if (metodo === 'FECompUltimoAutorizado') {
      if (falla) return responder(errores(falla));
      return responder(`<PtoVta>${x.PtoVta}</PtoVta><CbteTipo>${x.CbteTipo}</CbteTipo><CbteNro>${arca.ultimo(llave(x.Auth.Cuit, x.PtoVta, x.CbteTipo))}</CbteNro>`);
    }
    if (metodo === 'FECompConsultar') {
      if (falla) return responder(errores(falla));
      const q = x.FeCompConsReq;
      const d = libro.get(`${llave(x.Auth.Cuit, q.PtoVta, q.CbteTipo)}/${Number(q.CbteNro)}`);
      if (!d) return responder(errores(602));
      return responder(`<ResultGet>${['DocTipo', 'DocNro', 'CbteDesde', 'CbteHasta', 'CbteFch', 'ImpTotal', 'ImpTotConc', 'ImpNeto', 'ImpOpEx', 'ImpIVA'].map((c) => `<${c}>${String(d[c]).replace(/\.00$/, '')}</${c}>`).join('')
      }<Resultado>A</Resultado><CodAutorizacion>${d.cae}</CodAutorizacion><EmisionTipo>CAE</EmisionTipo><FchVto>20270120</FchVto><PtoVta>${q.PtoVta}</PtoVta><CbteTipo>${q.CbteTipo}</CbteTipo></ResultGet>`);
    }
    arca.envios += 1;
    const cab = x.FeCAEReq.FeCabReq;
    const d = x.FeCAEReq.FeDetReq.FECAEDetRequest;
    const k = llave(x.Auth.Cuit, cab.PtoVta, cab.CbteTipo);
    // El orden de los datos es el que publica ARCA, y los importes tienen que cerrar.
    const campos = Object.keys(d);
    espera(campos.every((c, i) => ORDEN.includes(c) && (!i || ORDEN.indexOf(c) > ORDEN.indexOf(campos[i - 1]))), `orden de los datos: ${campos}`);
    const s = (c) => Math.round(Number(d[c]) * 100);
    const iva = lista(d.Iva?.AlicIva);
    espera(s('ImpTotal') === s('ImpTotConc') + s('ImpNeto') + s('ImpOpEx') + s('ImpIVA') + s('ImpTrib'), 'el total cierra');
    const [pBase, pIva] = ['BaseImp', 'Importe'].map((c) => iva.reduce((t, a) => t + Math.round(Number(a[c]) * 100), 0));
    espera(Number(cab.CbteTipo) > 10 ? !iva.length && !s('ImpIVA') : pIva === s('ImpIVA') && pBase === s('ImpNeto'), `el IVA cierra: ${J(d)}`);
    espera(![2, 3, 7, 8, 12, 13].includes(Number(cab.CbteTipo)) || d.CbtesAsoc?.CbteAsoc?.Nro, 'la nota dice qué corrige');
    const rechazar = (codigo) => responder(`<FeCabResp><Resultado>R</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><CbteDesde>${d.CbteDesde}</CbteDesde><Resultado>R</Resultado><Observaciones><Obs><Code>${codigo}</Code><Msg>texto ${codigo}</Msg></Obs></Observaciones><CAE></CAE></FECAEDetResponse></FeDetResp>`);
    if (falla === 'no_llega') throw new Error('corte');
    if (falla === 'llega_tarde') { arca.demorados.push([k, d]); throw new Error('corte'); }
    if ([500, 501].includes(falla)) return responder(errores(falla));
    if (falla === 10000) return responder(errores(10000));
    if (typeof falla === 'number') return rechazar(falla);
    const hecho = arca.asentar(k, d);
    if (!hecho) return responder(errores(10016));
    if (falla === 'se_pierde') throw new Error('corte');
    const r = responder(`<FeCabResp><Resultado>A</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><CbteDesde>${d.CbteDesde}</CbteDesde><Resultado>A</Resultado><Observaciones><Obs><Code>10217</Code><Msg>aviso</Msg></Obs></Observaciones><CAE>${hecho.cae}</CAE><CAEFchVto>20270120</CAEFchVto></FECAEDetResponse></FeDetResp>`);
    return falla === 'cortado' ? r.slice(0, -40) : r;
  };
  return arca;
}
