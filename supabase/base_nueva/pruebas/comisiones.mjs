// Comisiones (027), en la base local: el ejemplo del PDF, porcentajes por persona, lista y fecha, cobros en partes, devoluciones,
// cobro anulado después de liquidar, gerentes y participaciones, liquidar y pagar una sola vez, permisos y una tanda al azar.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '027_ventas_comisiones.sql';
const db = await crearBase({ mostrar: false });
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');
const NOMBRES = ['jefa', 'ana', 'beto', 'gerente', 'socio', 'liquidador', 'configurador', 'mirona', 'ajena'];
const usuarios = Object.fromEntries(NOMBRES.map((n) => [n, randomUUID()]));
for (const [nombre, id] of Object.entries(usuarios)) {
  await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${nombre}@ejemplo.test`]);
}

let ok = 0;
const fallas = [];
const J = JSON.stringify;
const como = (quien) => db.exec(`reset role; set request.jwt.claim.sub = '${usuarios[quien]}'; set role authenticated;`);
const dueno = () => db.exec('reset role');
const filas = async (sql, p = []) => (await db.query(sql, p)).rows;
const valor = async (sql, p = []) => Object.values((await filas(sql, p))[0] ?? {})[0];
const espera = (condicion, texto) => { if (condicion) ok += 1; else fallas.push(texto); };
const igual = (real, esperado, texto) => espera(J(real) === J(esperado), `${texto}: dio ${J(real)}, se esperaba ${J(esperado)}`);
async function falla(sql, p, texto, patron = '42501') {
  try { await valor(sql, p); fallas.push(`${texto}: se permitió`); } catch (error) {
    if (!`${error.code} ${error.message}`.includes(patron)) fallas.push(`${texto}: ${error.code} ${error.message}`); else ok += 1;
  }
}
async function interno(leerDatos) {
  const id = await valor(`select current_setting('request.jwt.claim.sub')`);
  await dueno();
  try { return await leerDatos(); } finally { await db.exec(`set request.jwt.claim.sub = '${id}'; set role authenticated;`); }
}
const enNombreDe = async (quien, hacer) => { await como(quien); try { return await hacer(); } finally { await como('jefa'); } };

// ---------- Empresa, roles, listas y productos ----------
await como('ajena');
const Z = await valor("select public.create_company('Empresa ajena')");
await como('jefa');
const E = await valor("select public.create_company('Empresa A')");
const modulos = (extra = {}) => J({ stock: true, produccion: true, compras: true, ventas: true, finanzas: true, reportes: true, facturacion: false, ...extra });
await interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos()]));
async function rol(quien, lista) {
  await como('jefa');
  const permisos = Object.entries(lista).flatMap(([resource, a]) => a.split(' ').map((action) => ({ resource, action })));
  const id = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, `Rol ${quien}`, `rol_${quien}`, J(permisos)]);
  await interno(() => db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios[quien], id]));
}
const VENDEDOR = { inicio: 'ver', ventas_pedidos: 'ver crear', ventas_clientes: 'ver crear editar', ventas_precios: 'ver', items: 'ver', stock_saldos: 'ver', ventas_comisiones: 'ver' };
await rol('ana', VENDEDOR);
await rol('beto', VENDEDOR);
await rol('gerente', { ...VENDEDOR, ventas_de_todos: 'ver' });
await rol('socio', { inicio: 'ver', ventas_comisiones: 'ver' });
await rol('liquidador', { inicio: 'ver', ventas_comisiones: 'ver gestionar' });
await rol('configurador', { inicio: 'ver', ventas_comisiones: 'ver editar' });
await rol('mirona', { inicio: 'ver', ventas_pedidos: 'ver', ventas_de_todos: 'ver' });
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
const D = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [E]);
const lista = (nombre, porDefecto = false) => valor(`select public.save_price_list($1,null,$2,'ARS',null,null,$3,null,0,0,'',false)`, [E, nombre, porDefecto]);
const PUBLICO = await lista('Público', true);
const MINORISTA = await lista('Minorista');
const MAYORISTA = await lista('Mayorista');
const item = async (codigo, precios, iva = 21) => {
  const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({
    codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado', unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '',
    stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'true', costo_referencia_ars: '', precio_venta_ars: '', activo: 'true' })]);
  for (const [l, precio] of precios) await valor(`select public.set_price_list_item($1,$2,$3,'fijo',$4,'')`, [E, l, id, precio]);
  await interno(() => db.query(`insert into public.ventas_items_config(empresa_id,item_id,impuesto_porcentaje) values ($1,$2,$3)
    on conflict (empresa_id,item_id) do update set impuesto_porcentaje=$3`, [E, id, iva]));
  return id;
};
const A = await item('A', [[PUBLICO, 100], [MINORISTA, 100], [MAYORISTA, 80]]);
const B = await item('B', [[PUBLICO, 33.33]], 10.5);
const cliente = (nombre, extra = {}) => valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre, ...extra })]);
const caja = await valor("select public.create_treasury_account($1,'Caja','caja',100000)", [E]);
const banco = await valor("select public.create_treasury_account($1,'Banco','banco',0)", [E]);
const cPublico = await cliente('Cliente público');
const cMinorista = await cliente('Cliente minorista', { listas: [MINORISTA] });
const cMayorista = await cliente('Cliente mayorista', { listas: [MAYORISTA] });
const cDeBeto = await cliente('Cliente de Beto', { vendedor_id: usuarios.beto });
const hoy = await valor(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text`);
const dia = (n) => valor('select ($1::date + $2::int)::text', [hoy, n]);
const AYER = await dia(-1);
const vender = (c, lineas) => valor('select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,null,$6,null,null,null)', [E, c, 'venta de prueba',
  J(lineas.map(([i, q, precio]) => ({ item_id: i, warehouse_id: D, quantity: q, expected_unit_price: precio }))), randomUUID(), 'pendiente']);
const cobrar = async (c, venta, importe, extra = {}) => (await valor('select public.ventas_registrar_recibo($1,$2::jsonb,$3)', [E, J({ cliente_id: c,
  medios: [{ medio_pago: 'otro', importe }], aplicaciones: [{ venta_id: venta, importe }], a_favor: 0, ...extra }), randomUUID()])).recibo_id;
const anularRecibo = (r) => valor('select public.ventas_anular_recibo($1,$2,$3)', [E, r, 'cheque rechazado']);
const devolver = (venta, cantidad, tipo = 'devolucion', extra = {}) => valor('select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)', [E, venta, tipo, 'motivo de prueba',
  J([{ line_no: 1, quantity: cantidad, restock: false, ...extra }]), randomUUID()]);
const pedir = (c, lineas, extra = {}) => valor('select public.ventas_crear_pedido($1,$2::jsonb,$3)', [E, J({ cliente_id: c,
  lineas: lineas.map(([i, cantidad, precio]) => ({ item_id: i, cantidad, precio_esperado: precio })), ...extra }), randomUUID()]);
const entregar = async (pedido, lineas) => (await valor('select public.ventas_entregar_pedido($1,$2,$3::jsonb,$4)', [E, pedido,
  J({ lineas: lineas.map(([linea, cantidad]) => ({ linea, cantidad, deposito_id: D })) }), randomUUID()])).venta_id;
// Mueve una venta y sus recibos a otro día: la base no lo permite, así que se hace con las protecciones apagadas.
const pasarA = (venta, fecha) => interno(async () => {
  await db.exec('set session_replication_role = replica');
  await db.query(`update public.ventas set creado_en = ($2::date + time '12:00') at time zone 'America/Argentina/Buenos_Aires' where id=$1`, [venta, fecha]);
  await db.exec('set session_replication_role = origin');
});

const OPCIONES = 'select public.ventas_opciones_comisiones($1)';
const GUARDAR = 'select public.ventas_guardar_opciones_comisiones($1,$2::jsonb)';
const PERSONA = 'select public.ventas_guardar_vendedor($1,$2,$3::jsonb)';
const PORCENTAJES = 'select public.ventas_guardar_porcentajes($1,$2::jsonb)';
const CORREGIR = 'select public.ventas_corregir_comision($1,$2,$3,$4)';
const LIQUIDAR = 'select public.ventas_liquidar_comisiones($1,$2,$3::jsonb,$4)';
const ANULAR = 'select public.ventas_anular_liquidacion($1,$2,$3)';
const PAGAR = 'select public.ventas_pagar_liquidacion($1,$2,$3::jsonb,$4)';
const DESPAGAR = 'select public.ventas_anular_pago_liquidacion($1,$2,$3)';
const RESUMEN = 'select public.ventas_resumen_comisiones($1,$2,$3,$4,$5)';
const DETALLE = 'select public.ventas_detalle_comisiones($1,$2,$3,$4,$5,$6,$7)';
const DE_VENTA = 'select public.ventas_comision_de_venta($1,$2)';
const LIQUIDACIONES = 'select public.ventas_pagina_liquidaciones($1,$2,$3)';
const LIQUIDACION = 'select public.ventas_detalle_liquidacion($1,$2)';
const opciones = (extra = {}) => valor(GUARDAR, [E, J({ activas: true, momento: 'cobrado', en_presupuesto: true, dia_pago: 15, ...extra })]);
const persona = (quien, extra = {}) => valor(PERSONA, [E, usuarios[quien], J({ vende: false, gerente: false, alcance: 'equipo', incluye_propias: false, equipo: [], ...extra })]);
const regla = (porcentaje, extra = {}) => ({ papel: 'vendedor', persona_id: null, lista_id: null, porcentaje, vigente_desde: hoy, ...extra });
const porcentajes = (...r) => valor(PORCENTAJES, [E, J(r)]);
// Lo que gana cada uno por una venta: [persona, papel, comisión posible, ganada].
const partes = async (venta) => ((await valor(DE_VENTA, [E, venta]))?.partes ?? [])
  .map((p) => [Object.keys(usuarios).find((n) => usuarios[n] === p.persona_id), p.papel, p.comision, p.ganada]);
const saldo = async (quien, hasta = hoy) => (await valor(RESUMEN, [E, hasta, '', 0, 200])).filas.find((f) => f.persona_id === usuarios[quien]);
const liquidar = (quien, importe, hasta = hoy, solicitud = randomUUID()) => valor(LIQUIDAR, [E, hasta, J([{ persona_id: usuarios[quien], importe }]), solicitud]);
const controles = async (texto) => { const c = await interno(() => filas(leer(`cambios/comprobaciones/${CAMBIO}`)));
  espera(c.length === 7 && c.every((x) => x.correcto === true), `${texto}: ${J(c.filter((x) => x.correcto !== true))}`); };
await controles('comprobación 027');

// ---------- Apagado ----------
const antes = await enNombreDe('ana', () => vender(cPublico, [[A, 1, 100]]));
igual(await valor(DE_VENTA, [E, antes]), null, 'con comisiones apagadas una venta no genera nada');
igual((await valor(OPCIONES, [E])).activas, false, 'empieza apagado');

// ---------- Configuración ----------
await opciones();
await persona('ana', { vende: true });
await persona('beto', { vende: true });
await persona('gerente', { vende: true, gerente: true, equipo: [usuarios.ana, usuarios.beto] });
await persona('socio', { gerente: true, alcance: 'empresa' });
igual(await porcentajes(regla(4), regla(3, { lista_id: MAYORISTA }), regla(5, { lista_id: MINORISTA }), regla(8, { lista_id: PUBLICO }),
  regla(1, { papel: 'gerente', persona_id: usuarios.gerente }), regla(0.5, { papel: 'gerente', persona_id: usuarios.socio })), 6, 'guarda seis porcentajes');
igual(await porcentajes(regla(4), regla(5, { lista_id: MINORISTA })), 0, 'repetir lo mismo no agrega nada');
igual((await valor(OPCIONES, [E])).porcentajes.length, 6, 'se leen los que rigen');
igual(await valor(DE_VENTA, [E, antes]), null, 'encender no inventa comisión para ventas anteriores');
await falla(PORCENTAJES, [E, J([regla(4, { vigente_desde: AYER })])], 'un porcentaje con fecha pasada', 'rige desde hoy');
await falla(PORCENTAJES, [E, J([regla(100.5)])], 'más de cien', 'de 0 a 100');
await falla(PORCENTAJES, [E, J([regla(1.234)])], 'tres decimales', 'de 0 a 100');
await falla(PORCENTAJES, [E, J([regla(1, { persona_id: usuarios.ajena })])], 'persona de otra empresa', 'Primero cargá');
await falla(PORCENTAJES, [E, J([regla(1, { papel: 'gerente' })])], 'gerente sin persona', 'Revisá a quién');
await falla(PERSONA, [E, usuarios.ajena, J({ vende: true, gerente: false, alcance: 'equipo', incluye_propias: false, equipo: [] })], 'vendedor de otra empresa', 'no es un usuario activo');
await falla(PERSONA, [E, usuarios.gerente, J({ vende: true, gerente: true, alcance: 'equipo', incluye_propias: false, equipo: [usuarios.gerente] })], 'equipo consigo mismo', 'su propio equipo');
await falla(PERSONA, [E, usuarios.gerente, J({ vende: true, gerente: true, alcance: 'equipo', incluye_propias: false, equipo: [usuarios.ajena] })], 'equipo con alguien de afuera', 'no es de la empresa');
await falla(GUARDAR, [E, J({ activas: true, momento: 'cobrado', en_presupuesto: true, dia_pago: 31 })], 'día 31', 'del 1 al 28');

// ---------- El ejemplo del PDF: $ 1.000.000 con lista Minorista ----------
const grande = await enNombreDe('ana', () => vender(cMinorista, [[A, 10000, 100]]));
igual(await partes(grande), [['ana', 'vendedor', 50000, 0], ['gerente', 'gerente', 10000, 0], ['socio', 'participacion', 5000, 0]], 'recién vendida: se sabe cuánto puede dar, pero no se ganó');
await cobrar(cMinorista, grande, 500000);
igual(await partes(grande), [['ana', 'vendedor', 50000, 25000], ['gerente', 'gerente', 10000, 5000], ['socio', 'participacion', 5000, 2500]], 'paga la mitad');
const segundo = await cobrar(cMinorista, grande, 500000);
igual(await partes(grande), [['ana', 'vendedor', 50000, 50000], ['gerente', 'gerente', 10000, 10000], ['socio', 'participacion', 5000, 5000]], 'paga el resto');

// ---------- Liquidar, y un cobro que se anula después ----------
const s1 = randomUUID();
await falla(LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.ana, importe: 49999 }]), randomUUID()], 'el importe no es el que se revisó', 'cambió desde');
const l1 = (await liquidar('ana', 50000, hoy, s1))[0];
igual(await liquidar('ana', 50000, hoy, s1), [l1], 'un doble clic devuelve la misma liquidación');
await falla(LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.ana, importe: 1 }]), s1], 'la misma solicitud con otro importe', 'otros datos');
await falla(LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.ana, importe: 50000 }, { persona_id: usuarios.gerente, importe: 10000 }]), s1], 'la misma solicitud con más personas', 'otros datos');
await falla(LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.ana, importe: 50000 }]), randomUUID()], 'liquidar dos veces lo mismo', 'No hay comisiones');
await falla(LIQUIDAR, [E, AYER, J([{ persona_id: usuarios.ana, importe: 1 }]), randomUUID()], 'una fecha anterior a la última', 'ya se le liquidó');
await falla(LIQUIDAR, [E, await dia(1), J([{ persona_id: usuarios.ana, importe: 1 }]), randomUUID()], 'una fecha futura', 'Elegí hasta');
igual((await valor(LIQUIDACION, [E, l1.liquidacion_id])).lineas.map((l) => [l.base, l.porcentaje, l.importe]), [[1000000, 5, 50000]], 'el detalle guarda base, porcentaje e importe');
espera((await valor(LIQUIDACION, [E, l1.liquidacion_id])).pagar_desde?.endsWith('-15'), 'recuerda desde qué día se paga');
await anularRecibo(segundo);
igual([(await saldo('ana')).ganada, (await saldo('ana')).por_liquidar], [25000, -25000], 'el cobro anulado después de liquidar queda en contra');
await falla(LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.ana, importe: -25000 }]), randomUUID()], 'un saldo en contra no se liquida solo', 'No hay comisiones');
igual((await saldo('gerente')).por_liquidar, 5000, 'al gerente, que no había liquidado, le queda la mitad');
const otra = await enNombreDe('ana', () => vender(cPublico, [[A, 5000, 100]]));
await cobrar(cPublico, otra, 500000);
igual((await saldo('ana')).por_liquidar, 15000, 'la venta siguiente ($ 40.000) descuenta lo que estaba en contra');
const l2 = (await liquidar('ana', 15000))[0];
igual((await valor(LIQUIDACION, [E, l2.liquidacion_id])).lineas.map((l) => [l.base, l.importe]), [[-500000, -25000], [500000, 40000]], 'el detalle muestra el descuento');
await controles('después de descontar');

// ---------- Pagar una sola vez, con caja ----------
const pago = (extra = {}) => J({ medio_pago: 'efectivo', cuenta_id: caja, fecha: hoy, nota: '', ...extra });
const enCaja = async () => Number((await filas('select balance from public.treasury_balances($1) where name=$2', [E, 'Caja']))[0].balance);
const inicial = await enCaja();
const s2 = randomUUID();
const p1 = await valor(PAGAR, [E, l1.liquidacion_id, pago(), s2]);
igual(await valor(PAGAR, [E, l1.liquidacion_id, pago(), s2]), p1, 'un doble clic devuelve el mismo pago');
await falla(PAGAR, [E, l1.liquidacion_id, pago(), randomUUID()], 'pagar dos veces', 'ya está pagada');
igual(inicial - await enCaja(), 50000, 'sale de la caja una sola vez');
await falla(PAGAR, [E, l2.liquidacion_id, pago({ cuenta_id: banco }), randomUUID()], 'efectivo desde un banco', 'compatible');
await falla(PAGAR, [E, l2.liquidacion_id, pago({ cuenta_id: null }), randomUUID()], 'con Finanzas, sin cuenta', 'de qué cuenta');
await falla(PAGAR, [E, l2.liquidacion_id, pago({ fecha: await dia(1) }), randomUUID()], 'pago con fecha futura', 'Revisá la fecha');
await falla(ANULAR, [E, l1.liquidacion_id, 'motivo de prueba'], 'anular una liquidación pagada', 'anulá primero el pago');
await valor(DESPAGAR, [E, l1.liquidacion_id, 'pago cargado por error']);
igual(await enCaja(), inicial, 'anular el pago devuelve el dinero a la caja');
await falla(DESPAGAR, [E, l1.liquidacion_id, 'pago cargado por error'], 'anular dos veces el pago', 'no tiene un pago');
await valor(PAGAR, [E, l1.liquidacion_id, pago({ medio_pago: 'transferencia', cuenta_id: banco }), randomUUID()]);
igual((await valor(LIQUIDACION, [E, l1.liquidacion_id])).pagos.map((x) => [x.cuenta, x.anulado_en !== null]), [['Caja', true], ['Banco', false]], 'quedan los dos pagos en la historia');
await valor(ANULAR, [E, l2.liquidacion_id, 'motivo de prueba']);
igual((await saldo('ana')).por_liquidar, 15000, 'anular la liquidación la devuelve entera a «por liquidar»');
await falla(PAGAR, [E, l2.liquidacion_id, pago(), randomUUID()], 'pagar una anulada', 'está anulada');
await falla(ANULAR, [E, l2.liquidacion_id, 'motivo de prueba'], 'anular dos veces', 'ya fue anulada');
await liquidar('ana', 15000);
igual((await valor(LIQUIDACIONES, [E, usuarios.ana, 'todas'])).filas.map((f) => [f.importe, f.estado]), [[15000, 'sin_pagar'], [15000, 'anulada'], [50000, 'pagada']], 'la lista muestra primero lo que falta pagar');
await controles('después de pagar');

// ---------- Cambiar un porcentaje no toca lo anterior ----------
const vieja = await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]]));
await porcentajes(regla(10, { lista_id: PUBLICO }));
const nueva = await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]]));
igual([(await partes(vieja))[0][2], (await partes(nueva))[0][2]], [80, 100], 'la venta anterior conserva el 8 % y la nueva lleva 10 %');
await porcentajes(regla(20, { lista_id: PUBLICO, vigente_desde: await dia(5) }));
igual((await partes(await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]]))))[0][2], 100, 'uno programado todavía no rige');
igual((await valor(OPCIONES, [E])).programados.map((p) => p.porcentaje), [20], 'y se ve como programado');
await porcentajes(regla(2, { persona_id: usuarios.beto }));
igual((await partes(await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]]))))[0][2], 20, 'el propio de la persona gana al de la lista');
await porcentajes(regla(6, { persona_id: usuarios.beto, lista_id: PUBLICO }));
igual((await partes(await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]]))))[0][2], 60, 'persona y lista gana a todos');
await porcentajes(regla(0, { persona_id: usuarios.beto, lista_id: PUBLICO }));
igual((await partes(await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]])))).map((p) => p[0]), ['gerente', 'socio'], 'cero es cero: no busca otro porcentaje');
await porcentajes(regla(null, { persona_id: usuarios.beto, lista_id: PUBLICO }), regla(null, { persona_id: usuarios.beto }));
igual((await partes(await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]]))))[0][2], 100, 'al quitarlos vuelve el de la lista');

// ---------- Gerente que también vende, y prender o apagar ----------
const propia = () => enNombreDe('gerente', () => vender(cPublico, [[A, 10, 100]]));
igual((await partes(await propia())).map((p) => p.slice(0, 3)), [['gerente', 'vendedor', 100], ['socio', 'participacion', 5]], 'lo que vende el gerente no le suma dos veces');
await persona('gerente', { vende: true, gerente: true, incluye_propias: true, equipo: [usuarios.ana] });
igual((await partes(await propia())).map((p) => p.slice(0, 3)), [['gerente', 'vendedor', 100], ['gerente', 'gerente', 10], ['socio', 'participacion', 5]], 'si la empresa lo elige, cobra por los dos papeles');
igual((await partes(await enNombreDe('beto', () => vender(cPublico, [[A, 10, 100]])))).map((p) => p[0]), ['beto', 'socio'], 'quien salió del equipo ya no le suma');
await persona('gerente', { vende: true, gerente: false, equipo: [usuarios.ana, usuarios.beto] });
igual((await partes(await enNombreDe('ana', () => vender(cPublico, [[A, 10, 100]])))).map((p) => p[0]), ['ana', 'socio'], 'gerente apagado: las ventas nuevas no le suman');
igual((await saldo('gerente')).por_liquidar, 5000 + 5000, 'pero conserva lo que ya había ganado');
await persona('gerente', { vende: true, gerente: true, equipo: [usuarios.ana, usuarios.beto] });

// ---------- De quién es la venta ----------
const deLaJefa = await vender(cDeBeto, [[A, 1, 100]]);
igual((await partes(deLaJefa))[0].slice(0, 2), ['beto', 'vendedor'], 'si la carga la administración, es del vendedor del cliente');
const sinNadie = await vender(cPublico, [[A, 1, 100]]);
igual((await partes(sinNadie)).map((p) => p[0]), ['socio'], 'sin vendedor solo cobra quien participa de todo');
igual((await valor(RESUMEN, [E, hoy, '', 0, 50])).sin_vendedor, 1, 'y queda avisada como venta sin vendedor');
await valor(CORREGIR, [E, sinNadie, usuarios.ana, 'la vendió Ana por teléfono']);
igual((await partes(sinNadie)).map((p) => p.slice(0, 3)), [['ana', 'vendedor', 10], ['gerente', 'gerente', 1], ['socio', 'participacion', 0.5]], 'se le asigna a Ana, con su gerente');
await falla(CORREGIR, [E, sinNadie, usuarios.ana, 'motivo de prueba'], 'corregir a lo mismo', 'ya figura así');
await falla(CORREGIR, [E, sinNadie, usuarios.socio, 'motivo de prueba'], 'a quien no vende', 'no está cargada');
await falla(CORREGIR, [Z, sinNadie, usuarios.ana, 'motivo de prueba'], 'desde otra empresa');
await cobrar(cPublico, sinNadie, 100);
const betoAntes = (await saldo('beto')).por_liquidar;
const lAna = (await liquidar('ana', 10))[0];
await valor(CORREGIR, [E, sinNadie, usuarios.beto, 'era de Beto']);
igual([(await saldo('ana')).por_liquidar, (await saldo('beto')).por_liquidar - betoAntes], [-10, 10], 'ya liquidada y corregida: a Ana se le descuenta y a Beto se le suma');
igual((await valor(DE_VENTA, [E, sinNadie])).correcciones.length, 2, 'cada corrección queda guardada');
await valor(ANULAR, [E, lAna.liquidacion_id, 'era de Beto']);
igual((await saldo('ana')).por_liquidar, 0, 'anulada la liquidación, Ana queda en cero');

// ---------- Listas mezcladas, IVA, devolución y Presupuesto ----------
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ iva_sin_marca: true })]);
const cMixto = await cliente('Cliente con dos listas', { listas: [MAYORISTA] });
const mixta = await enNombreDe('ana', () => vender(cMixto, [[A, 10, 80], [B, 3, 33.33]]));
const listasUsadas = await interno(() => valor('select count(distinct lista_precio_id)::int from public.ventas_lineas where venta_id=$1', [mixta]));
igual(listasUsadas, 2, 'la venta usa dos listas');
igual((await partes(mixta))[0], ['ana', 'vendedor', 34, 0], 'cada producto con el porcentaje de su lista: 3 % de 800 más 10 % de 99,99');
const totalMixta = Number(await interno(() => valor('select total_a_cobrar from public.ventas where id=$1', [mixta])));
espera(totalMixta > 1070, `se cobra con IVA: ${totalMixta}`);
await cobrar(cMixto, mixta, totalMixta);
igual((await partes(mixta))[0][3], 34, 'cobrada entera con IVA, la comisión es sobre el neto');
const renglonA = await interno(() => valor('select linea from public.ventas_lineas where venta_id=$1 and item_id=$2', [mixta, A]));
await devolver(mixta, 5, 'devolucion', { line_no: renglonA });
igual((await partes(mixta))[0].slice(2), [22, 22], 'devolver la mitad del primer producto quita su comisión');
await devolver(mixta, 5, 'devolucion', { line_no: renglonA });
igual((await partes(mixta))[0].slice(2), [10, 10], 'devolverlo todo deja solo la del otro');
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ iva_sin_marca: false })]);

await interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos({ facturacion: true })]));
const pedidoAna = await enNombreDe('ana', () => pedir(cPublico, [[A, 3, 100]], { marca: 'presupuesto' }));
const e1 = await entregar(pedidoAna, [[1, 1]]);
igual((await partes(e1)).map((p) => p.slice(0, 3)), [['ana', 'vendedor', 10], ['gerente', 'gerente', 1], ['socio', 'participacion', 0.5]], 'la entrega de un pedido es del vendedor del pedido, aunque la despache otro');
await opciones({ en_presupuesto: false });
igual(await valor(DE_VENTA, [E, await entregar(pedidoAna, [[1, 1]])]), null, 'si la empresa lo elige, un Presupuesto no da comisión');
await opciones({ momento: 'vendido' });
const alVender = await entregar(pedidoAna, [[1, 1]]);
igual((await partes(alVender))[0], ['ana', 'vendedor', 10, 10], 'modo «al vender»: se gana sin esperar el cobro');
igual((await partes(e1))[0], ['ana', 'vendedor', 10, 0], 'y las anteriores siguen esperando el cobro');
await devolver(alVender, 1, 'anulacion', { reorder: false });
igual((await partes(alVender))[0], ['ana', 'vendedor', 0, 0], 'una venta anulada no da nada');
await opciones();
await interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos()]));

// ---------- Por fecha ----------
const deAntes = await enNombreDe('ana', () => vender(cPublico, [[A, 1, 100]]));
await pasarA(deAntes, await dia(-40));
await cobrar(cPublico, deAntes, 60, { fecha: await dia(-35) });
await cobrar(cPublico, deAntes, 40, { fecha: await dia(-5) });
const enFecha = async (n) => (await valor(DETALLE, [E, usuarios.ana, await dia(n), 'todas', '', 0, 200])).filas.find((f) => f.venta_id === deAntes)?.ganada;
igual([await enFecha(-41), await enFecha(-38), await enFecha(-30), await enFecha(0)], [undefined, 0, 6, 10], 'cada período toma los cobros hasta su último día');

// ---------- Permisos ----------
await enNombreDe('ana', async () => {
  const r = await valor(RESUMEN, [E, hoy, '', 0, 50]);
  igual(r.filas.map((f) => f.persona_id), [usuarios.ana], 'Ana ve solo lo suyo');
  igual((await partes(grande)).map((p) => p[0]), ['ana'], 'y solo su renglón de una venta');
  igual((await valor(DE_VENTA, [E, grande])).correcciones, undefined, 'sin las correcciones');
  igual(await valor(DE_VENTA, [E, vieja]), null, 'no ve la comisión de una venta de Beto');
  await falla(DETALLE, [E, usuarios.beto, hoy, 'todas', '', 0, 50], 'Ana mira a Beto');
  igual((await valor(LIQUIDACION, [E, l1.liquidacion_id])).importe, 50000, 've su liquidación');
  espera((await valor(LIQUIDACIONES, [E, usuarios.beto, 'todas'])).total_filas === 0, 'no ve las de Beto');
  for (const [sql, p] of [[OPCIONES, [E]], [GUARDAR, [E, J({ activas: false })]], [PORCENTAJES, [E, J([regla(90)])]], [PERSONA, [E, usuarios.ana, '{}']],
    [CORREGIR, [E, vieja, usuarios.ana, 'para mí, gracias']], [LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.ana, importe: 1 }]), randomUUID()]],
    [ANULAR, [E, l1.liquidacion_id, 'motivo de prueba']], [PAGAR, [E, l1.liquidacion_id, pago(), randomUUID()]], [DESPAGAR, [E, l1.liquidacion_id, 'motivo de prueba']]]) {
    await falla(sql, p, `Ana no puede: ${sql.slice(14, 50)}`);
  }
  for (const t of ['ventas_vendedores', 'ventas_vendedores_equipos', 'ventas_comisiones', 'ventas_comisiones_partes', 'ventas_comisiones_porcentajes',
    'ventas_comisiones_liquidaciones', 'ventas_comisiones_liquidaciones_lineas', 'ventas_comisiones_pagos']) await falla(`select * from public.${t}`, [], `leer directo ${t}`, 'permission denied');
});
await enNombreDe('gerente', async () => {
  const r = await valor(RESUMEN, [E, hoy, '', 0, 50]);
  igual(r.filas.map((f) => f.persona_id).sort(), [usuarios.ana, usuarios.beto, usuarios.gerente].sort(), 'el gerente ve lo suyo y a su equipo, no al socio');
  igual(r.filas.find((f) => f.persona_id === usuarios.ana).sin_pagar, null, 'sin ver los pagos de su equipo');
  espera((await valor(DETALLE, [E, usuarios.ana, hoy, 'todas', '', 0, 200])).filas.every((f) => f.papel === 'vendedor'), 'de su equipo, solo la comisión por ventas');
  await falla(DETALLE, [E, usuarios.socio, hoy, 'todas', '', 0, 50], 'el gerente mira al socio');
  await falla(LIQUIDACION, [E, l1.liquidacion_id], 'el gerente abre la liquidación de Ana', 'inexistente');
});
await enNombreDe('configurador', async () => {
  await porcentajes(regla(4.5));
  await falla(LIQUIDAR, [E, hoy, J([{ persona_id: usuarios.gerente, importe: 1 }]), randomUUID()], 'quien configura no liquida');
});
await porcentajes(regla(4));
await enNombreDe('liquidador', async () => {
  await falla(PORCENTAJES, [E, J([regla(9)])], 'quien liquida no cambia porcentajes');
  await falla(PAGAR, [E, l1.liquidacion_id, pago(), randomUUID()], 'pagar desde una caja pide Finanzas');
  await falla(DESPAGAR, [E, l1.liquidacion_id, 'motivo de prueba'], 'y anular ese pago también');
});
await enNombreDe('mirona', () => falla(RESUMEN, [E, hoy, '', 0, 50], 'ver las ventas de todos no alcanza para ver comisiones'));
await enNombreDe('ajena', async () => {
  for (const [sql, p] of [[RESUMEN, [E, hoy, '', 0, 50]], [OPCIONES, [E]], [LIQUIDACION, [E, l1.liquidacion_id]], [DE_VENTA, [E, grande]]]) await falla(sql, p, `otra empresa: ${sql.slice(14, 50)}`);
  await interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [Z, modulos()]));
  await falla(LIQUIDACION, [Z, l1.liquidacion_id], 'una liquidación ajena desde la propia', 'inexistente');
  await falla(PAGAR, [Z, l1.liquidacion_id, pago({ cuenta_id: caja }), randomUUID()], 'pagar una ajena', 'inexistente');
  igual((await valor(RESUMEN, [Z, hoy, '', 0, 50])).filas, [], 'la otra empresa empieza vacía');
});
await dueno();
await db.exec('set role anon');
await falla(RESUMEN, [E, hoy, '', 0, 50], 'sin sesión', 'permission denied');
await como('jefa');
for (const [sql, texto] of [['update public.ventas_comisiones_porcentajes set porcentaje=1', 'cambiar un porcentaje viejo'],
  ['delete from public.ventas_comisiones_liquidaciones', 'borrar liquidaciones'], ['update public.ventas_comisiones_liquidaciones set importe=1', 'cambiar un importe'],
  ['delete from public.ventas_comisiones_liquidaciones_lineas', 'borrar un detalle'], ['update public.ventas_comisiones_pagos set importe=1', 'cambiar un pago']]) {
  await interno(() => falla(sql, [], `ni por dentro: ${texto}`, 'no se modifica ni se borra'));
}
// Sin el módulo Finanzas.
await interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos({ finanzas: false })]));
const lGerente = (await enNombreDe('liquidador', async () => liquidar('gerente', (await saldo('gerente')).por_liquidar)))[0];
await falla(PAGAR, [E, lGerente.liquidacion_id, pago(), randomUUID()], 'sin Finanzas no hay cuentas', 'de qué cuenta');
await enNombreDe('liquidador', () => valor(PAGAR, [E, lGerente.liquidacion_id, pago({ cuenta_id: null }), randomUUID()]));
igual((await valor(LIQUIDACION, [E, lGerente.liquidacion_id])).pagos.length, 1, 'sin Finanzas el pago queda anotado');
await interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos()]));
// Persona desactivada en la empresa.
await interno(() => db.query('update public.empresas_usuarios set activo=false where empresa_id=$1 and usuario_id=$2', [E, usuarios.socio]));
igual((await partes(await enNombreDe('ana', () => vender(cPublico, [[A, 1, 100]])))).map((p) => p[0]), ['ana', 'gerente'], 'quien ya no está en la empresa no suma ventas nuevas');
await interno(() => db.query('update public.empresas_usuarios set activo=true where empresa_id=$1 and usuario_id=$2', [E, usuarios.socio]));

// ---------- Centavos en partes ----------
const tercios = await enNombreDe('ana', () => vender(cPublico, [[B, 1, 33.33]]));
const pasos = [];
for (const m of [11.11, 11.11, 11.11]) { await cobrar(cPublico, tercios, m); pasos.push((await partes(tercios))[0][3]); }
igual(pasos, [1.11, 2.22, 3.33], 'cobrada en tres partes da lo mismo que de una vez');

// ---------- Al azar: lo pagado nunca se aparta de lo cobrado ----------
let semilla = 20261231;
const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor((semilla / 2147483648) * n); };
const gente = ['ana', 'beto', 'gerente'];
const vivas = [];
const recibos = [];
const suma = { hechas: 0, rechazadas: 0, liquidaciones: 0 };
// Cuenta aparte, renglón por renglón, de lo que debería haber ganado cada uno: no usa las funciones de comisiones.
const cuentaAparte = async (texto) => {
  const datos = await interno(async () => ({
    ventas: await filas(`select v.id, v.total::float8 total, v.total_a_cobrar::float8 cobrar, c.momento,
      (select coalesce(sum(j.credito_total),0)::float8 from public.ventas_ajustes j where j.venta_id=v.id) credito, (select coalesce(sum(j.credito_a_cobrar),0)::float8 from public.ventas_ajustes j where j.venta_id=v.id) credito_cobrar,
      (select coalesce(sum(a.importe),0)::float8 from public.ventas_aplicaciones a where a.venta_id=v.id) aplicado
      from public.ventas v join public.ventas_comisiones c on c.venta_id=v.id where v.empresa_id=$1`, [E]),
    partes: await filas(`select p.venta_id, p.persona_id, p.papel, sum((l.total_linea - (select coalesce(sum(x.credito_importe),0) from public.ventas_ajustes_lineas x where x.venta_id=l.venta_id and x.venta_linea=l.linea)) * p.porcentaje / 100)::float8 comision
      from public.ventas_comisiones_partes p join public.ventas_lineas l on l.venta_id=p.venta_id and l.lista_precio_id is not distinct from p.lista_precio_id where p.empresa_id=$1 group by 1,2,3`, [E]),
    liquidado: await filas(`select q.persona_id, sum(q.importe)::float8 total from public.ventas_comisiones_liquidaciones q where q.empresa_id=$1 and q.anulada_en is null group by 1`, [E]),
  }));
  const ventas = new Map(datos.ventas.map((v) => [v.id, v]));
  const debe = {};
  for (const p of datos.partes) {
    const v = ventas.get(p.venta_id);
    const queda = v.cobrar - v.credito_cobrar;
    const parte = v.momento === 'vendido' ? 1 : queda <= 0.001 ? 0 : v.aplicado / queda;
    debe[p.persona_id] = (debe[p.persona_id] ?? 0) + p.comision * parte;
  }
  const { filas: resumen } = await valor(RESUMEN, [E, hoy, '', 0, 200]);
  for (const f of resumen) {
    const n = datos.partes.filter((p) => p.persona_id === f.persona_id).length;
    espera(Math.abs(f.ganada - (debe[f.persona_id] ?? 0)) <= 0.0051 * n + 0.001, `${texto}: ${f.nombre} ganó ${f.ganada} y la cuenta aparte da ${debe[f.persona_id]}`);
    const l = datos.liquidado.find((x) => x.persona_id === f.persona_id)?.total ?? 0;
    espera(Math.abs(f.ganada - l - f.por_liquidar) < 0.001, `${texto}: ${f.nombre}, ganado menos liquidado no da lo pendiente`);
  }
};
for (let n = 0; n < 260; n += 1) {
  const que = azar(9);
  const c = [cPublico, cMayorista][azar(2)];
  try {
    if (que <= 1) { const q = 1 + azar(9); vivas.push([await enNombreDe(gente[azar(3)], () => vender(c, c === cPublico ? [[A, q, 100], [B, q, 33.33]] : [[A, q, 80]])), c]); }
    else if (que <= 4 && vivas.length) {
      const [v, dueño] = vivas[azar(vivas.length)];
      const falta = Number(await interno(() => valor('select private.ventas_pendiente($1,$2)', [E, v])));
      if (falta > 0) recibos.push(await cobrar(dueño, v, azar(2) ? falta : Math.max(0.01, Math.round(falta * azar(100)) / 100)));
    } else if (que === 5 && vivas.length) await devolver(vivas[azar(vivas.length)][0], 1);
    else if (que === 6 && recibos.length) await anularRecibo(recibos[azar(recibos.length)]);
    else if (que === 7) { const quien = gente[azar(3)]; const s = await saldo(quien); if (s.por_liquidar > 0) { await liquidar(quien, s.por_liquidar); suma.liquidaciones += 1; igual((await saldo(quien)).por_liquidar, 0, `al azar ${n}: liquidado, queda en cero`); } }
    else if (que === 8) { const l = (await valor(LIQUIDACIONES, [E, null, 'sin_pagar'])).filas; if (l.length) { const x = l[azar(l.length)]; if (azar(3)) await valor(PAGAR, [E, x.liquidacion_id, pago(), randomUUID()]); else await valor(ANULAR, [E, x.liquidacion_id, 'motivo de prueba']); } }
    suma.hechas += 1;
  } catch (error) {
    if (!/supera|ya fue anulado|ya está anulada|devolvió/.test(error.message)) fallas.push(`al azar ${n}: ${error.code} ${error.message}`);
    suma.rechazadas += 1;
  }
  if (n % 20 === 19) { await cuentaAparte(`al azar ${n}`); await controles(`al azar ${n}`); }
}
espera(suma.hechas > 180 && suma.liquidaciones > 10, `al azar: ${J(suma)}`);

// ---------- Facturación: nota por importe y cargo de IVA ----------
await interno(async () => {
  await db.exec('set session_replication_role = replica');
  await db.query(`insert into public.ventas(id,empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,total_impuesto,autor_id)
    values ($1,$2,900001,gen_random_uuid(),'{}',$3,'Bonificada','','venta de prueba',1000,210,$4)`, [s1, E, cPublico, usuarios.ana]);
  await db.query(`insert into public.ventas_lineas(empresa_id,venta_id,linea,item_id,item_codigo,item_nombre,unidad_simbolo,deposito_codigo,cantidad,precio_unitario,total_linea,lista_precio_id)
    values ($1,$2,1,$3,'A','A','un','',10,100,1000,$4)`, [E, s1, A, PUBLICO]);
  await db.query(`insert into public.ventas_comisiones(empresa_id,venta_id,vendedor_id,momento) values ($1,$2,$3,'cobrado')`, [E, s1, usuarios.ana]);
  await db.query(`insert into public.ventas_comisiones_partes(empresa_id,venta_id,persona_id,papel,lista_precio_id,porcentaje) values ($1,$2,$3,'vendedor',$4,10)`, [E, s1, usuarios.ana, PUBLICO]);
  await db.query(`insert into public.ventas_ajustes(empresa_id,venta_id,solicitud_id,tipo,motivo,credito_total,credito_impuesto,autor_id)
    values ($1,$2,gen_random_uuid(),'devolucion','bonificación',200,42,$3)`, [E, s1, usuarios.jefa]);
  await db.exec('set session_replication_role = origin');
  await db.query(`insert into public.ventas(empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,total_impuesto,autor_id,clase)
    values ($1,900002,$2,'{}',$3,'Cargo','','IVA de una factura',0,210,$4,'cargo')`, [E, s2, cPublico, usuarios.ana]);
});
igual((await partes(s1))[0], ['ana', 'vendedor', 80, 0], 'una bonificación por importe baja la comisión en la misma proporción');
await cobrar(cPublico, s1, 484);
igual((await partes(s1))[0], ['ana', 'vendedor', 80, 40], 'y cobrada la mitad con IVA, se gana la mitad');
igual(await interno(() => valor(`select count(*)::int from public.ventas_comisiones c join public.ventas v on v.id=c.venta_id where v.clase='cargo'`)), 0, 'un cargo de IVA no da comisión');

// ---------- Volumen: 50 vendedores y 6.000 ventas ----------
await interno(async () => {
  await db.query(`insert into auth.users(id,email) select gen_random_uuid(), 'v'||n||'@volumen.test' from generate_series(1,50) n`);
  await db.query(`insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) select $1, u.id, (select rol_id from public.empresas_usuarios where empresa_id=$1 and usuario_id=$2)
    from auth.users u where u.email like '%@volumen.test'`, [E, usuarios.ana]);
  await db.query(`insert into public.ventas_vendedores(empresa_id,usuario_id,vende,actualizado_por) select $1, u.id, true, $2 from auth.users u where u.email like '%@volumen.test'`, [E, usuarios.jefa]);
  await db.query(`begin`);
  await db.query(`insert into public.ventas(id,empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id)
    select gen_random_uuid(), $1, 1000000+row_number() over(), gen_random_uuid(), '{}', $2, 'Volumen', '', 'volumen', 100, u.id from auth.users u cross join generate_series(1,120) n where u.email like '%@volumen.test'`, [E, cPublico]);
  await db.query(`insert into public.ventas_lineas(empresa_id,venta_id,linea,item_id,item_codigo,item_nombre,unidad_simbolo,deposito_codigo,cantidad,precio_unitario,total_linea,lista_precio_id)
    select $1, v.id, 1, $2, 'A', 'A', 'un', '', 1, 100, 100, $3 from public.ventas v where v.empresa_id=$1 and v.nota='volumen'`, [E, A, PUBLICO]);
  await db.query('commit');
});
for (const parte of Array.from({ length: 30 }, (_, n) => n)) {
  const v = await interno(() => filas(`select id from public.ventas where nota='volumen' order by numero limit 200 offset $1`, [parte * 200]));
  await valor('select public.ventas_registrar_recibo($1,$2::jsonb,$3)', [E, J({ cliente_id: cPublico, medios: [{ medio_pago: 'otro', importe: 20000 }], aplicaciones: v.map((x) => ({ venta_id: x.id, importe: 100 })), a_favor: 0 }), randomUUID()]);
}
await interno(() => db.exec('analyze'));
let reloj = Date.now();
const volumen = (await valor(RESUMEN, [E, hoy, '', 0, 200])).filas;
const demoraResumen = Date.now() - reloj;
const muchos = volumen.filter((f) => f.ventas === 120);
igual([muchos.length, new Set(muchos.map((f) => f.por_liquidar)).size, muchos[0]?.por_liquidar], [50, 1, 1200], 'cincuenta vendedores con 120 ventas cada uno');
reloj = Date.now();
const todas = await valor(LIQUIDAR, [E, hoy, J(muchos.map((f) => ({ persona_id: f.persona_id, importe: f.por_liquidar }))), randomUUID()]);
const demoraLiquidar = Date.now() - reloj;
igual([todas.length, todas.reduce((a, x) => a + x.importe, 0)], [50, 60000], 'se liquidan los cincuenta de una vez');
igual((await valor(LIQUIDACION, [E, todas[0].liquidacion_id])).lineas.length, 120, 'con su detalle completo');
espera(demoraResumen < 4000 && demoraLiquidar < 20000, `demoras: ${demoraResumen} y ${demoraLiquidar} ms`);
await controles('con volumen');

// ---------- Deshacer ----------
await dueno();
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('no se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay comisiones');
const limpia = await crearBase({ mostrar: false, hasta: '026' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const original = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== original, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
igual(await huella(), original, 'deshacer deja la estructura igual que antes');

console.log(`Comisiones: ${ok} correctas, ${fallas.length} fallas (al azar: ${J(suma)}; 6.000 ventas de 50 vendedores: resumen ${demoraResumen} ms, liquidar ${demoraLiquidar} ms)`);
if (fallas.length) { console.log(fallas.slice(0, 40).join('\n')); process.exitCode = 1; }
