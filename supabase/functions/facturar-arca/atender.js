// Recibe el pedido de la aplicación: comprueba quién es y qué puede hacer, y recién después usa los permisos del servidor.
import { crearArca } from './arca.js';
import { enviarComprobante } from './envio.js';
import { ErrorArca } from './errores.js';

const ORIGENES = ['https://erp.dromux.com', 'http://localhost:5173', 'http://127.0.0.1:5173'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const SEGUNDOS = 130;

class ErrorBase extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo; }
}

// Las claves nuevas de Supabase vienen en una lista por nombre; las anteriores, sueltas. Sirven las dos.
function claveDe(leer, nueva, anterior) {
  try {
    const claves = JSON.parse(leer(nueva) || '{}');
    const clave = claves.default ?? Object.values(claves)[0];
    if (clave) return clave;
  } catch { /* sigue con la anterior */ }
  return leer(anterior);
}

function crearBase(direccion, clave, sesion, buscar) {
  const portador = sesion ?? (clave?.startsWith('eyJ') ? clave : null);
  return async (funcion, datos) => {
    let respuesta;
    let contenido;
    try {
      respuesta = await buscar(`${direccion}/rest/v1/rpc/${funcion}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: clave, ...(portador && { Authorization: `Bearer ${portador}` }) },
        body: JSON.stringify(datos),
        signal: AbortSignal.timeout(15000),
      });
      const texto = await respuesta.text();
      contenido = texto ? JSON.parse(texto) : null;
    } catch { throw new ErrorBase('No se pudo hablar con la base.', 'conexion'); }
    if (respuesta.ok) return contenido;
    throw new ErrorBase(contenido?.message ?? 'La base no aceptó el pedido.', contenido?.code ?? (respuesta.status >= 500 ? 'conexion' : `http_${respuesta.status}`));
  };
}

export async function atender(pedido, leer, buscar = fetch, opciones = {}) {
  const origen = pedido.headers.get('Origin');
  const cabeceras = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(ORIGENES.includes(origen) && {
      'Access-Control-Allow-Origin': origen,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST',
    }),
  };
  const contestar = (estado, datos) => new Response(datos && JSON.stringify(datos), { status: estado, headers: cabeceras });
  if (pedido.method === 'OPTIONS') return contestar(204);
  if (pedido.method !== 'POST') return contestar(405, { mensaje: 'Pedido no válido.' });
  const sesion = /^Bearer (\S+)$/i.exec(pedido.headers.get('Authorization') ?? '')?.[1];
  // Una clave de Supabase no es una persona: hace falta la sesión de alguien.
  if (!sesion || sesion.startsWith('sb_')) return contestar(401, { mensaje: 'Iniciá sesión para facturar.' });
  let datos;
  try { datos = await pedido.json(); } catch { datos = null; }
  const { empresa_id: empresa, comprobante_id: comprobante } = datos ?? {};
  if (!UUID.test(empresa) || !UUID.test(comprobante)) return contestar(400, { mensaje: 'Elegí qué comprobante se envía.' });

  try {
    const direccion = leer('SUPABASE_URL');
    const persona = crearBase(direccion, claveDe(leer, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), sesion, buscar);
    try {
      await persona('facturacion_puede_enviar', { p_empresa: empresa, p_comprobante: comprobante });
    } catch (error) {
      if (error.codigo === 'conexion') throw error;
      if (error.codigo === '42501') return contestar(403, { mensaje: 'No tenés permiso para enviar este comprobante.' });
      if (error.codigo === 'P0001') return contestar(404, { mensaje: error.message });
      return contestar(401, { mensaje: 'Tu sesión venció. Volvé a entrar.' });
    }
    const base = crearBase(direccion, claveDe(leer, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), null, buscar);
    const limite = Date.now() + SEGUNDOS * 1000;
    const crearConexion = (entorno) => {
      const clave = leer('ARCA_PRUEBA_CLAVE');
      const certificado = leer('ARCA_PRUEBA_CERTIFICADO');
      if (entorno === 'prueba' && (!clave || !certificado)) throw new ErrorArca('Falta cargar el certificado de ARCA en el servidor.', { codigo: 'certificado' });
      return crearArca({ entorno, clave, certificado, base, limite, buscar, ...opciones });
    };
    return contestar(200, await enviarComprobante({ base, crearConexion, empresa, comprobante }));
  } catch (error) {
    // Lo de ARCA y las reglas de la base se explican. Lo inesperado no se muestra: puede traer datos internos.
    if (error instanceof ErrorArca) return contestar(503, { mensaje: error.message, detalles: error.detalles });
    if (error instanceof ErrorBase && error.codigo === 'P0001') return contestar(409, { mensaje: error.message });
    console.error('facturar-arca', error.codigo ?? error.name);
    return contestar(500, { mensaje: 'No se pudo completar. Volvé a probar: el sistema consulta a ARCA antes de emitir otro.' });
  }
}
