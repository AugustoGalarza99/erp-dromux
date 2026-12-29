import { normalizeImportNumber } from '../../../compartido/utilidades/numeroImportado.js';
import { CONDICIONES_IVA, TIPOS_DOCUMENTO, claveDocumento, comparable, errorDocumento } from './datosCliente.js';

/* Lectura de la plantilla de clientes: valida fila por fila y separa los que ya existen. */

export const MAXIMO_FILAS = 1000;

export const COLUMNAS = [
  'nombre', 'tipo_documento', 'documento', 'condicion_iva', 'telefono', 'correo', 'direccion', 'notas',
  'contacto', 'contacto_telefono', 'contacto_correo',
  'tipo_cliente', 'listas_precios', 'vendedor', 'plazo_dias', 'anticipo_porcentaje', 'limite_credito',
];

const COMERCIALES = ['tipo_cliente', 'listas_precios', 'vendedor', 'plazo_dias', 'anticipo_porcentaje', 'limite_credito'];

const clave = (texto) => comparable(texto).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/* hoja: lo que devuelve leerHojaExcel. Devuelve [{ number, data, numericas }] sin filas vacías. */
export function leerFilas(hoja) {
  const [titulos, ...resto] = hoja;
  const columnas = Object.entries(titulos?.values ?? {})
    .map(([columna, texto]) => [columna, clave(texto)])
    .filter(([, nombre]) => COLUMNAS.includes(nombre));
  if (!columnas.some(([, nombre]) => nombre === 'nombre')) {
    throw new Error('La primera fila tiene que tener los títulos de la plantilla. Falta la columna «nombre».');
  }
  return resto
    .map((fila) => {
      const data = {};
      const numericas = new Set();
      for (const [columna, nombre] of columnas) {
        const crudo = String(fila.values[columna] ?? '').trim();
        const numerica = fila.numericColumns.includes(columna) && crudo !== '';
        if (numerica) numericas.add(nombre);
        data[nombre] = numerica ? String(Number(crudo)) : crudo;
      }
      return { number: fila.number, data, numericas };
    })
    .filter((fila) => Object.values(fila.data).some(Boolean));
}

function buscar(lista, nombre, texto, que) {
  const encontrados = lista.filter((entrada) => comparable(entrada[nombre]) === comparable(texto));
  if (encontrados.length === 1) return encontrados[0];
  throw new Error(encontrados.length ? `hay más de un ${que} llamado «${texto}»` : `no existe el ${que} «${texto}»`);
}

function elegir(opciones, texto, etiqueta) {
  if (!texto) return '';
  const hallada = Object.entries(opciones).find(
    ([valor, nombre]) => clave(valor) === clave(texto) || clave(nombre) === clave(texto),
  );
  if (!hallada) throw new Error(`${etiqueta}: usá ${Object.values(opciones).join(', ')}`);
  return hallada[0];
}

function numero(fila, columna, etiqueta, { maximo, entero = false }) {
  if (!fila.data[columna]) return null;
  let valor;
  try {
    valor = Number(normalizeImportNumber(fila.data[columna], fila.numericas.has(columna)));
  } catch {
    throw new Error(`${etiqueta}: no es un número`);
  }
  if (!(valor >= 0 && valor <= maximo) || (entero && !Number.isInteger(valor))) {
    throw new Error(`${etiqueta}: va de 0 a ${maximo}${entero ? ', sin decimales' : ''}`);
  }
  return valor;
}

function largo(texto, maximo, etiqueta) {
  if (texto && texto.length > maximo) throw new Error(`${etiqueta}: es demasiado largo (hasta ${maximo})`);
  return texto ?? '';
}

/* Convierte una fila en los datos que se mandan al servidor. Lanza el primer problema que encuentra. */
function convertir(fila, { autoriza, tipos, listas, personas }) {
  const d = fila.data;
  const nombre = d.nombre ?? '';
  if (nombre.length < 2 || nombre.length > 160) throw new Error('nombre: escribí entre 2 y 160 letras');
  const documento = d.documento ?? '';
  let documentoTipo = elegir(TIPOS_DOCUMENTO, d.tipo_documento, 'tipo_documento');
  const digitos = documento.replace(/\D/g, '').length;
  if (!documentoTipo && documento) documentoTipo = digitos === 11 ? 'cuit' : digitos === 7 || digitos === 8 ? 'dni' : 'otro';
  const problema = documento ? errorDocumento(documentoTipo, documento) : '';
  if (problema) throw new Error(problema);
  if (d.correo && !/^[^\s@]+@[^\s@]+$/.test(d.correo)) throw new Error('correo: revisá la dirección');

  const datos = {
    nombre,
    documento_tipo: documento ? documentoTipo : '',
    identificacion_fiscal: documento,
    condicion_iva: elegir(CONDICIONES_IVA, d.condicion_iva, 'condicion_iva'),
    telefono: largo(d.telefono, 40, 'telefono'),
    email: largo(d.correo, 160, 'correo'),
    direccion: largo(d.direccion, 240, 'direccion'),
    nota: largo(d.notas, 500, 'notas'),
  };
  if (d.contacto) {
    datos.contactos = [{
      nombre: largo(d.contacto, 240, 'contacto'), cargo: '',
      telefono: largo(d.contacto_telefono, 240, 'contacto_telefono'), email: largo(d.contacto_correo, 240, 'contacto_correo'),
    }];
  } else if (d.contacto_telefono || d.contacto_correo) {
    throw new Error('contacto: falta el nombre de la persona de contacto');
  }

  const comerciales = COMERCIALES.filter((columna) => d[columna]);
  if (comerciales.length && !autoriza) {
    throw new Error(`${comerciales.join(', ')}: dejalo vacío, lo define quien autoriza condiciones especiales`);
  }
  if (d.tipo_cliente) datos.tipo_cliente_id = buscar(tipos.filter((t) => t.activo), 'nombre', d.tipo_cliente, 'tipo de cliente').id;
  if (d.vendedor) datos.vendedor_id = buscar(personas, 'nombre', d.vendedor, 'vendedor').usuario_id;
  if (d.listas_precios) {
    const elegidas = d.listas_precios.split(';').map((texto) => texto.trim()).filter(Boolean)
      .map((texto) => buscar(listas.filter((l) => !l.archived), 'name', texto, 'lista de precios').id);
    datos.listas = [...new Set(elegidas)];
  }
  const plazo = numero(fila, 'plazo_dias', 'plazo_dias', { maximo: 730, entero: true });
  const anticipo = numero(fila, 'anticipo_porcentaje', 'anticipo_porcentaje', { maximo: 100 });
  const limite = numero(fila, 'limite_credito', 'limite_credito', { maximo: 1e15 });
  if (plazo !== null) datos.plazo_dias = plazo;
  if (anticipo !== null) datos.anticipo_porcentaje = anticipo;
  if (limite !== null) datos.limite_credito = limite;
  return datos;
}

/*
 * Devuelve cada fila con estado 'nuevo', 'repetido' o 'error'. Repetido es el mismo documento, o el
 * mismo nombre cuando a alguno de los dos le falta el documento: no se carga ni se modifica.
 */
export function revisarFilas(filas, { existentes, ...contexto }) {
  const documentos = new Map();
  const nombres = new Map();
  const anotar = (nombre, documento, donde) => {
    if (documento) documentos.set(documento, donde);
    const previo = nombres.get(comparable(nombre));
    nombres.set(comparable(nombre), { donde, sinDocumento: !documento || previo?.sinDocumento });
  };
  existentes.forEach((c) => anotar(c.name, claveDocumento(c.tax_id), 'ya está cargado'));

  return filas.map((fila) => {
    let datos;
    try {
      datos = convertir(fila, contexto);
    } catch (error) {
      return { ...fila, estado: 'error', mensaje: error.message };
    }
    const documento = claveDocumento(datos.identificacion_fiscal);
    const porNombre = nombres.get(comparable(datos.nombre));
    const donde = documentos.get(documento)
      ?? (porNombre && (!documento || porNombre.sinDocumento) ? porNombre.donde : null);
    if (donde) return { ...fila, datos, estado: 'repetido', mensaje: `Ese documento o nombre ${donde}` };
    anotar(datos.nombre, documento, `figura en la fila ${fila.number}`);
    return { ...fila, datos, estado: 'nuevo', mensaje: '' };
  });
}

/*
 * Guarda los nuevos de a uno. Si el servidor rechaza una fila, sigue con las demás; si se corta la
 * conexión, para. Volver a elegir el mismo archivo no duplica: lo ya creado figura como repetido.
 */
export async function importarClientes(filas, guardar, avisar = () => {}) {
  const nuevas = filas.filter((fila) => fila.estado === 'nuevo');
  const resultado = { creados: 0, repetidos: 0, fallas: [], cortado: false };
  for (const [indice, fila] of nuevas.entries()) {
    try {
      await guardar(fila.datos);
      resultado.creados += 1;
    } catch (error) {
      if (/fetch failed|Failed to fetch|NetworkError|Load failed/i.test(error.message)) {
        resultado.cortado = true;
        break;
      }
      if (/Ya hay un cliente con ese documento/.test(error.message)) resultado.repetidos += 1;
      else resultado.fallas.push({ number: fila.number, message: error.message });
    }
    avisar(indice + 1, nuevas.length);
  }
  return resultado;
}
