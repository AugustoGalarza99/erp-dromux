// Disponibilidad por todos los niveles y reposición que separa comprar de fabricar (013).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const db = await crearBase({ mostrar: false });
const [jefa, operario, ajena] = [randomUUID(), randomUUID(), randomUUID()];
await db.query(`insert into auth.users(id,email) values ($1,'jefa@ejemplo.test'),($2,'operario@ejemplo.test'),
  ($3,'ajena@ejemplo.test')`, [jefa, operario, ajena]);

let ok = 0;
const fallas = [];
const J = JSON.stringify;
const como = (usuario) => db.exec(`reset role; set request.jwt.claim.sub = '${usuario}'; set role authenticated;`);
const dueno = () => db.exec('reset role');
const filas = async (sql, p = []) => (await db.query(sql, p)).rows;
const valor = async (sql, p = []) => Object.values((await filas(sql, p))[0] ?? {})[0];
const espera = (condicion, texto) => {
  if (condicion) ok += 1;
  else fallas.push(texto);
};
async function bien(sql, p, texto) {
  try {
    const resultado = await valor(sql, p);
    ok += 1;
    return resultado;
  } catch (error) {
    fallas.push(`${texto}: ${error.message}`);
    return null;
  }
}
async function falla(sql, p, texto, patron) {
  try {
    await valor(sql, p);
    fallas.push(`${texto}: se permitió`);
  } catch (error) {
    if (patron && !`${error.code} ${error.message}`.includes(patron)) fallas.push(`${texto}: ${error.code} ${error.message}`);
    else ok += 1;
  }
}
const leerCambio = (ruta) => readFileSync(fileURLToPath(new URL(`../cambios/${ruta}`, import.meta.url)), 'utf8');
const NOMBRE = '013_produccion_disponibilidad_y_reposicion.sql';

await como(jefa);
const empresa = await valor("select public.create_company('Empresa A')");
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,'u','Unidad','u','cantidad') returning id`, [empresa]);
const deposito = await valor(
  "insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id", [empresa]);
await como(ajena);
await valor("select public.create_company('Empresa B')");
await como(jefa);

const item = (codigo, tipo, extras = {}) => bien(
  'select public.save_item_with_cost($1,null,$2::jsonb,null,false)',
  [empresa, J({ codigo, nombre: `Ítem ${codigo}`, tipo, unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: tipo === 'materia_prima' || tipo === 'insumo' ? '10' : '', precio_venta_ars: '', activo: 'true', ...extras })],
  `ítem ${codigo}`);
const formula = (producto, componentes, rendimiento = null) => bien(
  'select public.save_production_formula_v2($1,$2,1,$3::jsonb,$4,$5)',
  [empresa, producto, J(componentes), rendimiento !== null, rendimiento ?? 1], 'fórmula');
const linea = (component_id, quantity) => ({ component_id, quantity });
const mover = (id, cantidad, lote = null, vence = null) => bien(
  "select public.post_stock_operation($1,$2,$3,null,'ingreso',$4,'carga de prueba',$5,$6,$7::date)",
  [empresa, id, deposito, cantidad, randomUUID(), lote, vence], 'ingreso');
const argumentos = (producto, cantidad) =>
  [empresa, producto, cantidad, deposito, null, 'orden de prueba', randomUUID(), null, '{}'];
const SIMPLE = 'select public.create_production_work_order($1,$2,$3,$4,$5::date,$6,$7,$8,$9::jsonb)';
const CON_ETAPAS = 'select public.produccion_crear_orden_con_etapas($1,$2,$3,$4,$5::date,$6,$7,$8,$9::jsonb)';
const CANCELAR = 'select public.produccion_cancelar_orden_con_etapas($1,$2,$3)';
const DISPONIBLE = 'select public.produccion_disponibilidad_por_etapas($1,$2,$3)';
const disponible = (producto, cantidad) => bien(DISPONIBLE, [empresa, producto, cantidad], 'disponibilidad');
const reposicion = async () => new Map(
  (await filas('select * from public.erp_replenishment_forecast($1)', [empresa])).map((r) => [r.item_code, r]));
const material = (resultado, id) => resultado?.materiales.find((m) => m.item_id === id);
const n = Number;

/* ---------- Tres niveles, material compartido y semielaborado repetido ---------- */
const mp1 = await item('MP1', 'materia_prima');
const mp2 = await item('MP2', 'materia_prima');
const lotes = await item('MPL', 'materia_prima', { seguir_lotes: 'true' });
const libre = await item('INF', 'insumo', { stock_infinito: 'true' });
const base = await item('SE-BASE', 'semielaborado');
await formula(base, [linea(mp1, 2), linea(lotes, 1)], 0.8);
const brazo = await item('SE-A', 'semielaborado');
await formula(brazo, [linea(base, 1), linea(mp2, 3)]);
const tapa = await item('SE-B', 'semielaborado');
await formula(tapa, [linea(base, 2), linea(mp1, 1), linea(libre, 1)]);
const comprado = await item('SE-C', 'semielaborado', { costo_referencia_ars: '5' });
const final = await item('PT', 'producto_terminado');
await formula(final, [linea(brazo, 2), linea(tapa, 1), linea(mp1, 5), linea(comprado, 4)]);
await mover(mp1, 100);
await mover(mp2, 10);
await mover(lotes, 6, 'L-1', '2099-01-01');
await mover(lotes, 50, 'L-VENCIDO', '2000-01-01');
await mover(brazo, 7);

const antesOrdenes = await valor('select count(*)::int from public.produccion_ordenes where empresa_id=$1', [empresa]);
const r = await disponible(final, 4);
espera(r?.etapas.length === 4, `4 etapas: SE-A, SE-B y la base dos veces (${r?.etapas.length})`);
espera(!material(r, brazo) && !material(r, tapa) && !material(r, base), 'lo que se fabrica no figura como material');
espera(material(r, comprado) && n(material(r, comprado).requerido) === 16, 'semielaborado sin fórmula es un material');
espera(material(r, libre)?.stock_infinito === true, 'insumo de stock infinito incluido');
// SE-A: 8 → base 8 → se fabrican 10 (rendimiento 0,8). SE-B: 4 → base 8 → 10.
espera(n(material(r, mp1)?.requerido) === 20 + 4 + 20 + 20, `material compartido suma todas las ramas (${material(r, mp1)?.requerido})`);
espera(n(material(r, mp2)?.requerido) === 24, `material del segundo nivel (${material(r, mp2)?.requerido})`);
espera(n(material(r, lotes)?.requerido) === 20, 'material del tercer nivel');
espera(n(material(r, lotes)?.libre) === 6, `lote vencido no cuenta (${material(r, lotes)?.libre})`);
espera(material(r, mp1)?.usado_en.length === 3, `«usado en»: producto, SE-B y base (${material(r, mp1)?.usado_en.length})`);
espera(material(r, mp1)?.usado_en.find((u) => u.producto_id === base)?.ordenes === 2, 'la base se usa en 2 etapas');
espera(n(r.etapas.find((e) => e.producto_id === brazo)?.libre) === 7, 'informa el stock libre del semielaborado');
espera(!/cost|costo/i.test(J(r)), 'sin costos');
espera(await valor('select count(*)::int from public.produccion_ordenes where empresa_id=$1', [empresa]) === antesOrdenes, 'consultar no crea órdenes');

/* ---------- Coincide con lo que piden las órdenes reales ---------- */
const raiz = await bien(CON_ETAPAS, argumentos(final, 4), 'orden con etapas');
await dueno();
const pedido = await filas(`select r.componente_id, sum(r.cantidad_requerida) total
  from public.produccion_ordenes_reservas r join public.produccion_ordenes j on j.id=r.orden_id
  where r.empresa_id=$1 and (j.id=$2 or j.orden_raiz_id=$2) group by 1`, [empresa, raiz]);
await como(jefa);
const enEtapas = new Set(r.etapas.map((e) => e.producto_id));
const reales = pedido.filter((p) => !enEtapas.has(p.componente_id));
espera(reales.length === r.materiales.length, `mismos materiales que las órdenes (${reales.length} y ${r.materiales.length})`);
espera(reales.every((p) => n(p.total) === n(material(r, p.componente_id)?.requerido)), 'mismas cantidades que las órdenes');

/* ---------- Reposición con una familia en marcha ---------- */
let rep = await reposicion();
espera(rep.get('SE-A')?.accion === 'fabricar' && n(rep.get('SE-A').suggested_quantity) === 0, 'con fórmula: se fabrica y no se sugiere comprar');
espera(rep.get('SE-C')?.accion === 'comprar' && rep.get('MP1')?.accion === 'comprar', 'sin fórmula y materias primas: se compran');
espera(rep.get('SE-BASE')?.alert_level === 'ok' && n(rep.get('SE-BASE').en_fabricacion) === 16, `en fabricación cubre lo pedido (${rep.get('SE-BASE')?.alert_level}, ${rep.get('SE-BASE')?.en_fabricacion})`);
espera(rep.get('SE-B')?.alert_level === 'ok', 'semielaborado en fabricación no es urgente');
await bien(CANCELAR, [empresa, raiz, 'limpiar la prueba'], 'cancelar familia');

/* ---------- Reposición sin órdenes, con mínimo y con orden que espera ---------- */
rep = await reposicion();
espera(rep.get('SE-B')?.alert_level === 'ok' && n(rep.get('SE-B').sugerido_fabricar) === 0, 'sin stock, sin mínimo y sin pedidos: no es urgente');
espera(rep.get('SE-C')?.alert_level === 'critical', 'lo que se compra mantiene su criterio');
const simple = await bien(SIMPLE, argumentos(final, 10), 'orden sin etapas');
rep = await reposicion();
espera(rep.get('SE-B')?.alert_level === 'critical' && n(rep.get('SE-B').pendiente_ordenes) === 10, 'una orden espera y nada lo cubre: urgente');
espera(n(rep.get('SE-B').sugerido_fabricar) === 10, 'sugiere fabricar lo que falta');
espera(n(rep.get('SE-A').pendiente_ordenes) === 13 && n(rep.get('SE-A').sugerido_fabricar) === 13, 'descuenta lo ya reservado (20 pedidos, 7 en stock)');
await bien(SIMPLE, argumentos(tapa, 4), 'orden del semielaborado');
rep = await reposicion();
espera(n(rep.get('SE-B').en_fabricacion) === 4 && n(rep.get('SE-B').sugerido_fabricar) === 6, 'descuenta lo que está en fabricación');
await bien('select public.cancel_production_job($1,$2,$3)', [empresa, simple, 'limpiar la prueba'], 'cancelar orden');
await dueno();
await db.query('update public.stock_items set stock_minimo=8 where id=$1', [base]);
await como(jefa);
rep = await reposicion();
const filaBase = rep.get('SE-BASE');
// Quedan 8 que espera la orden de SE-B (4 u. × 2) y el mínimo de 8.
espera(filaBase?.alert_level === 'critical' && n(filaBase.sugerido_fabricar) === 16, `mínimo más lo pendiente (${filaBase?.sugerido_fabricar})`);
espera(n(filaBase?.cantidad_a_ordenar) === 20, `la orden se carga antes del rendimiento (${filaBase?.cantidad_a_ordenar})`);
await dueno();
await db.query('update public.produccion_formulas set archivado=true where empresa_id=$1 and producto_id=$2', [empresa, tapa]);
await como(jefa);
rep = await reposicion();
espera(rep.get('SE-B')?.accion === 'comprar', 'con la fórmula archivada vuelve a comprarse');

/* ---------- Errores iguales a los de crear la orden ---------- */
await falla(DISPONIBLE, [empresa, final, 1], 'fórmula de etapa archivada', 'SE-B');
await dueno();
await db.exec('alter table public.produccion_formulas disable trigger guard_archived_formula_edit');
await db.query('update public.produccion_formulas set archivado=false where empresa_id=$1 and producto_id=$2', [empresa, tapa]);
await db.exec('alter table public.produccion_formulas enable trigger guard_archived_formula_edit');
await db.query('insert into public.produccion_formulas_lineas(empresa_id,producto_id,componente_id,cantidad) values ($1,$2,$3,1)', [empresa, base, tapa]);
await como(jefa);
await falla(DISPONIBLE, [empresa, final, 1], 'ciclo', 'ciclo');
await dueno();
await db.query('delete from public.produccion_formulas_lineas where empresa_id=$1 and producto_id=$2 and componente_id=$3', [empresa, base, tapa]);
await como(jefa);
await falla(DISPONIBLE, [empresa, final, 0], 'cantidad cero', 'cantidad');
await falla(DISPONIBLE, [empresa, mp1, 1], 'sin fórmula', 'fórmula');
const muchas = await item('PT-M', 'producto_terminado');
const lineasMuchas = [];
for (let i = 1; i <= 50; i += 1) {
  const s = await item(`MU${i}`, 'semielaborado');
  await formula(s, [linea(mp1, 1)]);
  lineasMuchas.push(linea(s, 1));
}
await formula(muchas, lineasMuchas);
await falla(DISPONIBLE, [empresa, muchas, 1], 'más de 50 órdenes', '50');

/* ---------- Mismos rechazos y cantidades que al crear la orden ---------- */
const tercios = await item('PT-3', 'producto_terminado');
await bien('select public.save_production_formula_v2($1,$2,3,$3::jsonb,false,1)',
  [empresa, tercios, J([linea(mp1, 1)])], 'fórmula con base 3');
// Desde el cambio 020 un tercio se redondea en vez de rechazarse.
espera(n(material(await disponible(tercios, 1), mp1)?.requerido) === 0.333333, 'un tercio se redondea a seis decimales');
await bien(SIMPLE, argumentos(tercios, 1), 'la orden acepta lo mismo');
espera(n(material(await disponible(tercios, 3), mp1)?.requerido) === 1, 'cantidad exacta aceptada');
await dueno();
await db.query('update public.produccion_formulas set archivado=true where empresa_id=$1 and producto_id=$2', [empresa, tercios]);
await como(jefa);
await falla(DISPONIBLE, [empresa, tercios, 3], 'fórmula principal archivada', 'archivada');

/* ---------- Lo que esperan las órdenes descuenta entregas y devoluciones ---------- */
const pieza = await item('SE-P', 'semielaborado');
await formula(pieza, [linea(mp2, 1)]);
const conjunto = await item('PT-P', 'producto_terminado');
await formula(conjunto, [linea(pieza, 1)]);
await mover(pieza, 3);
const enCurso = await bien(SIMPLE, argumentos(conjunto, 10), 'orden que usa la pieza');
const entrega = await bien(
  "select public.issue_production_material($1,$2,$3,$4,null,2,'entrega de prueba',$5)",
  [empresa, enCurso, pieza, deposito, randomUUID()], 'entrega parcial');
rep = await reposicion();
espera(n(rep.get('SE-P').pendiente_ordenes) === 7, `con entrega parcial esperan 7 (${rep.get('SE-P').pendiente_ordenes})`);
await bien("select public.return_production_material($1,$2,$3,1,'devolución de prueba',$4)",
  [empresa, enCurso, entrega, randomUUID()], 'devolución');
rep = await reposicion();
espera(n(rep.get('SE-P').pendiente_ordenes) === 7 && n(rep.get('SE-P').free) === 0,
  `tras devolver, la orden vuelve a reservar (${rep.get('SE-P').pendiente_ordenes}, libre ${rep.get('SE-P').free})`);

/* ---------- Permisos y aislamiento ---------- */
for (const [nombre, unico] of [['solodisponibilidad', 'produccion_disponibilidad'], ['solosaldos', 'stock_saldos']]) {
  const cuenta = randomUUID();
  await dueno();
  await db.query('insert into auth.users(id,email) values ($1,$2)', [cuenta, `${nombre}@ejemplo.test`]);
  await como(jefa);
  const lista = [{ resource: 'inicio', action: 'ver' }, { resource: 'items', action: 'ver' }, { resource: unico, action: 'ver' }];
  const propio = await bien('select public.create_company_role($1,$2,$3,$4::jsonb)', [empresa, nombre, nombre, J(lista)], `rol ${nombre}`);
  if (!propio) continue;
  await dueno();
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [empresa, cuenta, propio]);
  await como(cuenta);
  await falla(DISPONIBLE, [empresa, final, 1], nombre, '42501');
}
await como(ajena);
const empresaB = await valor('select empresa_id from public.empresas_usuarios where usuario_id=$1', [ajena]);
await falla(DISPONIBLE, [empresaB, final, 1], 'producto de otra empresa con la propia', 'no tiene fórmula');
const permisos = [['inicio', 'ver'], ['items', 'ver'], ['stock_saldos', 'ver'], ['produccion_ordenes', 'ver']]
  .map(([resource, action]) => ({ resource, action }));
await como(jefa);
const rol =await bien('select public.create_company_role($1,$2,$3,$4::jsonb)', [empresa, 'planta', 'planta', J(permisos)], 'rol');
await dueno();
await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [empresa, operario, rol]);
await como(operario);
await falla(DISPONIBLE, [empresa, final, 1], 'operario sin permiso de disponibilidad', '42501');
espera((await reposicion()).size === 0, 'operario sin permiso no ve la reposición');
await como(ajena);
await falla(DISPONIBLE, [empresa, final, 1], 'otra empresa', '42501');
espera((await reposicion()).size === 0, 'otra empresa no ve la reposición');
await dueno();
for (const firma of ['produccion_disponibilidad_por_etapas(uuid,uuid,numeric)', 'erp_replenishment_forecast(uuid)']) {
  espera(await valor(`select has_function_privilege('anon','public.${firma}','execute')`) === false, `anónimo sin ${firma}`);
}

/* ---------- Volumen: 220 materiales y 40 semielaborados ---------- */
await como(jefa);
const grandes = [];
for (let i = 1; i <= 220; i += 1) grandes.push(await item(`G${i}`, 'materia_prima'));
for (const id of grandes) await mover(id, 100);
const semis = [];
for (let i = 1; i <= 40; i += 1) {
  const s = await item(`GS${i}`, 'semielaborado');
  await formula(s, grandes.slice(i, i + 8).map((component_id) => linea(component_id, 1)));
  semis.push(s);
}
const gigante = await item('PT-G', 'producto_terminado');
await formula(gigante, [...grandes, ...semis].map((component_id) => linea(component_id, 1)));
await db.exec('reset role; analyze; discard plans');
await como(jefa);
let inicio = performance.now();
const grande = await disponible(gigante, 1);
const tiempoDisponible = Math.round(performance.now() - inicio);
espera(grande?.materiales.length === 220 && grande?.etapas.length === 40, '220 materiales y 40 etapas');
inicio = performance.now();
await reposicion();
const tiempoReposicion = Math.round(performance.now() - inicio);

/* ---------- Deshacer: la reposición vuelve a ser la anterior ---------- */
const columnas = 'item_id,item_code,physical,usable,reserved,free,pending_purchase,suggested_quantity,alert_level';
const comunes = async () => J(await filas(`select ${columnas} from public.erp_replenishment_forecast($1)
  where item_code like 'MP%' or item_code like 'G%' and item_code not like 'GS%' or item_code='SE-C'
  order by item_code`, [empresa]));
const nueva = await comunes();
await dueno();
await db.exec(leerCambio(`deshacer/${NOMBRE}`));
await como(jefa);
espera(await comunes() === nueva, 'lo que se compra se calcula igual que antes del cambio');
await falla(DISPONIBLE, [empresa, final, 1], 'deshacer quita la disponibilidad por etapas', '42883');
await dueno();
await db.exec(leerCambio(NOMBRE));
const control = await filas(leerCambio(`comprobaciones/${NOMBRE}`));
espera(control.length === 4 && control.every((f) => f.correcto === true),
  `comprobación 013: ${control.filter((f) => f.correcto !== true).map((f) => f.control).join(', ')}`);

console.log(`disponibilidad 220+40: ${tiempoDisponible} ms; reposición: ${tiempoReposicion} ms (base local)`);
console.log(`comprobaciones correctas ${ok}, con falla ${fallas.length}`);
console.log(fallas.join('\n'));
await db.close();
process.exit(fallas.length ? 1 : 0);
