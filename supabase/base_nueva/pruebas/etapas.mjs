// Órdenes por etapas (011) y logo de documentos (012), en la base local.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const db = await crearBase({ mostrar: false });
const [jefa, operario, deposito_, ajena] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
await db.query(`insert into auth.users(id,email) values ($1,'jefa@ejemplo.test'),($2,'operario@ejemplo.test'),
  ($3,'remitos@ejemplo.test'),($4,'ajena@ejemplo.test')`, [jefa, operario, deposito_, ajena]);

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
// patrón: parte del mensaje o código que se espera en el error.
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

await como(jefa);
const empresa = await valor("select public.create_company('Empresa A')");
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,'kg','Kilo','kg','masa') returning id`, [empresa]);
const deposito = await valor(
  "insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id", [empresa]);
const deposito2 = await valor(
  "insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'planta','Planta') returning id", [empresa]);
await como(ajena);
const otra = await valor("select public.create_company('Empresa B')");
await como(jefa);

const item = (codigo, tipo, extras = {}) => bien(
  'select public.save_item_with_cost($1,null,$2::jsonb,null,false)',
  [empresa, J({ codigo, nombre: `Ítem ${codigo}`, tipo, unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: tipo === 'materia_prima' || tipo === 'insumo' ? '10' : '', precio_venta_ars: '', activo: 'true', ...extras })],
  `ítem ${codigo}`);
const formula = (producto, componentes, rendimiento = null) => bien(
  'select public.save_production_formula_v2($1,$2,1,$3::jsonb,$4,$5)',
  [empresa, producto, J(componentes), rendimiento !== null, rendimiento ?? 1], 'fórmula');
const mover = (id, cantidad, dep = deposito, lote = null, vence = null) => bien(
  "select public.post_stock_operation($1,$2,$3,null,'ingreso',$4,'carga de prueba',$5,$6,$7::date)",
  [empresa, id, dep, cantidad, randomUUID(), lote, vence], 'ingreso');
const argumentos = (producto, cantidad, solicitud, fecha, emp = empresa) =>
  [emp, producto, cantidad, deposito, fecha, 'orden de prueba', solicitud, null, '{}'];
const SIMPLE = 'select public.create_production_work_order($1,$2,$3,$4,$5::date,$6,$7,$8,$9::jsonb)';
const CON_ETAPAS = 'select public.produccion_crear_orden_con_etapas($1,$2,$3,$4,$5::date,$6,$7,$8,$9::jsonb)';
const orden = (producto, cantidad, fecha = null) =>
  bien(SIMPLE, argumentos(producto, cantidad, randomUUID(), fecha), 'orden simple');
const familia = (producto, cantidad, fecha = null, solicitud = randomUUID()) =>
  bien(CON_ETAPAS, argumentos(producto, cantidad, solicitud, fecha), 'orden con etapas');
const ordenes = async () => {
  await dueno();
  const lista = await filas(`select o.*, i.codigo producto from public.produccion_ordenes o
    join public.stock_items i on i.id = o.producto_id where o.empresa_id = $1 order by o.numero`, [empresa]);
  await como(jefa);
  return lista;
};
const etapas = async (raiz) => (await ordenes()).filter((o) => o.orden_raiz_id === raiz);
const reserva = async (ordenId, componente) => {
  await dueno();
  const v = await valor(`select cantidad_reservada from public.produccion_ordenes_reservas
    where empresa_id=$1 and orden_id=$2 and componente_id=$3`, [empresa, ordenId, componente]);
  await como(jefa);
  return Number(v);
};
async function foto() {
  await dueno();
  const reservas = await filas(`select orden_id, componente_id, cantidad_reservada::text c
    from public.produccion_ordenes_reservas where empresa_id=$1 order by 1,2`, [empresa]);
  const lugares = await filas(`select orden_id, componente_id, deposito_id, lote_id, cantidad::text c
    from public.produccion_reservas_ubicaciones where empresa_id=$1 order by 1,2,3,4`, [empresa]);
  await como(jefa);
  return J([reservas, lugares]);
}

const mp1 = await item('MP1', 'materia_prima');
const mp2 = await item('MP2', 'materia_prima');
const lotes = await item('MPL', 'materia_prima', { seguir_lotes: 'true' });
await mover(mp1, 1000);
await mover(mp2, 7);
await mover(mp2, 5, deposito2);
await mover(lotes, 4, deposito, 'L-2', '2099-01-01');
await mover(lotes, 4, deposito2, 'L-1', '2098-01-01');
const mezcla = await item('PM', 'producto_terminado');
await formula(mezcla, [{ component_id: mp2, quantity: 1 }, { component_id: lotes, quantity: 1 }]);

/* ---------- Sin etapas, las reservas quedan igual que antes del cambio ---------- */
await orden(mezcla, 5, '2099-01-01');
await orden(mezcla, 4, '2098-06-01');
await orden(mezcla, 6);
const conCambio = await foto();
await dueno();
await db.exec(leerCambio('deshacer/011_produccion_ordenes_por_etapas.sql'));
espera(conCambio === await foto(), 'reservas sin etapas iguales al cálculo anterior');
await dueno();
await db.exec(leerCambio('011_produccion_ordenes_por_etapas.sql'));
espera(conCambio === await foto(), 'reservas iguales al volver a aplicar');

/* ---------- Árbol: 5 semielaborados, uno con otro adentro ---------- */
const semis = [];
for (let n = 1; n <= 6; n += 1) semis.push(await item(`SE${n}`, 'semielaborado'));
const [s1, s2, s3, s4, s5, s6] = semis;
await formula(s1, [{ component_id: mp1, quantity: 2 }], 0.8);
await formula(s6, [{ component_id: mp1, quantity: 1 }]);
await formula(s2, [{ component_id: s6, quantity: 0.333333 }, { component_id: mp1, quantity: 1 }]);
for (const s of [s3, s4, s5]) await formula(s, [{ component_id: mp1, quantity: 1 }]);
const comprado = await item('SEC', 'semielaborado', { costo_referencia_ars: '5' });
const final = await item('PT1', 'producto_terminado');
await formula(final, [s1, s2, s3, s4, s5].map((component_id) => ({ component_id, quantity: 1 }))
  .concat([{ component_id: mp2, quantity: 1 }, { component_id: comprado, quantity: 1 }]));
const ajenoDeS1 = await item('PX', 'producto_terminado');
await formula(ajenoDeS1, [{ component_id: s1, quantity: 1 }]);

const vista = await bien('select public.produccion_previsualizar_etapas($1,$2,10)', [empresa, final], 'vista previa');
espera(vista?.length === 6, `vista previa con 6 etapas (hay ${vista?.length})`);
espera(!J(vista).includes('unit_cost') && !J(vista).includes('lines'), 'vista previa sin costos ni líneas');
const antes = (await ordenes()).length;
espera(antes === 3, 'la vista previa no crea órdenes');

// Una orden ajena, más antigua y urgente, también pide SE1.
const vieja = await orden(ajenoDeS1, 100, '2030-01-01');
const solicitud = randomUUID();
const raiz = await familia(final, 10, '2040-01-01', solicitud);
let hijas = await etapas(raiz);
const raizFila = (await ordenes()).find((o) => o.id === raiz);
espera(hijas.length === 6, `6 etapas creadas (hay ${hijas.length})`);
espera(raizFila.nivel === 0 && raizFila.orden_madre_id === null, 'la principal es nivel 0');
const de = (codigo, lista = hijas) => lista.find((o) => o.producto === codigo);
espera(de('SE1').orden_madre_id === raiz && de('SE1').nivel === 1, 'SE1 cuelga de la principal');
espera(de('SE6').orden_madre_id === de('SE2').id && de('SE6').nivel === 2, 'SE6 cuelga de SE2');
espera(Number(de('SE1').cantidad_planificada) === 12.5, 'SE1 compensa el rendimiento 0,8');
espera(Number(de('SE1').cantidad_esperada) === 10, 'SE1 rinde lo que pide la principal');
espera(Number(de('SE6').cantidad_planificada) === 3.33333, 'SE6 con seis decimales');
espera(!de('SEC'), 'semielaborado sin fórmula no genera etapa');
espera(de('SE3').nota === `Etapa de OF ${raizFila.numero}`, 'nota de la etapa');
espera(de('SE3').fecha_limite !== null && de('SE3').deposito_id === deposito, 'hereda fecha y depósito');
espera(await familia(final, 10, '2040-01-01', solicitud) === raiz, 'reintento devuelve la misma orden');
espera((await etapas(raiz)).length === 6, 'reintento no duplica etapas');
await falla(CON_ETAPAS, argumentos(final, 11, solicitud, '2040-01-01'), 'misma solicitud con otros datos', 'solicitud');

/* ---------- Lo fabricado por la etapa queda para su orden madre ---------- */
const entregar = (o, componente, cantidad, dep = deposito) => bien(
  "select public.issue_production_material($1,$2,$3,$4,null,$5,'entrega de prueba',$6)",
  [empresa, o, componente, dep, cantidad, randomUUID()], 'entrega');
const terminar = (o, cantidad, nota = '') => bien(
  'select public.finish_production_job($1,$2,$3,null,null,$4,$5)', [empresa, o, cantidad, nota, randomUUID()], 'terminar');
await entregar(de('SE1').id, mp1, 25);
await terminar(de('SE1').id, 10);
espera(await reserva(raiz, s1) === 10, `la principal reserva lo de su etapa (${await reserva(raiz, s1)})`);
espera(await reserva(vieja, s1) === 0, `la orden ajena no lo toma (${await reserva(vieja, s1)})`);
await falla("select public.issue_production_material($1,$2,$3,$4,null,1,'intento ajeno',$5)",
  [empresa, vieja, s1, deposito, randomUUID()], 'la ajena no puede entregarse lo reservado', 'Stock');
await mover(s1, 3);
espera(await reserva(vieja, s1) === 3, 'el sobrante va por fecha a la ajena');
await entregar(raiz, s1, 4);
espera(await reserva(raiz, s1) === 6, 'tras entregar parte, conserva el resto');
espera(await reserva(vieja, s1) === 3, 'la ajena mantiene solo el sobrante');
const antesCompleto = await foto();
await dueno();
await db.query('select private.rebalance_production_reservations($1)', [empresa]);
espera(antesCompleto === await foto(), 'el recálculo completo coincide');

// Etapa que rinde menos: la principal reserva lo obtenido y completa con stock libre si hay.
await entregar(de('SE3').id, mp1, 10);
await terminar(de('SE3').id, 7, 'rindió menos de lo previsto');
espera(await reserva(raiz, s3) === 7, 'rinde menos: reserva lo obtenido');

/* ---------- La principal puede terminarse con etapas pendientes ---------- */
await mover(s2, 10);
espera(await reserva(raiz, s2) === 10, 'toma stock comprado o previo');

/* ---------- Cancelación en cascada ---------- */
await mover(mp2, 500);
const raiz2 = await familia(final, 2);
const f2 = await etapas(raiz2);
await entregar(de('SE4', f2).id, mp1, 1);
await entregar(raiz2, mp2, 0.5, deposito);
const CANCELAR = 'select public.produccion_cancelar_orden_con_etapas($1,$2,$3)';
await falla(CANCELAR, [empresa, raiz2, 'se canceló el pedido'], 'con material entregado no cancela', 'Devolvé');
espera((await etapas(raiz2)).every((o) => o.estado !== 'cancelada'), 'no canceló ninguna etapa');
const evento = await valor('select id from public.produccion_ordenes_eventos where orden_id=$1', [raiz2]);
await bien("select public.return_production_material($1,$2,$3,0.5,'devolución de prueba',$4)",
  [empresa, raiz2, evento, randomUUID()], 'devolver');
const resultado = await bien(CANCELAR, [empresa, raiz2, 'se canceló el pedido'], 'cancelar con etapas');
const despues = await etapas(raiz2);
espera(resultado?.cancelled === 5, `cancela 5 etapas (canceló ${resultado?.cancelled})`);
espera(resultado?.active?.length === 1 && Number(resultado.active[0]) === Number(de('SE4', f2).numero), 'informa la etapa que sigue activa');
espera(de('SE6', despues).estado === 'cancelada', 'cancela también las etapas de más abajo');
espera(de('SE4', despues).estado === 'en_proceso', 'la etapa con material sigue activa');

/* ---------- Retirar ---------- */
const vistaPrevia = (id) => bien("select public.cleanup_preview($1,'ordenes',$2)", [empresa, id], 'retirar');
espera((await vistaPrevia(raiz))?.action === 'blocked', 'con etapas vigentes no se retira');
espera((await vistaPrevia(raiz2))?.action === 'blocked', 'con una etapa activa no se retira');
const raiz3 = await familia(final, 1);
await bien(CANCELAR, [empresa, raiz3, 'prueba de retiro'], 'cancelar familia');
espera((await vistaPrevia(raiz3))?.action === 'archive', 'cancelada con etapas: se archiva');
const hojaCancelada = (await etapas(raiz3)).find((o) => o.producto === 'SE6');
espera((await vistaPrevia(hojaCancelada.id))?.action === 'delete', 'etapa sin uso: se puede eliminar');
await bien("select public.cleanup_record($1,'ordenes',$2,'delete')", [empresa, hojaCancelada.id], 'eliminar etapa');
await bien("select public.cleanup_record($1,'ordenes',$2,'archive')", [empresa, raiz3], 'archivar principal');

/* ---------- La madre no deja sin material a sus etapas ---------- */
const escaso = await item('ESC', 'materia_prima');
const medio = await item('SE-ESC', 'semielaborado');
const remate = await item('PT-ESC', 'producto_terminado');
await formula(medio, [{ component_id: escaso, quantity: 1 }]);
await formula(remate, [{ component_id: escaso, quantity: 1 }, { component_id: medio, quantity: 1 }]);
await mover(escaso, 10);
const raizEsc = await familia(remate, 10, '2045-01-01');
const etapaEsc = (await etapas(raizEsc))[0];
espera(await reserva(etapaEsc.id, escaso) === 10, `la etapa reserva primero (${await reserva(etapaEsc.id, escaso)})`);
espera(await reserva(raizEsc, escaso) === 0, 'la madre no le quita material a su etapa');
await entregar(etapaEsc.id, escaso, 10);

/* ---------- Con lotes, la madre solo tiene prioridad sobre el lote de su etapa ---------- */
const conLote = await item('SE-LOT', 'semielaborado', { seguir_lotes: 'true' });
const armado = await item('PT-LOT', 'producto_terminado');
const rival = await item('PT-RIV', 'producto_terminado');
await formula(conLote, [{ component_id: mp1, quantity: 1 }]);
await formula(armado, [{ component_id: conLote, quantity: 5 }]);
await formula(rival, [{ component_id: conLote, quantity: 5 }]);
await mover(conLote, 5, deposito, 'COMPRADO', '2099-01-01');
const ordenRival = await orden(rival, 1, '2030-01-01');
const raizLot = await familia(armado, 1, '2040-01-01');
const etapaLot = (await etapas(raizLot))[0];
espera(await reserva(ordenRival, conLote) === 5, 'la orden anterior tiene el lote comprado');
await entregar(etapaLot.id, mp1, 5);
await bien("select public.finish_production_job($1,$2,5,'VENCE-YA','2020-01-01','',$3)",
  [empresa, etapaLot.id, randomUUID()], 'terminar con lote vencido');
espera(await reserva(ordenRival, conLote) === 5, 'un lote que no sirve no desplaza a la orden anterior');
espera(await reserva(raizLot, conLote) === 0, 'la madre espera');

/* ---------- Cancelar las etapas de una orden ya cerrada ---------- */
const raizCerrada = await familia(final, 1);
await bien('select public.cancel_production_job($1,$2,$3)', [empresa, raizCerrada, 'cancelada sin sus etapas'], 'cancelar solo la madre');
const huerfanas = await bien(CANCELAR, [empresa, raizCerrada, 'limpiar etapas en cola'], 'cancelar etapas de una cerrada');
espera(huerfanas?.cancelled === 6, `cancela las 6 etapas (${huerfanas?.cancelled})`);
await falla(CANCELAR, [empresa, raizCerrada, 'no'], 'exige motivo', 'motivo');

/* ---------- Todo o nada ---------- */
const cuantas = async () => (await ordenes()).length;
const muchas = await item('PT-M', 'producto_terminado');
const lineasMuchas = [];
for (let n = 1; n <= 50; n += 1) {
  const s = await item(`MU${n}`, 'semielaborado');
  await formula(s, [{ component_id: mp1, quantity: 1 }]);
  lineasMuchas.push({ component_id: s, quantity: 1 });
}
await formula(muchas, lineasMuchas);
let total = await cuantas();
await falla(CON_ETAPAS, argumentos(muchas, 1, randomUUID(), null), 'más de 50 órdenes', '50');
espera(await cuantas() === total, 'más de 50: no crea nada');
await bien(SIMPLE, argumentos(muchas, 1, randomUUID(), null), 'sin etapas sí se puede');
await formula(muchas, lineasMuchas.slice(0, 49));
await bien(CON_ETAPAS, argumentos(muchas, 1, randomUUID(), null), '50 órdenes justas');

await dueno();
await db.query('update public.produccion_formulas set archivado=true where empresa_id=$1 and producto_id=$2', [empresa, s6]);
await como(jefa);
total = await cuantas();
await falla(CON_ETAPAS, argumentos(final, 1, randomUUID(), null), 'fórmula archivada', 'SE6');
espera(await cuantas() === total, 'fórmula archivada: no crea nada');
await dueno();
await db.exec('alter table public.produccion_formulas disable trigger guard_archived_formula_edit');
await db.query('update public.produccion_formulas set archivado=false where empresa_id=$1 and producto_id=$2', [empresa, s6]);
await db.exec('alter table public.produccion_formulas enable trigger guard_archived_formula_edit');
await db.query('insert into public.produccion_formulas_lineas(empresa_id,producto_id,componente_id,cantidad) values ($1,$2,$3,1)', [empresa, s6, s2]);
await como(jefa);
await falla(CON_ETAPAS, argumentos(final, 1, randomUUID(), null), 'ciclo en la fórmula', 'ciclo');
await dueno();
await db.query('delete from public.produccion_formulas_lineas where empresa_id=$1 and producto_id=$2 and componente_id=$3', [empresa, s6, s2]);
await como(jefa);
espera(await cuantas() === total, 'ciclo: no crea nada');

/* ---------- Permisos y aislamiento ---------- */
async function conRol(usuario, codigo, permisos) {
  await como(jefa);
  const lista = Object.entries(permisos).flatMap(([resource, acciones]) => acciones.map((action) => ({ resource, action })));
  const rol = await bien('select public.create_company_role($1,$2,$3,$4::jsonb)', [empresa, codigo, codigo, J(lista)], `rol ${codigo}`);
  await dueno();
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [empresa, usuario, rol]);
}
await conRol(operario, 'planta', { inicio: ['ver'], items: ['ver'], stock_saldos: ['ver'], produccion_ordenes: ['ver', 'editar'] });
await conRol(deposito_, 'remitos', { inicio: ['ver'], items: ['ver'], stock_saldos: ['ver'], stock_remitos: ['ver'] });
await como(operario);
await falla(CON_ETAPAS, argumentos(final, 1, randomUUID(), null), 'el operario no crea', '42501');
await falla('select public.produccion_previsualizar_etapas($1,$2,1)', [empresa, final], 'el operario no previsualiza', '42501');
await falla(CANCELAR, [empresa, raiz, 'intento del operario'], 'el operario no cancela', '42501');
const lista = await bien('select public.list_production_jobs($1)', [empresa], 'lista del operario');
espera(!J(lista).includes('"unit_cost": ') && !/"unit_cost":\s*\d/.test(J(lista)), 'lista del operario sin costos');
espera(lista?.some((o) => o.parent_id === raiz && o.root_id === raiz && o.level === 1 && o.parent_number === Number(raizFila.numero)), 'la lista trae el vínculo');
await como(ajena);
await falla(CON_ETAPAS, argumentos(final, 1, randomUUID(), null), 'otra empresa no crea acá', '42501');
await falla(CON_ETAPAS, argumentos(final, 1, randomUUID(), null, otra), 'producto de otra empresa', null);
await falla('select public.produccion_previsualizar_etapas($1,$2,1)', [empresa, final], 'otra empresa no previsualiza', '42501');
await falla(CANCELAR, [otra, raiz, 'intento cruzado'], 'no cancela órdenes ajenas', null);
espera((await valor('select public.list_production_jobs($1)', [empresa])).length === 0, 'otra empresa no ve órdenes');
await dueno();
for (const firma of ['produccion_previsualizar_etapas(uuid,uuid,numeric)', 'produccion_cancelar_orden_con_etapas(uuid,uuid,text)', 'empresa_logo_documentos(uuid)']) {
  espera(await valor(`select has_function_privilege('anon','public.${firma}','execute')`) === false, `anónimo sin ${firma}`);
}
await falla(`update public.produccion_ordenes set orden_madre_id=$2, orden_raiz_id=$2, nivel=1
  where id=(select id from public.produccion_ordenes where empresa_id=$1 limit 1)`, [empresa, randomUUID()], 'vínculo inexistente', '23503');

/* ---------- Logo para documentos ---------- */
const logoPerfil = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const logoHoja = 'data:image/png;base64,iVBORw0KGgoAAAAOSUhEUg==';
await como(deposito_);
espera(await bien('select public.empresa_logo_documentos($1)', [empresa], 'logo vacío') === '', 'sin logo devuelve vacío');
await dueno();
await db.query('insert into public.empresas_perfil(empresa_id,logo) values ($1,$2)', [empresa, logoPerfil]);
await como(deposito_);
espera(await valor('select public.empresa_logo_documentos($1)', [empresa]) === logoPerfil, 'usa el logo de la empresa si no hay otro');
await como(jefa);
await bien("select public.save_production_document_settings($1,$2,'OP','01','[]'::jsonb)", [empresa, logoHoja], 'guardar logo');
await como(deposito_);
espera(await valor('select public.empresa_logo_documentos($1)', [empresa]) === logoHoja, 'quien solo hace remitos ve el logo');
await como(ajena);
await falla('select public.empresa_logo_documentos($1)', [empresa], 'otra empresa no lee el logo', '42501');

/* ---------- Familias completas en la lista ---------- */
await como(jefa);
const chico = await item('PT-C', 'producto_terminado');
await formula(chico, [{ component_id: s3, quantity: 1 }, { component_id: s4, quantity: 1 }, { component_id: s5, quantity: 1 }]);
for (let n = 0; n < 80; n += 1) await familia(chico, 1);
const completa = await valor('select public.list_production_jobs($1)', [empresa]);
const porFamilia = new Map();
for (const o of completa) porFamilia.set(o.root_id ?? o.id, (porFamilia.get(o.root_id ?? o.id) ?? 0) + 1);
await dueno();
const reales = new Map((await filas(`select coalesce(orden_raiz_id,id) f, count(*) n from public.produccion_ordenes
  where empresa_id=$1 and not archivado group by 1`, [empresa])).map((r) => [r.f, Number(r.n)]));
espera([...porFamilia].every(([f, n]) => reales.get(f) === n), 'ninguna familia llega cortada');
espera(porFamilia.size <= 70 && completa.length <= 300, `lista acotada (${porFamilia.size} familias, ${completa.length} órdenes)`);

/* ---------- Volumen ---------- */
await como(jefa);
const grandes = [];
for (let n = 1; n <= 190; n += 1) grandes.push(await item(`G${n}`, 'materia_prima'));
for (const id of grandes) await mover(id, 100);
const etapasGrandes = [];
for (let n = 1; n <= 30; n += 1) {
  const s = await item(`GS${n}`, 'semielaborado');
  await formula(s, grandes.slice(n, n + 8).map((component_id) => ({ component_id, quantity: 1 })));
  etapasGrandes.push(s);
}
const gigante = await item('PT-G', 'producto_terminado');
await formula(gigante, [...grandes, ...etapasGrandes].map((component_id) => ({ component_id, quantity: 1 })));
// La base en memoria no actualiza estadísticas sola: se renuevan para medir de forma comparable.
await db.exec('reset role; analyze; discard plans');
await como(jefa);
let inicio = performance.now();
const raizGrande = await familia(gigante, 1);
const tiempoCrear = Math.round(performance.now() - inicio);
espera((await etapas(raizGrande)).length === 30, '30 etapas con 220 componentes');
await como(jefa);
inicio = performance.now();
await bien(CANCELAR, [empresa, raizGrande, 'prueba de volumen'], 'cancelar 31 órdenes');
const tiempoCancelar = Math.round(performance.now() - inicio);

/* ---------- Deshacer y volver a aplicar ---------- */
await dueno();
for (const nombre of ['012_empresas_logo_documentos.sql', '011_produccion_ordenes_por_etapas.sql']) {
  await db.exec(leerCambio(`deshacer/${nombre}`));
}
espera(await valor(`select count(*)::int from information_schema.columns
  where table_name='produccion_ordenes' and column_name in ('orden_madre_id','orden_raiz_id','nivel')`) === 0, 'deshacer quita las columnas');
for (const nombre of ['011_produccion_ordenes_por_etapas.sql', '012_empresas_logo_documentos.sql']) {
  await db.exec(leerCambio(nombre));
  const control = await filas(leerCambio(`comprobaciones/${nombre}`));
  espera(control.length > 0 && control.every((r) => r.correcto === true),
    `comprobación ${nombre}: ${control.filter((r) => r.correcto !== true).map((r) => r.control).join(', ')}`);
}

console.log(`crear 31 órdenes: ${tiempoCrear} ms; cancelarlas: ${tiempoCancelar} ms (base local)`);
console.log(`comprobaciones correctas ${ok}, con falla ${fallas.length}`);
console.log(fallas.join('\n'));
await db.close();
process.exit(fallas.length ? 1 : 0);
