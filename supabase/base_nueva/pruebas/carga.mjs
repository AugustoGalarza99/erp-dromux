// Unidad de carga de las fórmulas y controles de la hoja de producción (019), en la base local.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '019_produccion_unidad_de_carga_y_controles.sql';
const leer = (ruta) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8');

const db = await crearBase({ mostrar: false, hasta: '018' });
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
const igual = (real, esperado, texto) => espera(J(real) === J(esperado), `${texto}: dio ${J(real)}, se esperaba ${J(esperado)}`);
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
const huellas = async () => {
  await dueno();
  return J(await filas(leer('../registro/huella.sql')));
};

/* ---------- Datos con la base anterior (018): deben seguir iguales al aplicar el cambio ---------- */
await como(jefa);
const empresa = await valor("select public.create_company('Empresa A')");
const unidad = (emp, codigo, simbolo, magnitud) => valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,$2,$3,$4,$5) returning id`, [emp, codigo, `Unidad ${codigo}`, simbolo, magnitud]);
const kg = await unidad(empresa, 'kg', 'kg', 'masa');
const litro = await unidad(empresa, 'l', 'L', 'volumen');
const deposito = await valor(
  "insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id", [empresa]);
await como(ajena);
const otra = await valor("select public.create_company('Empresa B')");
const litroAjeno = await unidad(otra, 'l', 'L', 'volumen');
await como(jefa);

const item = (codigo, tipo, costo = '10') => bien(
  'select public.save_item_with_cost($1,null,$2::jsonb,null,false)',
  [empresa, J({ codigo, nombre: `Ítem ${codigo}`, tipo, unit_id: kg, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: tipo === 'materia_prima' ? costo : '', precio_venta_ars: '', activo: 'true' })],
  `ítem ${codigo}`);
const VIEJA = 'select public.produccion_guardar_formula_procesos($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)';
const NUEVA = 'select public.produccion_guardar_formula_con_carga($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)';
const lineas = (lista) => J(lista.map(([component_id, quantity]) => ({ component_id, quantity })));
const vieja = (producto, base, factor, lista) =>
  [empresa, producto, base, factor !== 1, factor, false, lineas(lista), '[]'];
const nueva = (producto, base, carga, factor, lista, emp = empresa) =>
  [emp, producto, base, carga, factor !== 1, factor, false, lineas(lista), '[]'];
const ingresar = (id, cantidad) => bien(
  "select public.post_stock_operation($1,$2,$3,null,'ingreso',$4,'carga de prueba',$5,null,null)",
  [empresa, id, deposito, cantidad, randomUUID()], 'ingreso');
const CON_ETAPAS = "select public.produccion_crear_orden_con_etapas($1,$2,$3,$4,$5::date,'orden de prueba',$6,$7,$8::jsonb)";
const ordenar = (producto, cantidad, { fecha = null, plan = null, solicitud = randomUUID() } = {}) =>
  bien(CON_ETAPAS, [empresa, producto, cantidad, deposito, fecha, solicitud, plan, '{}'], 'crear orden');
const listar = async (funcion) => valor(`select public.${funcion}($1)`, [empresa]);
const orden = async (id) => (await listar('list_production_jobs')).find((o) => o.id === id);
const saldo = async (id) => Number(await valor(
  'select coalesce(sum(cantidad),0) from public.stock_saldos where empresa_id=$1 and item_id=$2', [empresa, id]));

const m1 = await item('M1', 'materia_prima', '100');
const m2 = await item('M2', 'materia_prima', '50');
await ingresar(m1, 5000);
await ingresar(m2, 5000);
const comun = await item('COMUN', 'producto_terminado');
await bien(VIEJA, vieja(comun, 10, 1, [[m1, 4], [m2, 6]]), 'fórmula anterior');
const previa = await ordenar(comun, 20);
const previaAntes = await orden(previa);
const itemsAntes = await listar('list_production_items');

const antes = await huellas();
await db.exec(leer(`../cambios/${CAMBIO}`));
await dueno();
const control = await filas(leer(`../cambios/comprobaciones/${CAMBIO}`));
espera(control.length === 9 && control.every((r) => r.correcto === true),
  `comprobación 019: ${control.filter((r) => r.correcto !== true).map((r) => r.control).join(', ')}`);
const despues = await huellas();
espera(antes !== despues, 'aplicar cambia las huellas');

await como(jefa);
const sinCarga = ({ load_unit, ...resto }) => (load_unit === null ? resto : { load_unit, ...resto });
igual(sinCarga(await orden(previa)), previaAntes, 'una orden anterior queda igual');
igual((await listar('list_production_items')).map(sinCarga), itemsAntes, 'los ítems quedan iguales');

/* ---------- 100 L x 1,24 = 124 kg ---------- */
const base = await item('BASE', 'semielaborado');
const receta = [[m1, 24], [m2, 100]];
await bien(NUEVA, nueva(base, 100, litro, 1.24, receta), 'fórmula que se carga en litros');
const enLista = async (id) => (await listar('list_production_items')).find((i) => i.id === id);
let ficha = await enLista(base);
espera(ficha.load_unit === 'L' && ficha.units.symbol === 'kg' && Number(ficha.yield_factor) === 1.24, 'se carga en L y sale en kg');
espera((await enLista(comun)).load_unit === null, 'sin unidad de carga, vacía');

const cien = await ordenar(base, 100);
let o = await orden(cien);
espera(Number(o.planned_quantity) === 100 && o.load_unit === 'L' && Number(o.expected_output) === 124, '100 L -> 124 kg');
espera(o.formula_snapshot.reduce((t, l) => t + Number(l.quantity), 0) === 124, 'los componentes suman 124 kg');

// Costo por kilo: (24 x 100 + 100 x 50) / 124 kg, no dividido por los 100 L.
espera(Number(await valor('select public.production_formula_cost($1,$2)', [empresa, base])) === 59.68, 'costo por kg');

/* ---------- Terminar: al stock entran kilos ---------- */
await bien('select public.start_production_job($1,$2)', [empresa, cien], 'iniciar');
for (const [componente, cantidad] of receta) {
  await bien("select public.issue_production_material($1,$2,$3,$4,null,$5,'entrega',$6)",
    [empresa, cien, componente, deposito, cantidad, randomUUID()], 'entregar');
}
await bien('select public.finish_production_job($1,$2,124,null,null,null,$3)', [empresa, cien, randomUUID()], 'terminar sin explicar diferencias');
espera(await saldo(base) === 124, 'entran 124 al stock');

/* ---------- Etapas: la madre pide 62 kg y se cargan 50 L ---------- */
const madre = await item('MADRE', 'producto_terminado');
await bien(NUEVA, nueva(madre, 1, null, 1, [[base, 62]]), 'fórmula madre sin unidad de carga');
const raiz = await ordenar(madre, 1);
const etapa = (await listar('list_production_jobs')).find((x) => x.parent_id === raiz);
espera(etapa && Number(etapa.planned_quantity) === 50 && etapa.load_unit === 'L' && Number(etapa.expected_output) === 62, 'etapa: 50 L -> 62 kg');
espera((await orden(raiz)).load_unit === null, 'la madre sigue en la unidad de su producto');
const vista = await bien('select public.produccion_previsualizar_etapas($1,$2,1)', [empresa, madre], 'previsualizar');
espera(Number(vista[0].planned) === 50 && Number(vista[0].required) === 62 && vista[0].load_unit === 'L', 'previsualizar: 62 kg pedidos, 50 L a cargar');
const alcanza = await bien('select public.produccion_disponibilidad_por_etapas($1,$2,1)', [empresa, madre], 'disponibilidad');
espera(Number(alcanza.etapas[0].a_fabricar) === 50 && alcanza.etapas[0].unidad_carga === 'L' && alcanza.etapas[0].unidad === 'kg', 'disponibilidad: 50 L, sale en kg');

/* ---------- Plan y aviso ---------- */
const PLAN = "select public.create_production_plan($1,$2,$3,$4,null,'plan de prueba',$5)";
const plan = await bien(PLAN, [empresa, base, 10, deposito, randomUUID()], 'planificar');
espera((await listar('list_production_plans')).find((p) => p.id === plan)?.load_unit === 'L', 'el plan guarda su unidad');
const desdePlan = await ordenar(base, 10, { plan, fecha: '2020-01-01' });
espera((await orden(desdePlan)).load_unit === 'L', 'la orden que sale del plan también');
const avisos = await filas('select alert_key, detail from public.erp_production_alerts($1)', [empresa]);
espera(avisos.find((a) => a.alert_key === `job:${desdePlan}`)?.detail.includes(' 10.000000 L '), 'el aviso dice litros');

/* ---------- Cambiar la fórmula no altera lo ya emitido ---------- */
await bien(NUEVA, nueva(base, 100, null, 1.24, receta), 'quitar la unidad de carga');
espera((await enLista(base)).load_unit === null, 'la fórmula vuelve a la unidad del producto');
espera((await orden(cien)).load_unit === 'L', 'la orden vieja conserva L');
espera((await listar('list_production_plans')).find((p) => p.id === plan).load_unit === 'L', 'el plan viejo conserva L');
espera((await orden(await ordenar(base, 1))).load_unit === null, 'la orden nueva usa la vigente');

/* ---------- Versión publicada (1.0.9): guarda sin borrar la unidad de carga ---------- */
await bien(NUEVA, nueva(base, 100, litro, 1.24, receta), 'volver a litros');
await bien(VIEJA, vieja(base, 200, 1.24, [[m1, 48], [m2, 200]]), 'guardar desde la versión publicada');
ficha = await enLista(base);
espera(ficha.load_unit === 'L', 'la versión publicada no borra la unidad');
await bien('select public.save_production_formula_v2($1,$2,100,$3::jsonb,true,1.24)', [empresa, base, lineas(receta)], 'guardado sin procesos de la versión publicada');
espera((await enLista(base)).load_unit === 'L', 'tampoco el guardado simple');
await bien("select public.create_production_work_order($1,$2,5,$3,null,'orden publicada',$4,null,$5::jsonb)",
  [empresa, base, deposito, randomUUID(), J({ packaging: [], observations: {} })], 'orden desde la versión publicada');

/* ---------- Unidades inválidas; un error no deja cambios ---------- */
const version = () => valor('select version from public.produccion_formulas where empresa_id=$1 and producto_id=$2', [empresa, base]);
const v = await version();
await falla(NUEVA, nueva(base, 100, litroAjeno, 1.24, receta), 'unidad de otra empresa', 'unidad de carga');
await falla(NUEVA, nueva(base, 100, randomUUID(), 1.24, receta), 'unidad inexistente', 'unidad de carga');
await falla(NUEVA, nueva(base, 100, litro, 0, receta), 'factor cero', 'Factor');
await falla(NUEVA, nueva(base, 100, litro, 1.24, [[m1, -1]]), 'cantidad negativa', 'inválida');
espera(await version() === v, 'los errores no cambian la fórmula');
await db.query('update public.stock_unidades set activo=false where empresa_id=$1 and id=$2', [empresa, litro]);
await bien(NUEVA, nueva(base, 100, litro, 1.24, receta), 'una fórmula que ya usaba la unidad inactiva se puede guardar');
await falla(NUEVA, nueva(comun, 10, litro, 1.1, [[m1, 4]]), 'unidad inactiva en otra fórmula', 'unidad de carga');
await db.query('update public.stock_unidades set activo=true where empresa_id=$1 and id=$2', [empresa, litro]);

/* ---------- Con procesos ---------- */
await bien(NUEVA, [empresa, base, 100, litro, true, 1.24, true, '[]', J([
  { nombre: 'Preparación', instrucciones: 'Mezclar 10 minutos', lineas: [{ componente_id: m1, cantidad: 24 }] },
  { nombre: 'Terminado', instrucciones: '', lineas: [{ componente_id: m2, cantidad: 100 }] }])], 'con procesos y unidad de carga');
espera((await enLista(base)).load_unit === 'L' && await valor(`select count(*)::int from public.produccion_formulas_procesos
  where empresa_id=$1 and producto_id=$2`, [empresa, base]) === 2, 'guarda procesos y unidad juntos');

/* ---------- Controles de la hoja ---------- */
const CONTROLES = 'select public.produccion_guardar_controles_documento($1,$2::jsonb)';
const controles = [
  { nombre: ' Viscosidad ', unidad: 'cP', referencia: '90 a 100', activo: true },
  { nombre: 'Humedad', unidad: '%', referencia: '', activo: false },
  { nombre: 'Aspecto', activo: true },
];
await bien(CONTROLES, [empresa, J(controles)], 'guardar controles sin configuración previa');
const enHoja = [
  { nombre: 'Viscosidad', unidad: 'cP', referencia: '90 a 100' },
  { nombre: 'Aspecto', unidad: '', referencia: '' },
];
const copia = async (id) => ((await orden(id)).document_snapshot.controles ?? null)
  ?.map(({ nombre, unidad: u, referencia, ...resto }) => ({ nombre, unidad: u, referencia, ...resto })) ?? null;
const conControles = await ordenar(base, 1);
igual(await copia(conControles), enHoja, 'la orden copia solo los activos, en orden');
espera(await copia(cien) === null, 'una orden anterior no recibe controles');
await bien("select public.save_production_document_settings($1,'','OP','02',$2::jsonb)", [empresa, J(['Observaciones'])], 'formato desde la versión publicada');
espera(await valor('select jsonb_array_length(controles) from public.produccion_documentos_config where empresa_id=$1', [empresa]) === 3, 'la versión publicada no borra los controles');
await bien(CONTROLES, [empresa, '[]'], 'quitar controles');
igual(await copia(conControles), enHoja, 'la orden vieja conserva sus controles');
igual(await copia(await ordenar(base, 1)), [], 'la orden nueva no lleva controles');
const formato = (await filas('select documento_codigo c, revision r, observaciones_etiquetas o from public.produccion_documentos_config where empresa_id=$1', [empresa]))[0];
igual(formato, { c: 'OP', r: '02', o: ['Observaciones'] }, 'guardar controles no toca el resto del formato');

const uno = (extra) => J([{ nombre: 'Peso', activo: true, ...extra }]);
await falla(CONTROLES, [empresa, null], 'controles nulos', 'válida');
await falla(CONTROLES, [empresa, '{}'], 'no es una lista', 'válida');
await falla(CONTROLES, [empresa, '["Peso"]'], 'control sin datos', 'válida');
await falla(CONTROLES, [empresa, uno({ activo: 'sí' })], 'activo no es sí o no', 'válida');
await falla(CONTROLES, [empresa, uno({ unidad: 5 })], 'unidad que no es texto', 'válida');
await falla(CONTROLES, [empresa, uno({ nombre: ' ' })], 'sin nombre', 'nombre');
await falla(CONTROLES, [empresa, uno({ unidad: 'x'.repeat(21) })], 'unidad larga', '20');
await falla(CONTROLES, [empresa, uno({ referencia: 'x'.repeat(81) })], 'referencia larga', '80');
await falla(CONTROLES, [empresa, J([{ nombre: 'Peso', activo: true }, { nombre: 'PESO ', activo: true }])], 'nombre repetido', 'repitas');
const lista = (n) => J(Array.from({ length: n }, (_, i) => ({ nombre: `Control ${i}`, activo: true })));
await falla(CONTROLES, [empresa, lista(13)], 'trece controles', 'doce');
await bien(CONTROLES, [empresa, lista(12)], 'doce controles');

/* ---------- Operario: ve unidades y controles, nunca costos ---------- */
const rol = await bien('select public.create_company_role($1,$2,$3,$4::jsonb)', [empresa, 'planta', 'planta', J([
  ['inicio', 'ver'], ['items', 'ver'], ['produccion_ordenes', 'ver'], ['produccion_ordenes', 'editar'], ['produccion_planificacion', 'ver'],
].map(([resource, action]) => ({ resource, action })))], 'rol de planta');
await dueno();
await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [empresa, operario, rol]);
await como(operario);
o = await orden(conControles);
espera(o.load_unit === 'L' && o.document_snapshot.controles.length === 2, 'el operario ve unidad y controles');
const respuestas = J([await listar('list_production_jobs'), await listar('list_production_plans'), await listar('list_production_items')]);
espera(!/"(unit_cost|estimated_cost|reference_unit_cost)":(?!null)/.test(respuestas), 'el operario no recibe costos');
await falla(NUEVA, nueva(base, 100, litro, 1.24, receta), 'el operario no edita fórmulas', '42501');
await falla(CONTROLES, [empresa, '[]'], 'el operario no configura controles', '42501');
await falla("update public.produccion_ordenes set unidad_carga='x'", [], 'sin escritura directa en órdenes', 'permission');
await falla('update public.produccion_formulas set unidad_carga_id=null', [], 'sin escritura directa en fórmulas', 'permission');

/* ---------- Otra empresa y sin sesión ---------- */
await como(ajena);
await falla(NUEVA, nueva(base, 100, litroAjeno, 1.24, receta), 'otra empresa no edita la fórmula', '42501');
await falla(NUEVA, nueva(base, 100, litroAjeno, 1.24, receta, otra), 'producto ajeno en la empresa propia');
await falla(CONTROLES, [empresa, '[]'], 'otra empresa no configura controles', '42501');
igual(await listar('list_production_jobs'), [], 'otra empresa no ve órdenes');
espera((await filas('select 1 from public.produccion_documentos_config where empresa_id=$1', [empresa])).length === 0, 'otra empresa no ve los controles');
await db.exec("reset role; set request.jwt.claim.sub = ''; set role anon;");
await falla(NUEVA, nueva(base, 100, litro, 1.24, receta), 'sin sesión no guarda fórmulas', 'permission');
await falla(CONTROLES, [empresa, '[]'], 'sin sesión no guarda controles', 'permission');

/* ---------- Deshacer deja la base igual y se puede volver a aplicar ---------- */
await dueno();
const conteo = () => filas(`select (select count(*)::int from public.produccion_ordenes) ordenes,
  (select sum(cantidad)::text from public.stock_saldos) stock, (select count(*)::int from public.produccion_formulas_lineas) lineas`);
const datos = J(await conteo());
await db.exec(leer(`../cambios/deshacer/${CAMBIO}`));
espera(await huellas() === antes, 'deshacer deja las 9 huellas iguales');
espera(J(await conteo()) === datos, 'deshacer conserva órdenes, stock y fórmulas');
await como(jefa);
o = await orden(conControles);
espera(Number(o.expected_output) > 0 && !('load_unit' in o), 'la aplicación anterior sigue leyendo las órdenes');
await ordenar(base, 100);
await dueno();
await db.exec(leer(`../cambios/${CAMBIO}`));
espera(await huellas() === despues, 'se puede volver a aplicar con las mismas huellas');

console.log(`comprobaciones correctas ${ok}, con falla ${fallas.length}`);
console.log(fallas.join('\n'));
await db.close();
process.exit(fallas.length ? 1 : 0);
