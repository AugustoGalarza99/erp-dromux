/* node src/modulos/produccion/ordenes-fabricacion/situacionOrden.prueba.mjs */
import assert from 'node:assert/strict';
import { atrasada, compararOrdenes, cumpleFiltro, loQueSigue, situacionOrden } from './situacionOrden.js';

const orden = (extra = {}) => ({
  id: 'o', number: 1, status: 'pendiente', formula_snapshot: [], production_job_events: [], ...extra,
});
const linea = (id, cantidad) => ({ component_id: id, quantity: cantidad });
const entrega = (id, cantidad) => ({ kind: 'entrega', component_id: id, quantity: cantidad });
const devolucion = (id, cantidad) => ({ kind: 'devolucion', component_id: id, quantity: cantidad });
const todo = { editar: true, entregar: true, entregarRemito: true, entregarSuelto: true, envasar: true, verFaltantes: true };
const operario = { ...todo, entregarRemito: false, envasar: false, verFaltantes: false };
const nada = {};
const sigue = (o, extra = {}) => loQueSigue({ orden: o, situacion: situacionOrden(o), puede: todo, ...extra });

const dos = [linea('a', '5'), linea('b', '2.5')];
let casos = 0;
const caso = (nombre, funcion) => { funcion(); casos += 1; console.log('ok', nombre); };

caso('pasos según lo entregado', () => {
  assert.equal(situacionOrden(orden({ formula_snapshot: dos })).paso, 0);
  const parcial = orden({ status: 'en_proceso', formula_snapshot: dos, production_job_events: [entrega('a', 5)] });
  assert.equal(situacionOrden(parcial).paso, 1);
  const completa = orden({ status: 'en_proceso', formula_snapshot: dos, production_job_events: [entrega('a', 5), entrega('b', 2.5)] });
  assert.equal(situacionOrden(completa).paso, 2);
  const devuelta = { ...completa, production_job_events: [...completa.production_job_events, devolucion('b', 1)] };
  assert.equal(situacionOrden(devuelta).paso, 1, 'una devolución vuelve a Materiales');
  assert.equal(situacionOrden(orden({ status: 'terminada' })).paso, 3);
  assert.equal(situacionOrden(orden({ status: 'cancelada' })).cortado, 0);
});

caso('las etapas sin terminar van primero', () => {
  const r = sigue(orden({ formula_snapshot: dos }), { etapas: [{ id: 'e', product_id: 'a' }], sinStock: ['a', 'b'] });
  assert.equal(r.accion.id, 'ver-etapa');
});

caso('sin stock de todo lo pendiente', () => {
  const o = orden({ formula_snapshot: dos });
  assert.equal(sigue(o, { sinStock: ['a', 'b'] }).accion.id, 'ver-faltantes');
  assert.equal(sigue(o, { sinStock: ['a', 'b'], puede: operario }).accion, null);
});

caso('con stock de algo se entrega; según el permiso', () => {
  const o = orden({ formula_snapshot: dos });
  assert.equal(sigue(o, { sinStock: ['a'] }).accion.id, 'entregar');
  assert.equal(sigue(o, { puede: operario }).accion.id, 'entregar-uno');
  assert.equal(sigue(o, { puede: nada }).accion, null);
});

caso('materiales completos', () => {
  const o = orden({ status: 'en_proceso', formula_snapshot: [linea('a', 1)], production_job_events: [entrega('a', 1)] });
  assert.equal(sigue(o).accion.id, 'terminar');
  assert.equal(sigue(o, { puede: nada }).accion, null);
});

caso('terminada: envasar solo si queda', () => {
  const o = orden({ status: 'terminada' });
  assert.equal(sigue(o, { envasado: { queda: 3 } }).accion.id, 'envasar');
  assert.equal(sigue(o, { envasado: { queda: 3 }, puede: operario }).accion, null);
  assert.equal(sigue(o, { envasado: { queda: 0 } }).accion, null);
  assert.equal(sigue(o).titulo, 'Lista');
});

caso('atrasadas, filtros y orden de la lista', () => {
  const hoy = '2026-12-22';
  const vieja = orden({ number: 1, due_on: '2026-12-01' });
  const marcha = orden({ number: 2, status: 'en_proceso', due_on: '2027-01-10' });
  const cola = orden({ number: 3 });
  const hecha = orden({ number: 4, status: 'terminada', due_on: '2026-01-01' });
  assert.equal(atrasada(vieja, hoy), true);
  assert.equal(atrasada(hecha, hoy), false);
  assert.equal(atrasada(orden({ due_on: hoy }), hoy), false, 'hoy todavía no está atrasada');
  assert.deepEqual([cola, marcha, vieja].sort((a, b) => compararOrdenes(a, b, hoy)).map((o) => o.number), [1, 2, 3]);
  assert.equal(cumpleFiltro(hecha, 'activas', false, hoy), false);
  assert.equal(cumpleFiltro(vieja, 'terminada', true, hoy), true);
});

caso('fórmula de 200 materiales', () => {
  const formula = Array.from({ length: 200 }, (_, i) => linea(`m${i}`, 1));
  const eventos = formula.slice(0, 60).map((l) => entrega(l.component_id, 1));
  const o = orden({ status: 'en_proceso', formula_snapshot: formula, production_job_events: eventos });
  const situacion = situacionOrden(o);
  assert.equal(situacion.pendientes.length, 140);
  assert.equal(situacion.cubiertos, 60);
  assert.match(sigue(o).titulo, /140 de 200/);
});

console.log(`${casos} casos correctos`);
