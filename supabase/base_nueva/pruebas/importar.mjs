/* Reglas de la importación de fórmulas desde Excel (sin base ni navegador). Datos inventados. */
import assert from 'node:assert/strict';
import {
  filasDeHoja, leerNumero, revisarImportacion,
} from '../../../src/modulos/produccion/formulas/importacion/formulaImportSchema.js';

let casos = 0;
const caso = (nombre, prueba) => {
  try {
    prueba();
    casos += 1;
  } catch (error) {
    console.error(`FALLA: ${nombre}\n${error.message}`);
    process.exit(1);
  }
};

const ENCABEZADOS = ['producto', 'base', 'unidad_carga', 'factor', 'proceso', 'instrucciones', 'material', 'cantidad'];
const LETRAS = 'ABCDEFGH';
/* Arma la hoja como la entrega el lector de Excel; los números van como celdas numéricas. */
const hoja = (...renglones) => filasDeHoja([ENCABEZADOS, ...renglones].map((renglon, indice) => ({
  number: indice + 1,
  values: Object.fromEntries(renglon.map((valor, i) => [LETRAS[i], String(valor)])),
  numericColumns: renglon.map((valor, i) => (typeof valor === 'number' ? LETRAS[i] : null)).filter(Boolean),
})));

const item = (id, nombre, tipo, extra = {}) => ({
  id, codigo: id.toUpperCase(), nombre, tipo_item: tipo, activo: true, unidad_id: 'kg',
  usa_rendimiento: false, factor_rendimiento: 1, ...extra,
});
const ITEMS = [
  item('jab', 'Jabón líquido', 'producto_terminado'),
  item('masa', 'Masa base', 'semielaborado'),
  item('pan', 'Pan lactal', 'producto_terminado', { unidad_id: 'u' }),
  item('agua', 'Agua', 'materia_prima', { unidad_id: 'l' }),
  item('harina', 'Harina', 'materia_prima'),
  item('sal', 'Sal', 'insumo'),
  item('caro', 'Sin precio', 'materia_prima'),
  item('rep1', 'Repetido', 'materia_prima'),
  item('rep2', 'Repetido', 'materia_prima'),
  ...Array.from({ length: 200 }, (_, i) => item(`m${i}`, `Material ${i}`, 'materia_prima')),
];
const UNIDADES = [
  { id: 'kg', simbolo: 'kg', nombre: 'Kilogramo' },
  { id: 'l', simbolo: 'L', nombre: 'Litro' },
  { id: 'u', simbolo: 'u', nombre: 'Unidad' },
];
const catalogo = (extra = {}) => ({
  items: ITEMS, unidades: UNIDADES, formulas: [], sinCosto: new Set(['caro', 'masa']), ...extra,
});
const revisar = (filas, extra) => revisarImportacion(filas, catalogo(extra));
const mensajes = (formula) => formula.errores.map((error) => error.mensaje).join(' | ');

caso('coma y punto decimal', () => {
  assert.equal(leerNumero('1,5'), 1.5);
  assert.equal(leerNumero('1.5'), 1.5);
  assert.equal(leerNumero('0,125'), 0.125);
  assert.equal(leerNumero('1.234,5'), 1234.5);
  assert.equal(leerNumero('12.400000000000002', true), 12.4);
  assert.equal(leerNumero('1.125', true), 1.125);
  assert.throws(() => leerNumero('1.500'), /dos formas/);
  assert.throws(() => leerNumero('0'), /mayor que cero/);
  assert.throws(() => leerNumero('abc'));
});

caso('fórmula simple, por código o por nombre sin tildes', () => {
  const [formula] = revisar(hoja(
    ['jabon liquido', 100, '', '', '', '', 'AGUA', 60],
    ['JAB', '', '', '', '', '', 'Sal', '2,5'],
  )).formulas;
  assert.equal(formula.estado, 'nueva');
  assert.equal(formula.procesos.length, 0);
  assert.deepEqual(formula.lineas.map((linea) => linea.cantidad), [60, 2.5]);
});

caso('unidad de carga: exige factor y lo activa', () => {
  const [sin] = revisar(hoja(['Jabón líquido', 100, 'L', '', '', '', 'Agua', 60])).formulas;
  assert.match(mensajes(sin), /factor: falta/);
  const [con] = revisar(hoja(['Jabón líquido', 100, 'litro', 1.2, '', '', 'Agua', 60])).formulas;
  assert.deepEqual([con.estado, con.unidadCargaId, con.rendimiento, con.factor], ['nueva', 'l', true, 1.2]);
  const [misma] = revisar(hoja(['Jabón líquido', 100, 'kg', '', '', '', 'Agua', 60])).formulas;
  assert.deepEqual([misma.unidadCargaId, misma.rendimiento], [null, false]);
});

caso('unidad y factor vacíos respetan los de la fórmula guardada', () => {
  const previa = { product_id: 'jab', batch_quantity: 100, load_unit_id: 'l', version: 4, uses_processes: false,
    production_formula_lines: [{ component_id: 'agua', quantity: 60 }] };
  const extra = {
    items: ITEMS.map((i) => (i.id === 'jab' ? { ...i, usa_rendimiento: true, factor_rendimiento: 1.2 } : i)),
    formulas: [previa],
  };
  const [igual] = revisar(hoja(['Jabón líquido', 100, '', '', '', '', 'Agua', 60]), extra).formulas;
  assert.deepEqual([igual.estado, igual.unidadCargaId, igual.factor], ['igual', 'l', 1.2]);
  assert.deepEqual([igual.versionEsperada, igual.unidadCarga, igual.unidadSalida], [4, 'L', 'kg']);
  const [quita] = revisar(hoja(['Jabón líquido', 100, 'kg', 1, '', '', 'Agua', 60]), extra).formulas;
  assert.deepEqual([quita.estado, quita.unidadCargaId, quita.rendimiento], ['cambia', null, false]);
  const [nueva] = revisar(hoja(['Jabón líquido', 100, '', '', '', '', 'Agua', 60])).formulas;
  assert.equal(nueva.versionEsperada, 0);
});

caso('instrucciones sin proceso = un proceso', () => {
  const [formula] = revisar(hoja(['Masa base', 10, '', '', '', 'Amasar', 'Harina', 6])).formulas;
  assert.equal(formula.procesos.length, 1);
  assert.equal(formula.procesos[0].nombre, 'Preparación');
});

caso('material inexistente, ambiguo, sin costo y producto equivocado', () => {
  const { formulas, sueltos } = revisar(hoja(
    ['Pan lactal', 10, '', '', '', '', 'No existe', 1],
    ['Pan lactal', '', '', '', '', '', 'Repetido', 1],
    ['Pan lactal', '', '', '', '', '', 'Sin precio', 1],
    ['Harina', 10, '', '', '', '', 'Sal', 1],
    ['', 10, '', '', '', '', 'Sal', 1],
  ));
  assert.match(mensajes(formulas[0]), /no existe.*más de uno.*no tiene costo/);
  assert.equal(formulas[0].errores[0].fila, 2);
  assert.equal(sueltos.length, 2);
});

caso('repetido en un proceso es error; en dos procesos no', () => {
  const [mal] = revisar(hoja(
    ['Pan lactal', 10, '', '', 'A', '', 'Sal', 1], ['Pan lactal', '', '', '', 'A', '', 'Sal', 2],
  )).formulas;
  assert.match(mensajes(mal), /repetido en el mismo proceso/);
  const [bien] = revisar(hoja(
    ['Pan lactal', 10, '', '', 'A', '', 'Sal', 1], ['Pan lactal', '', '', '', 'B', '', 'Sal', 2],
  )).formulas;
  assert.equal(bien.estado, 'nueva');
});

caso('datos que no coinciden entre renglones', () => {
  const [formula] = revisar(hoja(
    ['Pan lactal', 10, '', '', 'A', 'uno', 'Sal', 1],
    ['Pan lactal', 20, '', '', 'A', 'dos', 'Harina', 1],
    ['Pan lactal', '', '', '', '', '', 'Agua', 1],
  )).formulas;
  assert.match(mensajes(formula), /base: no coincide/);
  assert.match(mensajes(formula), /dos textos distintos/);
  assert.match(mensajes(formula), /proceso: falta/);
});

caso('el semielaborado del archivo se guarda antes; si falla, arrastra a quien lo usa', () => {
  const filas = hoja(['Pan lactal', 10, '', '', '', '', 'Masa base', 8], ['Masa base', 10, '', '', '', '', 'Harina', 6]);
  const bien = revisar(filas).formulas;
  assert.deepEqual(bien.map((f) => [f.productId, f.estado]), [['masa', 'nueva'], ['pan', 'nueva']]);
  const mal = revisar(hoja(['Pan lactal', 10, '', '', '', '', 'Masa base', 8], ['Masa base', 10, '', '', '', '', 'Nada', 6])).formulas;
  assert.match(mensajes(mal[1]), /depende de «Masa base»/);
  const solo = revisar(hoja(['Pan lactal', 10, '', '', '', '', 'Masa base', 8])).formulas;
  assert.match(mensajes(solo[0]), /sin fórmula/);
});

caso('fórmulas en círculo', () => {
  const circulo = revisar(hoja(
    ['Masa base', 10, '', '', '', '', 'Jabón líquido', 1], ['Jabón líquido', 10, '', '', '', '', 'Masa base', 1],
  ), { items: ITEMS.map((i) => (i.id === 'jab' ? { ...i, tipo_item: 'semielaborado' } : i)) }).formulas;
  assert.ok(circulo.every((f) => f.estado === 'error'));
});

/* La fórmula como la devuelve la base. */
const guardada = (formula) => ({
  product_id: formula.productId,
  batch_quantity: formula.base,
  load_unit_id: formula.unidadCargaId,
  uses_processes: formula.procesos.length > 0,
  production_formula_lines: formula.lineas.map((l) => ({ component_id: l.componentId, quantity: l.cantidad })),
  processes: formula.procesos.map((p, i) => ({
    position: i + 1, name: p.nombre, instructions: p.instrucciones,
    lines: p.lineas.map((l, j) => ({ component_id: l.componentId, position: j + 1, quantity: l.cantidad })),
  })),
});

caso('reintento: lo igual no se vuelve a guardar y lo distinto se avisa', () => {
  const filas = hoja(
    ['Pan lactal', 10, '', '', 'A', 'Mezclar\ny esperar', 'Sal', 1], ['Pan lactal', '', '', '', 'B', '', 'Harina', 2],
    ['Masa base', 10, '', '', '', '', 'Harina', 6], ['Masa base', '', '', '', '', '', 'Sal', '0,5'],
  );
  const primera = revisar(filas).formulas;
  const formulas = primera.map(guardada);
  // La base devuelve las líneas simples en cualquier orden.
  formulas.forEach((f) => f.production_formula_lines.reverse());
  assert.ok(revisar(filas, { formulas }).formulas.every((f) => f.estado === 'igual'));
  assert.deepEqual(revisar(filas, { formulas: [formulas[0]] }).formulas.map((f) => f.estado), ['igual', 'nueva']);
  formulas.find((f) => f.product_id === 'pan').processes[0].instructions = 'Otra cosa';
  assert.equal(revisar(filas, { formulas }).formulas.find((f) => f.productId === 'pan').estado, 'cambia');
});

caso('factor del producto: sin escribirlo se respeta; escrito distinto, cambia', () => {
  const items = ITEMS.map((i) => (i.id === 'pan' ? { ...i, usa_rendimiento: true, factor_rendimiento: 0.9 } : i));
  const filas = hoja(['Pan lactal', 10, '', '', '', '', 'Sal', 1]);
  const [formula] = revisar(filas, { items }).formulas;
  assert.deepEqual([formula.rendimiento, formula.factor], [true, 0.9]);
  const otro = hoja(['Pan lactal', 10, '', 0.95, '', '', 'Sal', 1]);
  assert.equal(revisar(otro, { items, formulas: [guardada(formula)] }).formulas[0].estado, 'cambia');
});

caso('archivada', () => {
  const [formula] = revisar(hoja(['Pan lactal', 10, '', '', '', '', 'Sal', 1]), { archivadas: new Set(['pan']) }).formulas;
  assert.match(mensajes(formula), /archivada/);
});

caso('200 componentes', () => {
  const [formula] = revisar(hoja(...Array.from({ length: 200 }, (_, i) => ['Pan lactal', 100, '', '', '', '', `Material ${i}`, 0.5]))).formulas;
  assert.equal(formula.estado, 'nueva');
  assert.equal(formula.lineas.length, 200);
});

caso('faltan columnas', () => {
  assert.throws(() => filasDeHoja([{ number: 1, values: { A: 'producto' } }]), /Faltan columnas/);
});

console.log(`Importar fórmulas: ${casos} casos correctos.`);
