/*
 * Reglas de la importación de fórmulas, sin nada del navegador ni de la base: se prueban solas
 * (supabase/base_nueva/pruebas/importar.mjs).
 */
import { normalizeImportNumber } from '../../../../compartido/utilidades/numeroImportado.js';

export const COLUMNAS = [
  'producto',
  'base',
  'unidad_carga',
  'factor',
  'proceso',
  'instrucciones',
  'material',
  'cantidad',
];

export const MAX_FILAS = 10000;
const MAX_PROCESOS = 20;
const MAX_COMPONENTES = 500;
const PROCESO_UNICO = 'Preparación';

export const clave = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const redondear = (numero) => Math.round(numero * 1e6) / 1e6;

/* Cantidades: coma o punto marcan decimales. «1.500» escrito como texto es ambiguo y se rechaza. */
export function leerNumero(valor, celdaNumerica) {
  const texto = String(valor ?? '').trim();
  if (!texto) return null;
  if (!celdaNumerica && /^[1-9]\d{0,2}\.\d{3}$/.test(texto)) {
    throw new Error(`«${texto}» se puede leer de dos formas: escribí ${texto.replace('.', '')} o usá coma decimal`);
  }
  let numero = Number(normalizeImportNumber(texto, celdaNumerica));
  // Las celdas calculadas de Excel traen restos como 12,400000000000002.
  if (celdaNumerica) numero = redondear(numero);
  if (!Number.isFinite(numero) || numero <= 0 || numero >= 1e12) {
    throw new Error('tiene que ser un número mayor que cero');
  }
  if (Math.abs(numero - redondear(numero)) > 1e-9) throw new Error('admite hasta seis decimales');
  return numero;
}

/* Pasa la hoja leída a filas con los nombres de la plantilla. */
export function filasDeHoja(matriz) {
  const columnas = {};
  for (const [columna, valor] of Object.entries(matriz[0]?.values ?? {})) {
    const nombre = clave(valor);
    if (!COLUMNAS.includes(nombre)) continue;
    if (columnas[nombre]) throw new Error(`La columna ${nombre} está repetida.`);
    columnas[nombre] = columna;
  }
  if (COLUMNAS.some((nombre) => !columnas[nombre])) {
    throw new Error('Faltan columnas de la plantilla. Descargá una copia nueva.');
  }
  return matriz
    .slice(1)
    .map(({ number, values, numericColumns = [] }) => ({
      number,
      data: Object.fromEntries(COLUMNAS.map((nombre) => [
        nombre, String(values[columnas[nombre]] ?? '').replace(/\r\n?/g, '\n').trim(),
      ])),
      numericas: new Set(COLUMNAS.filter((nombre) => numericColumns.includes(columnas[nombre]))),
    }))
    .filter(({ data }) => Object.values(data).some(Boolean));
}

/* Busca por código y, si no, por nombre. */
function buscador(lista, codigo, nombre) {
  const porCodigo = new Map();
  const porNombre = new Map();
  for (const entrada of lista) {
    porCodigo.set(clave(codigo(entrada)), entrada);
    const texto = clave(nombre(entrada));
    porNombre.set(texto, [...(porNombre.get(texto) ?? []), entrada]);
  }
  return (texto) => {
    const exacto = porCodigo.get(clave(texto));
    if (exacto) return { entrada: exacto };
    const iguales = porNombre.get(clave(texto)) ?? [];
    if (iguales.length === 1) return { entrada: iguales[0] };
    return { error: iguales.length ? 'hay más de uno con ese nombre: usá el código' : 'no existe en el sistema' };
  };
}

/* Lo que distingue una fórmula de otra. Igual firma = no hace falta volver a guardarla. */
export function firma({ base, unidadCargaId, rendimiento, factor, procesos, lineas }) {
  return JSON.stringify([
    Number(base),
    unidadCargaId || null,
    rendimiento ? Number(factor) : 1,
    procesos.length
      ? procesos.map((proceso) => [
          proceso.nombre.trim(),
          String(proceso.instrucciones ?? '').replace(/\r\n?/g, '\n').trim(),
          proceso.lineas.map((linea) => [linea.componentId, Number(linea.cantidad)]),
        ])
      : lineas
          .map((linea) => [linea.componentId, Number(linea.cantidad)])
          .sort((a, b) => a[0].localeCompare(b[0])),
  ]);
}

function firmaGuardada(formula, producto) {
  const procesos = formula.uses_processes
    ? [...(formula.processes ?? [])]
        .sort((a, b) => a.position - b.position)
        .map((proceso) => ({
          nombre: proceso.name,
          instrucciones: proceso.instructions,
          lineas: [...proceso.lines]
            .sort((a, b) => a.position - b.position)
            .map((linea) => ({ componentId: linea.component_id, cantidad: linea.quantity })),
        }))
    : [];
  return firma({
    base: formula.batch_quantity,
    unidadCargaId: formula.load_unit_id,
    rendimiento: producto.usa_rendimiento,
    factor: producto.factor_rendimiento,
    procesos,
    lineas: procesos.length
      ? []
      : formula.production_formula_lines.map((linea) => ({
          componentId: linea.component_id, cantidad: linea.quantity,
        })),
  });
}

/* Un valor que se repite en varios renglones de la fórmula: alcanza con uno y no pueden diferir. */
function valorUnico(filas, columna, leer, agregarError) {
  let valor = null;
  for (const fila of filas) {
    if (!fila.data[columna]) continue;
    let leido;
    try {
      leido = leer(fila);
    } catch (error) {
      agregarError(fila.number, `${columna}: ${error.message}`);
      continue;
    }
    if (valor === null) valor = leido;
    else if (valor !== leido) agregarError(fila.number, `${columna}: no coincide con otro renglón de la misma fórmula`);
  }
  return valor;
}

/* Junta los renglones de un producto en una fórmula y anota sus errores. */
function armarFormula(producto, filas, guardada, { material, unidad, unidades }) {
  const errores = [];
  const error = (fila, mensaje) => errores.push({ fila, mensaje });
  const primera = filas[0].number;
  const numero = (columna) => (fila) => leerNumero(fila.data[columna], fila.numericas.has(columna));

  const base = valorUnico(filas, 'base', numero('base'), error);
  if (base === null && !filas.some((fila) => fila.data.base)) error(primera, 'base: falta la cantidad base');

  const unidadCarga = valorUnico(filas, 'unidad_carga', (fila) => {
    const { entrada, error: motivo } = unidad(fila.data.unidad_carga);
    if (!entrada) throw new Error(`«${fila.data.unidad_carga}» ${motivo}`);
    return entrada.id;
  }, error);
  // Sin unidad escrita se respeta la que la fórmula ya tiene. Para quitarla, se escribe la del producto.
  const elegida = unidadCarga ?? guardada?.load_unit_id ?? null;
  const unidadCargaId = elegida && elegida !== producto.unidad_id ? elegida : null;
  const simbolo = (id) => unidades.find((entrada) => entrada.id === id)?.simbolo ?? '';

  const factorEscrito = valorUnico(filas, 'factor', numero('factor'), error);
  if (factorEscrito > 1000) error(primera, 'factor: no puede superar 1000');
  if (unidadCargaId && factorEscrito === null && !(guardada?.load_unit_id === unidadCargaId && producto.usa_rendimiento)) {
    error(primera, `factor: falta. El producto sale en ${simbolo(producto.unidad_id)} y se carga en otra unidad`);
  }
  // Sin factor escrito se respeta el que el producto ya tiene.
  const rendimiento = factorEscrito === null
    ? Boolean(producto.usa_rendimiento)
    : Boolean(unidadCargaId) || factorEscrito !== 1;
  const factor = factorEscrito ?? (rendimiento ? Number(producto.factor_rendimiento) : 1);

  const conProceso = filas.some((fila) => fila.data.proceso);
  const conInstrucciones = filas.some((fila) => fila.data.instrucciones);
  const procesos = new Map();
  for (const fila of filas) {
    const { number, data } = fila;
    if (conProceso && !data.proceso) error(number, 'proceso: falta (otros renglones de la fórmula lo tienen)');
    const nombre = conProceso ? data.proceso : PROCESO_UNICO;
    const llave = clave(nombre);
    if (!procesos.has(llave)) procesos.set(llave, { nombre, instrucciones: '', lineas: [], usados: new Set() });
    const proceso = procesos.get(llave);
    if (nombre.length > 80) error(number, 'proceso: hasta 80 caracteres');
    if (data.instrucciones) {
      if (data.instrucciones.length > 2000) error(number, 'instrucciones: hasta 2000 caracteres');
      if (proceso.instrucciones && proceso.instrucciones !== data.instrucciones) {
        error(number, 'instrucciones: el proceso tiene dos textos distintos');
      }
      proceso.instrucciones = data.instrucciones;
    }

    let cantidad = null;
    try {
      cantidad = leerNumero(data.cantidad, fila.numericas.has('cantidad'));
      if (cantidad === null) error(number, 'cantidad: falta');
    } catch (motivo) {
      error(number, `cantidad: ${motivo.message}`);
    }

    if (!data.material) {
      error(number, 'material: falta');
      continue;
    }
    const { entrada, error: motivo } = material(data.material);
    if (!entrada) {
      error(number, `material «${data.material}»: ${motivo}`);
      continue;
    }
    if (entrada.id === producto.id) error(number, 'material: un producto no puede llevarse a sí mismo');
    else if (!entrada.activo || !['materia_prima', 'semielaborado', 'insumo'].includes(entrada.tipo_item)) {
      error(number, `material «${data.material}»: está inactivo o no es material, insumo ni semielaborado`);
    }
    if (proceso.usados.has(entrada.id)) {
      error(number, `material «${data.material}»: repetido ${conProceso ? 'en el mismo proceso' : 'en la fórmula'}`);
    }
    proceso.usados.add(entrada.id);
    proceso.lineas.push({ componentId: entrada.id, cantidad, nombre: entrada.nombre, fila: number });
  }

  const listaProcesos = [...procesos.values()].map(({ usados, ...proceso }) => proceso);
  const usaProcesos = conProceso || conInstrucciones;
  if (listaProcesos.length > MAX_PROCESOS) error(primera, `Admite hasta ${MAX_PROCESOS} procesos`);
  const componentes = new Set(listaProcesos.flatMap((proceso) => proceso.lineas.map((linea) => linea.componentId)));
  if (componentes.size > MAX_COMPONENTES) error(primera, `Admite hasta ${MAX_COMPONENTES} componentes`);

  return {
    productId: producto.id,
    codigo: producto.codigo,
    nombre: producto.nombre,
    fila: primera,
    base,
    unidadCargaId,
    unidadCarga: simbolo(unidadCargaId ?? producto.unidad_id),
    unidadSalida: simbolo(producto.unidad_id),
    versionEsperada: guardada?.version ?? 0,
    rendimiento,
    factor,
    procesos: usaProcesos ? listaProcesos : [],
    lineas: usaProcesos ? [] : (listaProcesos[0]?.lineas ?? []),
    componentes,
    errores,
  };
}

/* Materiales que además son semielaborados se guardan antes que las fórmulas que los usan. */
function ordenarPorDependencia(formulas) {
  const porProducto = new Map(formulas.map((formula) => [formula.productId, formula]));
  const ordenadas = [];
  const vistas = new Map();
  const visitar = (formula) => {
    const estado = vistas.get(formula.productId);
    if (estado === 'lista') return false;
    if (estado === 'abierta') return true;
    vistas.set(formula.productId, 'abierta');
    let circulo = false;
    for (const id of formula.componentes) {
      const otra = porProducto.get(id);
      if (otra && visitar(otra)) circulo = true;
    }
    if (circulo && !formula.errores.some((entrada) => entrada.circulo)) {
      formula.errores.push({ fila: formula.fila, mensaje: 'Las fórmulas se usan entre sí en círculo', circulo: true });
    }
    vistas.set(formula.productId, 'lista');
    ordenadas.push(formula);
    return circulo;
  };
  formulas.forEach(visitar);
  return ordenadas;
}

/*
 * catalogo: { items, unidades, formulas, archivadas, sinCosto }.
 * Devuelve las fórmulas en el orden en que hay que guardarlas y los renglones sin producto válido.
 */
export function revisarImportacion(filas, catalogo) {
  const { items, unidades, formulas: guardadas, archivadas = new Set(), sinCosto = new Set() } = catalogo;
  const item = buscador(items, (entrada) => entrada.codigo, (entrada) => entrada.nombre);
  const unidad = buscador(unidades, (entrada) => entrada.simbolo, (entrada) => entrada.nombre);
  const sueltos = [];
  const grupos = new Map();
  for (const fila of filas) {
    const texto = fila.data.producto;
    if (!texto) {
      sueltos.push({ fila: fila.number, mensaje: 'producto: falta (va en todos los renglones)' });
      continue;
    }
    const { entrada, error } = item(texto);
    if (!entrada) sueltos.push({ fila: fila.number, mensaje: `producto «${texto}»: ${error}` });
    else if (!entrada.activo || !['semielaborado', 'producto_terminado'].includes(entrada.tipo_item)) {
      sueltos.push({ fila: fila.number, mensaje: `producto «${texto}»: tiene que ser un producto o semielaborado activo` });
    } else {
      if (!grupos.has(entrada.id)) grupos.set(entrada.id, { producto: entrada, filas: [] });
      grupos.get(entrada.id).filas.push(fila);
    }
  }

  const conGuardada = new Map(guardadas.map((formula) => [formula.product_id, formula]));
  const porId = new Map(items.map((entrada) => [entrada.id, entrada]));
  const armadas = [...grupos.values()].map(({ producto, filas: propias }) =>
    armarFormula(producto, propias, conGuardada.get(producto.id), { material: item, unidad, unidades }));
  const ordenadas = ordenarPorDependencia(armadas);
  const conError = new Set();

  for (const formula of ordenadas) {
    if (archivadas.has(formula.productId)) {
      formula.errores.push({ fila: formula.fila, mensaje: 'La fórmula está archivada: recuperala antes de importar' });
    }
    for (const id of formula.componentes) {
      const componente = porId.get(id);
      if (conGuardada.has(id)) continue;
      const enArchivo = grupos.has(id);
      let mensaje = '';
      if (componente.tipo_item === 'semielaborado') {
        if (enArchivo && conError.has(id)) mensaje = `depende de «${componente.nombre}», que tiene errores`;
        else if (!enArchivo && sinCosto.has(id)) mensaje = `«${componente.nombre}» es un semielaborado sin fórmula: sumala al archivo`;
      } else if (sinCosto.has(id)) {
        mensaje = `«${componente.nombre}» no tiene costo de referencia: cargalo en su ficha de Stock`;
      }
      if (mensaje) formula.errores.push({ fila: formula.fila, mensaje });
    }

    const guardada = conGuardada.get(formula.productId);
    if (formula.errores.length) {
      conError.add(formula.productId);
      formula.estado = 'error';
    } else if (!guardada) {
      formula.estado = 'nueva';
    } else {
      formula.estado = firmaGuardada(guardada, porId.get(formula.productId)) === firma(formula)
        ? 'igual'
        : 'cambia';
    }
  }
  return { formulas: ordenadas, sueltos };
}
