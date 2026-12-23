// Revisión de fórmulas (020): decimales, salida con factor e importación segura, en la base local.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '020_produccion_revision_de_formulas.sql';
const leer = (ruta) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), 'utf8');
const db = await crearBase({ mostrar: false, hasta: '019' });
const jefa = randomUUID();
await db.query("insert into auth.users(id,email) values ($1,'jefa@ejemplo.test')", [jefa]);

let ok = 0;
const fallas = [];
const J = JSON.stringify;
const espera = (condicion, texto) => {
  if (condicion) ok += 1;
  else fallas.push(texto);
};
const filas = async (sql, p = []) => (await db.query(sql, p)).rows;
const valor = async (sql, p = []) => Object.values((await filas(sql, p))[0] ?? {})[0];
const como = () => db.exec(`reset role; set request.jwt.claim.sub = '${jefa}'; set role authenticated;`);
const dueno = () => db.exec('reset role');
const falla = async (accion, texto, patron) => {
  try {
    await accion();
    fallas.push(`${texto}: se permitió`);
  } catch (error) {
    espera(error.message.includes(patron), `${texto}: ${error.message}`);
  }
};
const huellas = async () => {
  await dueno();
  const resultado = J(await filas(leer('../registro/huella.sql')));
  await como();
  return resultado;
};

await como();
const empresa = await valor("select public.create_company('Empresa A')");
const kg = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,'kg','Kilo','kg','masa') returning id`, [empresa]);
const litro = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,'l','Litro','L','volumen') returning id`, [empresa]);
const deposito = await valor(
  "insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id", [empresa]);
const item = (codigo, tipo) => valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)',
  [empresa, J({ codigo, nombre: `Ítem ${codigo}`, tipo, unit_id: kg, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: tipo === 'materia_prima' ? '10' : '', precio_venta_ars: '', activo: 'true' })]);
const formula = (producto, base, lista) => valor(
  "select public.produccion_guardar_formula_con_carga($1,$2,$3,null,false,1,false,$4::jsonb,'[]'::jsonb)",
  [empresa, producto, base, J(lista.map(([component_id, quantity]) => ({ component_id, quantity })))]);
const ordenar = (producto, cantidad, plan = null) => valor(
  "select public.produccion_crear_orden_con_etapas($1,$2,$3,$4,null,'orden de prueba',$5,$6,'{}'::jsonb)",
  [empresa, producto, cantidad, deposito, randomUUID(), plan]);
const planificar = (producto, cantidad) => valor(
  "select public.create_production_plan($1,$2,$3,$4,null,'plan de prueba',$5)",
  [empresa, producto, cantidad, deposito, randomUUID()]);
const fabricar = (producto, cantidad, componentes) => valor(
  "select public.post_production_run($1,$2,$3,$4,$5,null,null,'fabricación directa',$6::jsonb)",
  [empresa, producto, randomUUID(), cantidad, deposito, J(componentes.map((component_id) => ({ component_id, warehouse_id: deposito, lot_code: '' })))]);
const ver = async (funcion, producto, cantidad) =>
  valor(`select public.${funcion}($1,$2,$3)`, [empresa, producto, cantidad]);
const saldo = async (id) => Number(await valor(
  'select coalesce(sum(cantidad),0) from public.stock_saldos where empresa_id=$1 and item_id=$2', [empresa, id]));
const consumos = async (id) => {
  const orden = (await valor('select public.list_production_jobs($1)', [empresa])).find((o) => o.id === id);
  return Object.fromEntries(orden.formula_snapshot.map((l) => [l.component_id, Number(l.quantity)]));
};

const [m1, m2, m3] = [await item('M1', 'materia_prima'), await item('M2', 'materia_prima'), await item('M3', 'materia_prima')];
for (const id of [m1, m2, m3]) {
  await valor("select public.post_stock_operation($1,$2,$3,null,'ingreso',5000,'carga de prueba',$4,null,null)",
    [empresa, id, deposito, randomUUID()]);
}
const semi = await item('SEMI', 'semielaborado');
const final = await item('FINAL', 'producto_terminado');
await formula(semi, 100, [[m1, 12.345678], [m2, 87.654322], [m3, 0.000001]]);
await formula(final, 3, [[semi, 1], [m1, 2]]);

/* ---------- Antes del cambio: la falla existe ---------- */
await falla(() => ordenar(semi, 270), 'antes, pedir 270 se rechaza', 'seis decimales');
await falla(() => planificar(semi, 270), 'antes, planificar 270 se rechaza', 'seis decimales');
const exacta = await consumos(await ordenar(semi, 200));

const antes = await huellas();
await dueno();
await db.exec(leer(`../cambios/${CAMBIO}`));
const control = await filas(leer(`../cambios/comprobaciones/${CAMBIO}`));
espera(control.length === 5 && control.every((r) => r.correcto === true), `comprobación 020: ${J(control)}`);
await como();
const despues = await huellas();
espera(antes !== despues, 'aplicar cambia las huellas');

/* ---------- Después ---------- */
espera(J(await consumos(await ordenar(semi, 200))) === J(exacta), 'un pedido exacto da lo mismo que antes');
const orden = await consumos(await ordenar(semi, 270));
espera(orden[m1] === 33.333331 && orden[m2] === 236.666669, `270 redondea: ${J(orden)}`);
espera(orden[m3] === 0.000003, '0,0000027 redondea a 0,000003');
espera((await consumos(await ordenar(semi, 1)))[m3] === 0.000001, 'un consumo ínfimo nunca queda en cero');
const plan = await planificar(semi, 270);
espera(J(await consumos(await ordenar(semi, 270, plan))) === J(orden), 'plan y orden dan lo mismo');
const alcanza = await ver('produccion_disponibilidad_por_etapas', semi, 270);
espera(alcanza.materiales.every((m) => Number(m.requerido) === orden[m.item_id]), 'disponibilidad pide lo mismo que la orden');

const raiz = await ordenar(final, 1);
espera((await consumos(raiz))[semi] === 0.333333, 'un tercio en la orden madre');
const vista = await ver('produccion_previsualizar_etapas', final, 1);
const hija = (await valor('select public.list_production_jobs($1)', [empresa])).find((o) => o.parent_id === raiz);
espera(Number(vista[0].planned) === Number(hija.planned_quantity) && Number(vista[0].required) === 0.333333,
  'lo previsualizado es lo que se crea');

const previo = await saldo(m2);
await fabricar(semi, 270, [m1, m2, m3]);
espera(Math.abs(previo - (await saldo(m2)) - 236.666669) < 1e-9, 'la fabricación directa descuenta lo redondeado');
await falla(() => ordenar(semi, 1.1234567), 'el pedido sigue admitiendo hasta seis decimales', 'Revisá');

/* ---------- Con factor: consume lo que se carga y entra lo que sale ---------- */
const CARGA = "select public.produccion_guardar_formula_con_carga($1,$2,$3,$4,$5,$6,false,$7::jsonb,'[]'::jsonb)";
const receta = J([{ component_id: m1, quantity: 120 }]);
const denso = await item('DENSO', 'semielaborado');
await falla(() => valor(CARGA, [empresa, denso, 100, litro, false, 1, receta]), 'litros a kilos sin factor', 'indicá el factor');
await valor(CARGA, [empresa, denso, 100, kg, false, 1, receta]);
await valor(CARGA, [empresa, denso, 100, litro, true, 1.2, receta]);
const planDenso = await planificar(denso, 100);
const costo = (await valor('select public.list_production_plans($1)', [empresa])).find((p) => p.id === planDenso).estimated_cost;
espera(Number(costo) === 1200, `costo previsto de 120 kg de material a 10: ${costo}`);
const previoM1 = await saldo(m1);
const directa = await fabricar(denso, 100, [m1]);
espera(await saldo(denso) === 120 && previoM1 - (await saldo(m1)) === 120, 'cargando 100 L entran 120 kg');
await dueno();
const registro = (await filas('select cantidad, costo_estimado from public.produccion_fabricaciones where id=$1', [directa]))[0];
await como();
espera(Number(registro.cantidad) === 120 && Number(registro.costo_estimado) === 1200, `fabricación registrada: ${J(registro)}`);

/* ---------- Importar: solo si nadie la cambió ---------- */
const importar = (producto, version, cantidad = 5) => valor(
  "select public.produccion_importar_formula($1,$2,$3,10,null,false,1,false,$4::jsonb,'[]'::jsonb)",
  [empresa, producto, version, J([{ component_id: m1, quantity: cantidad }])]);
const nuevo = await item('NUEVO', 'semielaborado');
const version = () => valor('select version from public.produccion_formulas where empresa_id=$1 and producto_id=$2', [empresa, nuevo]);
await falla(() => importar(nuevo, 1), 'esperaba una fórmula que no existe', 'cambió');
await importar(nuevo, 0);
espera(await version() === 1, 'importa una nueva');
await falla(() => importar(nuevo, 0, 7), 'otra persona la creó mientras tanto', 'cambió');
await falla(() => importar(nuevo, null, 7), 'sin versión no se importa', 'cambió');
espera(await version() === 1, 'el rechazo no toca la fórmula');
await importar(nuevo, 1, 7);
espera(await version() === 2, 'reemplaza la que se revisó');
await db.exec(`reset role; set request.jwt.claim.sub = '${randomUUID()}'; set role authenticated;`);
await falla(() => importar(nuevo, 2), 'alguien de afuera no importa', 'Sin permiso');
await db.exec("reset role; set request.jwt.claim.sub = ''; set role anon;");
await falla(() => importar(nuevo, 2), 'sin sesión no importa', 'permission');
await como();

/* ---------- Deshacer ---------- */
await dueno();
await db.exec(leer(`../cambios/deshacer/${CAMBIO}`));
espera(await huellas() === antes, 'deshacer deja las huellas iguales');
await falla(() => ordenar(semi, 270), 'deshecho, vuelve a rechazar', 'seis decimales');
await dueno();
await db.exec(leer(`../cambios/${CAMBIO}`));
espera(await huellas() === despues, 'se puede volver a aplicar');

console.log(`comprobaciones correctas ${ok}, con falla ${fallas.length}`);
console.log(fallas.join('\n'));
await db.close();
process.exit(fallas.length ? 1 : 0);
