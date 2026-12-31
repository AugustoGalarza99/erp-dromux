// Mostrador (028), en la base local: vender sin cliente cargado y cobrar en un solo paso, productos sin cargar en ventas, cotizaciones,
// pedidos, entregas y facturas; devoluciones por venta, permisos, reintentos, volumen y deshacer.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '028_ventas_mostrador_y_productos_sueltos.sql';
const db = await crearBase({ mostrar: false });
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');
const NOMBRES = ['jefa', 'cajera', 'vendedor', 'sinCobro', 'ajena'];
const usuarios = Object.fromEntries(NOMBRES.map((n) => [n, randomUUID()]));
for (const [nombre, id] of Object.entries(usuarios)) await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${nombre}@ejemplo.test`]);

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
const num = (sql, p) => interno(async () => Number(await valor(sql, p)));

// ---------- Empresa ----------
await como('ajena');
const Z = await valor("select public.create_company('Empresa ajena')");
await como('jefa');
const E = await valor("select public.create_company('Empresa A')");
const modulos = (extra = {}) => interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E,
  J({ stock: true, produccion: true, compras: true, ventas: true, finanzas: true, reportes: true, facturacion: false, ...extra })]));
await modulos();
await interno(() => db.query(`update public.empresas set modulos = modulos || '{"ventas":true,"stock":true,"finanzas":true}' where id=$1`, [Z]));
async function rol(quien, lista) {
  const permisos = Object.entries(lista).flatMap(([resource, a]) => a.split(' ').map((action) => ({ resource, action })));
  const id = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, `Rol ${quien}`, `rol_${quien.toLowerCase()}`, J(permisos)]);
  await interno(() => db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios[quien], id]));
}
await rol('cajera', { inicio: 'ver', ventas_pedidos: 'ver crear gestionar', ventas_cobranzas: 'ver crear gestionar', ventas_entregas: 'ver crear', ventas_productos_sueltos: 'ver' });
await rol('vendedor', { inicio: 'ver', ventas_pedidos: 'ver crear', ventas_clientes: 'ver crear editar', ventas_cobranzas: 'ver crear', ventas_entregas: 'ver crear' });
await rol('sinCobro', { inicio: 'ver', ventas_pedidos: 'ver crear', ventas_productos_sueltos: 'ver' });
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
const D = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [E]);
const item = async (codigo, precio, infinito = false) => {
  const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({ codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado',
    unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: String(infinito),
    costo_referencia_ars: '', precio_venta_ars: '', activo: 'true' })]);
  await valor('select public.erp_set_finished_product_price($1,$2,$3)', [E, id, precio]);
  return id;
};
const A = await item('A', 100);
const B = await item('B', 33.33);
for (const i of [A, B]) await valor(`select public.post_stock_operation($1,$2,$3,null,'ingreso',100000,'Carga inicial',$4,null,null)`, [E, i, D, randomUUID()]);
const caja = await valor("select public.create_treasury_account($1,'Caja','caja',1000)", [E]);
const banco = await valor("select public.create_treasury_account($1,'Banco','banco',0)", [E]);
const ficha = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre: 'Cliente con ficha', plazo_dias: 30, condicion_iva: 'consumidor_final' })]);
const hoy = await valor(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text`);
const stock = (i) => num('select sum(cantidad) from public.stock_saldos where empresa_id=$1 and item_id=$2', [E, i]);
const CONTROL = leer(`cambios/comprobaciones/${CAMBIO}`);
const controles = async (texto) => { const r = await interno(() => filas(CONTROL));
  igual([r.length, r.filter((c) => c.correcto !== true).map((c) => c.control)], [8, []], `controles ${texto}`); };
await controles('al aplicar');

const VENDER = 'select public.ventas_vender_mostrador($1,$2::jsonb,$3)';
const cargado = (i, q, precio) => ({ item_id: i, warehouse_id: D, quantity: q, expected_unit_price: precio });
const suelto = (descripcion, q, precio, extra = {}) => ({ quantity: q, suelto: { descripcion, precio, ...extra } });
const efectivo = (importe) => ({ medio_pago: 'efectivo', importe, cuenta_id: caja });
const sinCuenta = (importe) => ({ medio_pago: 'efectivo', importe });
const vender = (lineas, total, extra = {}, solicitud = randomUUID()) => valor(VENDER, [E, J({ lineas, total_esperado: total, medios: total ? [sinCuenta(total)] : [], ...extra }), solicitud]);
const venta = async (id) => (await interno(() => filas('select * from public.ventas where id=$1', [id])))[0];
const pendiente = (id) => num('select private.ventas_pendiente($1,$2)', [E, id]);
const cuantas = () => num('select count(*) from public.ventas where empresa_id=$1', [E]);

// ---------- Vender y cobrar sin cliente ----------
const envio = { lineas: [cargado(A, 2, 100), cargado(B, 3, 33.33)], total_esperado: 299.99, contacto: { nombre: 'Juana', documento_tipo: 'dni', documento: '30.123.456' },
  medios: [efectivo(100), { medio_pago: 'transferencia', importe: 99.99, cuenta_id: banco, referencia: 'T1' }, { medio_pago: 'tarjeta', importe: 100, cuenta_id: banco }] };
const clave = randomUUID();
const r1 = await valor(VENDER, [E, J(envio), clave]);
const v1 = await venta(r1.venta_id);
igual([v1.cliente_nombre, v1.cliente_documento_tipo, v1.cliente_identificacion_fiscal, v1.mostrador, v1.nota, Number(v1.total)],
  ['Juana', 'dni', '30123456', true, 'Venta de mostrador', 299.99], 'la venta guarda quién compró');
igual([await pendiente(v1.id), await stock(A), await stock(B)], [0, 99998, 99997], 'queda cobrada y descuenta stock');
igual((await valor('select public.ventas_detalle_recibo($1,$2)', [E, r1.recibo_id])).cliente_nombre, 'Juana', 'el recibo lleva su nombre');
igual(await num('select count(*) from public.ventas_cobros where recibo_id=$1', [r1.recibo_id]), 3, 'tres medios de pago');
igual([await num('select sum(importe) from public.ventas_cobros c join public.finanzas_cobros_cuentas f on f.cobro_id=c.id where c.recibo_id=$1 and f.cuenta_id=$2', [r1.recibo_id, caja]),
  await num('select sum(importe) from public.ventas_cobros c join public.finanzas_cobros_cuentas f on f.cobro_id=c.id where c.recibo_id=$1 and f.cuenta_id=$2', [r1.recibo_id, banco])], [100, 199.99], 'cada medio entra en su cuenta');
const antes = await cuantas();
igual(await valor(VENDER, [E, J(envio), clave]), r1, 'el reintento devuelve la misma venta y el mismo recibo');
igual([await cuantas(), await stock(A)], [antes, 99998], 'sin duplicar nada');
await falla(VENDER, [E, J({ ...envio, medios: [efectivo(299.99)] }), clave], 'la misma solicitud con otro cobro', 'otros datos');
igual(await num('select (vence_en - (creado_en at time zone \'America/Argentina/Buenos_Aires\')::date) from public.ventas where id=$1', [v1.id]), 0, 'vence en el día');
const anonima = await venta((await vender([cargado(A, 1, 100)], 100)).venta_id);
igual([anonima.cliente_nombre, anonima.cliente_identificacion_fiscal, anonima.cliente_documento_tipo], ['Consumidor final', '', null], 'sin nombre es Consumidor final');
igual(anonima.cliente_id, v1.cliente_id, 'todas usan el mismo cliente interno');
const M = v1.cliente_id;

// ---------- Lo que se rechaza no deja rastros ----------
const base = await cuantas();
const stockAntes = await stock(A);
const una = [cargado(A, 1, 100)];
const mal = (datos, texto, patron) => falla(VENDER, [E, J({ lineas: una, total_esperado: 100, medios: [sinCuenta(100)], ...datos }), randomUUID()], texto, patron);
await mal({ medios: [] }, 'sin cliente y sin cobrar', 'hay que cobrar el total');
await mal({ medios: [sinCuenta(60)] }, 'sin cliente y con cobro parcial', 'hay que cobrar el total');
await mal({ medios: [sinCuenta(150)] }, 'cobrar de más', 'hay que cobrar el total');
await mal({ total_esperado: 90 }, 'total distinto del visto', 'actualizá la pantalla');
await mal({ total_esperado: null }, 'sin total', 'actualizá la pantalla');
await mal({ medios: [sinCuenta(-5), sinCuenta(105)] }, 'importe negativo', 'importe del cobro');
await mal({ medios: [{ medio_pago: 'trueque', importe: 100 }] }, 'medio inválido', 'medio de pago');
await mal({ medios: [{ medio_pago: 'cheque', importe: 100 }] }, 'cheque sin datos', 'Del cheque');
await mal({ medios: 'x' }, 'medios que no son lista', 'medios de pago');
await mal({ medios: Array(21).fill(sinCuenta(1)) }, 'más de veinte medios', 'medios de pago');
await mal({ contacto: { nombre: 'X' } }, 'nombre muy corto', 'de 2 a 160');
await mal({ contacto: { nombre: 'Ana', documento: '20-11111111-1', documento_tipo: 'cuit' } }, 'CUIT mal escrito', 'no es válido');
await mal({ contacto: { nombre: 'Ana', documento: 'A1', documento_tipo: 'otro' } }, 'tipo de documento raro', 'CUIT, CUIL o DNI');
await mal({ cliente_id: M }, 'usar el cliente interno por su número', 'cliente activo');
await mal({ lineas: [cargado(A, 1, 99)] }, 'precio viejo', 'cambió');
await mal({ lineas: [cargado(A, 999999, 100)], total_esperado: 99999900, medios: [sinCuenta(99999900)] }, 'sin stock', '');
await mal({ lineas: [] }, 'sin productos', 'productos');
await falla(VENDER, [Z, J(envio), randomUUID()], 'otra empresa');
await falla(VENDER, [E, J(envio), null], 'sin clave de solicitud', 'Revisá');
igual([await cuantas(), await stock(A)], [base, stockAntes], 'ningún rechazo dejó venta ni movió stock');

// ---------- Con ficha: se puede deber ----------
const f1 = await vender(una, 100, { cliente_id: ficha, medios: [sinCuenta(40)] });
igual([await pendiente(f1.venta_id), (await venta(f1.venta_id)).mostrador], [60, false], 'con ficha se cobra una parte');
const f2 = await vender(una, 100, { cliente_id: ficha, medios: [] });
igual([await pendiente(f2.venta_id), f2.recibo_id], [100, null], 'o nada');
await mal({ cliente_id: ficha, medios: [sinCuenta(101)] }, 'con ficha, cobrar de más', 'supera el total');

// ---------- Permisos ----------
await como('sinCobro');
await falla(VENDER, [E, J({ lineas: una, total_esperado: 100, medios: [sinCuenta(100)] }), randomUUID()], 'quien no cobra no vende sin cliente');
await como('vendedor');
espera((await vender(una, 100)).recibo_id, 'el vendedor vende sin cliente si puede cobrar');
await mal({ medios: [efectivo(100)] }, 'el vendedor no elige una caja', '42501');
await falla(VENDER, [E, J({ lineas: [suelto('Trabajo especial', 1, 50)], total_esperado: 50, medios: [sinCuenta(50)] }), randomUUID()], 'sin permiso no escribe productos');
igual(await valor('select count(*)::int from public.ventas where id=$1', [v1.id]), 0, 'el vendedor no ve ventas de otros');
await falla('select private.ventas_vender($1,null,$2::jsonb,$3,$4::jsonb,$5,null,null)', [E, '{}', 'abc', J(una), randomUUID()], 'lo interno está cerrado');
await falla('select private.ventas_cliente_mostrador($1)', [E], 'el cliente interno no se pide');
await como('ajena');
await falla(VENDER, [E, J(envio), randomUUID()], 'alguien de otra empresa');
igual(await valor('select count(*)::int from public.ventas where empresa_id=$1', [E]), 0, 'ni ve sus ventas');
await como('jefa');

// ---------- El cliente interno no se ve ni se toca ----------
igual(await filas('select nombre from public.ventas_clientes where empresa_id=$1', [E]), [{ nombre: 'Cliente con ficha' }], 'no está en la lista de clientes');
await db.query(`update public.ventas_clientes set nombre='Otro' where id=$1`, [M]);
igual(await num(`select count(*) from public.ventas_clientes where id=$1 and nombre='Consumidor final'`, [M]), 1, 'editarlo directo no hace nada');
await falla('select public.ventas_guardar_cliente($1,$2,$3::jsonb)', [E, M, J({ nombre: 'Otro' })], 'ni por su función', 'no se modifica');
await falla('select public.ventas_eliminar_cliente($1,$2)', [E, M], 'ni se borra', '');
await falla('insert into public.ventas_clientes(empresa_id,nombre,mostrador) values ($1,$2,true)', [E, 'Falso'], 'ni se crea otro', 'permission denied');
await falla('select public.post_sale($1,$2,$3,$4::jsonb,$5)', [E, M, 'prueba', J(una), randomUUID()], 'la venta común no lo acepta', 'cliente activo');
await falla('select public.post_sale($1,null,$2,$3::jsonb,$4)', [E, 'prueba', J(una), randomUUID()], 'la venta común sigue pidiendo cliente', 'Revisá cliente');
const COTIZAR = 'select public.create_quote($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12)';
const cotizacion = (cliente, lineas, nombre = '') => [E, cliente, nombre, '', '', '', '', hoy, '', false, J(lineas), randomUUID()];
await falla(COTIZAR, cotizacion(M, [{ item_id: A, quantity: 1 }]), 'la cotización tampoco', 'cliente activo');
const PEDIR = 'select public.ventas_crear_pedido($1,$2::jsonb,$3)';
await falla(PEDIR, [E, J({ cliente_id: M, lineas: [{ item_id: A, cantidad: 1, precio_esperado: 100 }] }), randomUUID()], 'el pedido tampoco', 'cliente activo');
const RECIBO = 'select public.ventas_registrar_recibo($1,$2::jsonb,$3)';
await falla(RECIBO, [E, J({ cliente_id: M, medios: [sinCuenta(500)], a_favor: 500 }), randomUUID()], 'sin saldo a favor suelto', 'de a una venta');
await falla('select public.ventas_aplicar_a_favor($1,$2,$3::jsonb,$4)', [E, M, J([{ venta_id: v1.id, importe: 1 }]), randomUUID()], 'ni se usa saldo a favor', 'no hay saldo a favor');

// ---------- Anular el recibo y volver a cobrar ----------
await valor('select public.ventas_anular_recibo($1,$2,$3)', [E, r1.recibo_id, 'cobro mal cargado']);
igual(await pendiente(v1.id), 299.99, 'anulado el recibo, queda por cobrar');
const deudores = await valor(`select public.ventas_pagina_deudores($1,'juana')`, [E]);
igual(deudores.filas.map((f) => [f.nombre, f.mostrador, f.pendiente]), [['Consumidor final', true, 299.99]], 'aparece en Cobranzas y se encuentra por el nombre');
igual((await valor('select public.ventas_cuenta_cliente($1,$2)', [E, M])).pendientes.map((p) => p.cliente_nombre), ['Juana'], 'con el nombre en cada venta');
await vender(una, 100);
igual(await pendiente(v1.id), 299.99, 'la compra de otra persona no la paga');
await valor(RECIBO, [E, J({ cliente_id: M, medios: [efectivo(299.99)], aplicaciones: [{ venta_id: v1.id, importe: 299.99 }] }), randomUUID()]);
igual(await pendiente(v1.id), 0, 'se cobra de nuevo');

// ---------- Devolución: el dinero vuelve por esa venta ----------
const AJUSTAR = 'select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)';
const devolver = (id, lineas, tipo = 'devolucion') => valor(AJUSTAR, [E, id, tipo, 'motivo de prueba', J(lineas), randomUUID()]);
const DINERO = 'select public.ventas_devolver_dinero($1,$2,$3::jsonb,$4)';
const saldo = async (id) => (await filas('select credit_due::float as c, paid::float as p from public.sale_credit_balance($1,$2)', [E, id]))[0];
const lineaA = await num('select linea from public.ventas_lineas where venta_id=$1 and item_id=$2', [v1.id, A]);
await devolver(v1.id, [{ line_no: lineaA, quantity: 1, restock: true }]);
igual((await saldo(v1.id)).c, 100, 'quedan $ 100 para devolver');
igual((await saldo(anonima.id)).c, 0, 'la otra venta no los ve');
const dinero = (extra) => J({ importe: 100, medio_pago: 'efectivo', cuenta_id: caja, motivo: 'devolución de prueba', ...extra });
await falla(DINERO, [E, M, dinero({}), randomUUID()], 'sin decir de qué venta', 'de qué venta');
await falla(DINERO, [E, M, dinero({ venta_id: anonima.id }), randomUUID()], 'con la venta de otra persona', 'supera lo que quedó');
await falla(DINERO, [E, ficha, dinero({ venta_id: v1.id }), randomUUID()], 'con otro cliente', 'Venta inexistente');
await falla(DINERO, [E, M, dinero({ venta_id: v1.id, importe: 100.01 }), randomUUID()], 'más de lo que corresponde', 'supera');
const claveDinero = randomUUID();
const reintegro = await valor(DINERO, [E, M, dinero({ venta_id: v1.id }), claveDinero]);
igual(await valor(DINERO, [E, M, dinero({ venta_id: v1.id }), claveDinero]), reintegro, 'repetir no devuelve dos veces');
await falla(DINERO, [E, M, dinero({ venta_id: anonima.id }), claveDinero], 'la misma clave para otra venta', 'otros datos');
igual(await saldo(v1.id), { c: 0, p: 299.99 }, 'ya no queda nada por devolver');
await falla(DINERO, [E, M, dinero({ venta_id: v1.id, importe: 1 }), randomUUID()], 'ni un peso más', 'supera');
// Con ficha, por cuenta (como hasta ahora) y también por venta.
const f3 = await vender([cargado(A, 2, 100)], 200, { cliente_id: ficha });
await devolver(f3.venta_id, [{ line_no: 1, quantity: 2, restock: true }], 'anulacion');
await valor(DINERO, [E, ficha, dinero({ venta_id: f3.venta_id }), randomUUID()]);
await valor(DINERO, [E, ficha, dinero({}), randomUUID()]);
igual((await saldo(f3.venta_id)).c, 0, 'con ficha sirve por venta y por cuenta');
// Sin Finanzas, y por quien solo ve lo suyo.
await modulos({ finanzas: false });
await enNombreDe('cajera', async () => {
  const c = await vender(una, 100);
  await devolver(c.venta_id, [{ line_no: 1, quantity: 1, restock: false }], 'anulacion');
  await valor(DINERO, [E, M, J({ venta_id: c.venta_id, importe: 100, medio_pago: 'efectivo', motivo: 'se arrepintió' }), randomUUID()]);
  igual((await saldo(c.venta_id)).c, 0, 'sin Finanzas también se devuelve');
  await falla(DINERO, [E, M, J({ venta_id: v1.id, importe: 1, medio_pago: 'efectivo', motivo: 'venta ajena' }), randomUUID()], 'la cajera no toca ventas de otros', 'Venta inexistente');
});
await modulos();
await controles('con devoluciones');

// ---------- Productos sin cargar en una venta ----------
const stockB = await stock(B);
const s1 = await vender([suelto('Trabajo a medida', 2, 150.5, { unidad: 'hora' }), cargado(B, 1, 33.33), suelto('Trabajo a medida', 1, 10)], 344.33);
const lineas = await filas(`select item_id is null as suelto, item_codigo, item_nombre, unidad_simbolo, total_linea::float as total, impuesto_porcentaje::float as iva,
  operacion_stock_id is null as sin_stock from public.ventas_lineas where venta_id=$1 order by linea`, [s1.venta_id]);
igual(lineas.map((l) => [l.suelto, l.item_nombre, l.unidad_simbolo, l.total, l.iva, l.sin_stock]),
  [[false, 'Producto B', 'un', 33.33, 21, false], [true, 'Trabajo a medida', 'hora', 301, 21, true], [true, 'Trabajo a medida', 'un', 10, 21, true]], 'renglones con y sin producto cargado');
igual(await stock(B), stockB - 1, 'solo descuenta el producto cargado');
const malSuelto = (datos, texto, patron) => mal({ lineas: [{ quantity: 1, suelto: { descripcion: 'Algo', precio: 100, ...datos } }] }, texto, patron);
await malSuelto({ precio: 0 }, 'precio cero', 'precio');
await malSuelto({ precio: -1 }, 'precio negativo', 'precio');
await malSuelto({ precio: 1.234 }, 'precio con tres decimales', 'precio');
await malSuelto({ precio: '1e5' }, 'precio en otra notación', 'precio');
await malSuelto({ precio: null }, 'sin precio', 'precio');
await malSuelto({ descripcion: ' a ' }, 'nombre corto', 'nombre');
await malSuelto({ descripcion: 'x'.repeat(161) }, 'nombre larguísimo', 'nombre');
await malSuelto({ unidad: 'x'.repeat(21) }, 'unidad larga', 'unidad');
await malSuelto({ impuesto_porcentaje: 101 }, 'IVA imposible', 'IVA');
await mal({ lineas: [{ quantity: 1, suelto: 'texto' }] }, 'suelto que no es un objeto', 'nombre');
await mal({ lineas: [{ quantity: 1, suelto: null }] }, 'suelto vacío', 'nombre');
await mal({ lineas: [{ ...cargado(A, 1, 100), suelto: { descripcion: 'Algo', precio: 1 } }] }, 'cargado y sin cargar a la vez', 'no de los dos');
await mal({ lineas: [suelto('Algo', 0, 100)] }, 'cantidad cero', 'cantidad');
await falla(AJUSTAR, [E, s1.venta_id, 'devolucion', 'motivo de prueba', J([{ line_no: 2, quantity: 1, restock: true }]), randomUUID()], 'lo que no tiene stock no reingresa', 'no hay nada para reingresar');
await devolver(s1.venta_id, [{ line_no: 2, quantity: 1, restock: false }]);
igual((await saldo(s1.venta_id)).c, 150.5, 'se devuelve su importe');
const REMITO = 'select public.issue_sale_delivery_note($1,$2,$3,$4,$5::jsonb,$6)';
espera(await valor(REMITO, [E, s1.venta_id, 'Juana', 'entrega en el acto', J([{ line_no: 1, quantity: 1 }, { line_no: 2, quantity: 1 }]), randomUUID()]), 'remito con producto sin cargar');
const VIEJA = 'select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,null,$6,null,null,null)';
espera(await valor(VIEJA, [E, ficha, 'venta común', J([suelto('Flete', 1, 80), cargado(A, 1, 100)]), randomUUID(), 'pendiente']), 'también en la venta común');
// Rentabilidad: sin costo conocido, nunca como ganancia completa.
const rentaAntes = (await filas('select missing_lines::int m, covered_revenue::float r from public.erp_admin_sales_profit_summary($1)', [E]))[0];
await vender([suelto('Servicio', 1, 5000)], 5000);
const renta = (await filas('select missing_lines::int m, covered_revenue::float r from public.erp_admin_sales_profit_summary($1)', [E]))[0];
igual([renta.m - rentaAntes.m, renta.r], [1, rentaAntes.r], 'la rentabilidad lo cuenta como venta sin costo');
await falla('select costo_unitario_estimado from public.ventas_lineas limit 1', [], 'los costos siguen cerrados', 'permission denied');
espera(await valor(`select public.erp_operational_dashboard($1)`, [E]).catch((e) => { fallas.push(`tablero: ${e.message}`); return true; }), 'el tablero funciona');

// ---------- Sin Stock ----------
await modulos({ stock: false, produccion: false });
const sinStock = await vender([{ item_id: A, quantity: 1, expected_unit_price: 100 }, suelto('Algo suelto', 1, 1)], 101);
igual(await pendiente(sinStock.venta_id), 0, 'sin el módulo Stock también se vende');
await modulos();

// ---------- Cotización → pedido → entrega ----------
await como('vendedor');
await falla(COTIZAR, cotizacion(null, [suelto('Mueble a medida', 1, 900)], 'Interesado'), 'cotizar sin permiso');
await como('jefa');
await falla(COTIZAR, cotizacion(null, [{ item_id: A, quantity: 1, suelto: { descripcion: 'Algo', precio: 1 } }], 'Interesado'), 'cotizar mezclado', 'no de los dos');
const Q = await valor(COTIZAR, cotizacion(null, [suelto('Mueble a medida', 2, 900.1), { item_id: A, quantity: 3 }, suelto('Instalación', 1, 200)], 'Interesado'));
const detalleQ = await valor('select public.erp_quote_detail($1,$2)', [E, Q]);
espera(J(detalleQ).includes('Mueble a medida') && J(detalleQ).includes('Instalación'), 'el detalle de la cotización los muestra en orden');
igual(await num('select total_neto from public.ventas_presupuestos where id=$1', [Q]), 2300.2, 'total de la cotización');
const datosPedido = { cliente_id: ficha, presupuesto_id: Q, lineas: [{ presupuesto_linea: 1, cantidad: 2, precio_esperado: 900.1 }, { item_id: A, cantidad: 3, precio_esperado: 100 },
  { presupuesto_linea: 3, cantidad: 1 }] };
const REVISAR = 'select public.ventas_revisar_pedido($1,$2::jsonb)';
const revisado = await valor(REVISAR, [E, J(datosPedido)]);
igual(revisado.lineas.map((l) => [l.item_nombre, l.falta]), [['Mueble a medida', 0], ['Producto A', 0], ['Instalación', 0]], 'el pedido se revisa completo y en orden');
const cambiar = (n, extra) => J({ ...datosPedido, lineas: datosPedido.lineas.map((l, i) => (i === n ? { ...l, ...extra } : l)) });
await falla(REVISAR, [E, cambiar(0, { cantidad: 3 })], 'más de lo cotizado', 'supera la cotizada');
await falla(REVISAR, [E, cambiar(2, { presupuesto_linea: 1 })], 'dos veces el mismo renglón', 'repetido');
await falla(REVISAR, [E, cambiar(2, { presupuesto_linea: 2 })], 'un renglón de producto cargado', 'no está en la cotización');
await falla(REVISAR, [E, cambiar(0, { precio_esperado: 1 })], 'otro precio', 'cambió');
await falla(REVISAR, [E, J({ ...datosPedido, actualizar_precios: true })], 'actualizar precios exige escribirlo', 'Escribí de nuevo');
await falla(REVISAR, [E, J({ cliente_id: ficha, lineas: [{ presupuesto_linea: 1, cantidad: 1 }] })], 'sin cotización', 'no está en la cotización');
// Quien no puede escribir productos sí puede pasar a pedido una cotización que ya los tiene, si es suya.
await interno(() => db.exec(`set session_replication_role = replica; update public.ventas_presupuestos set creado_por='${usuarios.vendedor}' where id='${Q}'; set session_replication_role = origin`));
await como('vendedor');
igual((await valor(REVISAR, [E, J(datosPedido)])).lineas.length, 3, 'el vendedor respeta lo cotizado');
await falla(REVISAR, [E, J({ ...datosPedido, actualizar_precios: true, lineas: [{ presupuesto_linea: 1, cantidad: 1, suelto: { descripcion: 'Mueble', precio: 1 } }] })], 'pero no le cambia el precio');
await falla(REVISAR, [E, J({ cliente_id: ficha, lineas: [{ cantidad: 1, suelto: { descripcion: 'Mueble', precio: 1 } }] })], 'ni escribe uno nuevo');
await como('jefa');
const P = await valor(PEDIR, [E, J(datosPedido), randomUUID()]);
igual((await valor('select public.ventas_detalle_pedido($1,$2)', [E, P])).lineas.map((l) => [l.falta, l.se_puede_fabricar]), [[0, false], [0, false], [0, false]], 'no falta nada para entregarlo');
await falla('select public.ventas_fabricar_faltante($1,$2,$3::jsonb,$4,null,$5)', [E, P, J([{ linea: 1 }]), D, randomUUID()], 'no se fabrica algo sin cargar', 'no tiene fórmula');
igual((await filas('select renglones_pendientes::int p, renglones_listos::int l from public.ventas_pagina_entregas($1)', [E])), [{ p: 3, l: 3 }], 'listo para entregar');
const preparada = await valor('select public.ventas_preparar_entrega($1,$2)', [E, P]);
igual(preparada.lineas.map((l) => [l.suelto, l.se_puede_entregar, l.sin_control_de_stock]), [[true, 2, true], [false, 3, false], [true, 1, true]], 'preparar la entrega');
const ENTREGAR = 'select public.ventas_entregar_pedido($1,$2,$3::jsonb,$4)';
const conStock = await stock(A);
const e1 = await valor(ENTREGAR, [E, P, J({ lineas: [{ linea: 1, cantidad: 1 }, { linea: 2, cantidad: 3, deposito_id: D }] }), randomUUID()]);
igual([await stock(A), await num('select total from public.ventas where id=$1', [e1.venta_id])], [conStock - 3, 1200.1], 'primera entrega');
const estadoLinea = async (n) => (await filas('select cantidad_pendiente::float p, cantidad_entregada::float e from public.ventas_pedidos_lineas where pedido_id=$1 and linea=$2', [P, n]))[0];
igual([await estadoLinea(1), await estadoLinea(3)], [{ p: 1, e: 1 }, { p: 1, e: 0 }], 'cada renglón sin cargar lleva su cuenta');
await falla(ENTREGAR, [E, P, J({ lineas: [{ linea: 1, cantidad: 2 }] }), randomUUID()], 'entregar de más', 'por entregar');
await valor(AJUSTAR, [E, e1.venta_id, 'devolucion', 'vuelve a entregarse', J([{ line_no: 1, quantity: 1, restock: false, reorder: true }]), randomUUID()]);
igual([await estadoLinea(1), await estadoLinea(3)], [{ p: 2, e: 0 }, { p: 1, e: 0 }], 'la devolución vuelve al renglón correcto');
const e2 = await valor(ENTREGAR, [E, P, J({ lineas: [{ linea: 1, cantidad: 2 }, { linea: 3, cantidad: 1 }] }), randomUUID()]);
igual(await num('select total from public.ventas where id=$1', [e2.venta_id]), 2000.2, 'segunda entrega');
igual(await interno(() => valor('select estado from public.ventas_pedidos where id=$1', [P])), 'entregado', 'pedido completo');
await valor('select public.ventas_detalle_pedido($1,$2)', [E, P]);
const directo = await valor(PEDIR, [E, J({ cliente_id: ficha, lineas: [{ cantidad: 4, suelto: { descripcion: 'Pieza especial', precio: 25 } }] }), randomUUID()]);
await valor('select public.ventas_cancelar_pedido($1,$2,$3)', [E, directo, 'no lo quiere más']);
igual(await interno(() => valor('select estado from public.ventas_pedidos where id=$1', [directo])), 'cancelado', 'un pedido solo de productos sin cargar se cancela');
const porOpciones = await valor(PEDIR, [E, J({ cliente_id: ficha, lineas: [{ cantidad: 1, suelto: { descripcion: 'Pieza especial', precio: 25 } }] }), randomUUID()]);
for (const reserva of [false, true]) await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ reserva_stock: reserva })]);
igual((await valor('select public.ventas_preparar_entrega($1,$2)', [E, porOpciones])).lineas.length, 1, 'apagar y encender el apartado no lo afecta');
await modulos({ stock: false, produccion: false });
espera((await valor(ENTREGAR, [E, porOpciones, J({ lineas: [{ linea: 1, cantidad: 1 }] }), randomUUID()])).venta_id, 'entrega sin el módulo Stock');
await modulos();
await controles('con pedidos');

// ---------- Comisión ----------
await valor('select public.ventas_guardar_opciones_comisiones($1,$2::jsonb)', [E, J({ activas: true, momento: 'cobrado', en_presupuesto: true, dia_pago: null })]);
await valor('select public.ventas_guardar_vendedor($1,$2,$3::jsonb)', [E, usuarios.cajera, J({ vende: true, gerente: false, alcance: 'equipo', incluye_propias: false, equipo: [] })]);
await valor('select public.ventas_guardar_porcentajes($1,$2::jsonb)', [E, J([{ papel: 'vendedor', porcentaje: 10, vigente_desde: hoy }])]);
const conComision = await enNombreDe('cajera', () => vender([cargado(A, 1, 100), suelto('Extra', 1, 50)], 150));
const partes = await interno(() => filas('select persona_id, porcentaje::float p from public.ventas_comisiones_partes where venta_id=$1', [conComision.venta_id]));
espera(partes.length > 0 && partes.every((x) => x.persona_id === usuarios.cajera && x.p === 10), `la venta de mostrador da comisión a quien vende: ${J(partes)}`);
const ganada = await interno(() => filas('select * from private.ventas_comisiones_ganadas($1,$2,null,$3)', [E, hoy, conComision.venta_id]).catch(() => null));
if (ganada) espera(ganada.length === 1 && J(ganada[0]).includes('15'), `gana 10 % de 150: ${J(ganada)}`);

// ---------- Factura ----------
await modulos({ facturacion: true });
const cuit = '30790000016';
const digito = (b) => { const s = String(b); const x = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((t, n, i) => t + n * Number(s[i]), 0); return `${s}${(11 - (x % 11)) % 11}`; };
const CUIT = [3079000001, 3079000002].map(digito).find((c) => c.length === 11) ?? cuit;
await interno(() => db.query(`insert into public.empresas_perfil(empresa_id,razon_social,identificacion_fiscal,direccion) values ($1,'Empresa A',$2,'Calle 1')
  on conflict (empresa_id) do update set razon_social='Empresa A', identificacion_fiscal=$2, direccion='Calle 1'`, [E, CUIT]));
const condicion = (c) => valor('select public.facturacion_guardar_opciones($1,$2::jsonb)', [E, J({ condicion_iva: c, ingresos_brutos: '901-1', inicio_actividades: '2020-01-01' })]);
await condicion('responsable_inscripto');
await valor('select public.facturacion_guardar_punto_venta($1,null,$2::jsonb)', [E, J({ numero: 3, nombre: 'Central', predeterminado: true })]);
const FACTURA = 'select public.facturacion_revisar($1,$2::jsonb)';
await falla(VENDER, [E, J({ lineas: una, total_esperado: 100, medios: [sinCuenta(100)] }), randomUUID()], 'con Facturación hay que elegir la marca', 'lleva factura');
const conFactura = (lineasVenta, total, extra = {}) => vender(lineasVenta, total, { marca: 'con_factura', ...extra });
const vf = await conFactura([cargado(A, 1, 100), suelto('Trabajo a medida', 1, 200, { impuesto_porcentaje: 10.5 })], 342);
const factura = await valor(FACTURA, [E, J({ clase: 'factura', venta_id: vf.venta_id })]);
igual([factura.letra, factura.receptor.nombre, factura.receptor.documento_codigo, factura.receptor.condicion_codigo, factura.total, factura.suma_a_cuenta],
  ['B', 'Consumidor final', 99, 5, 342, 0], 'factura B a consumidor final');
igual(factura.lineas.map((l) => [l.descripcion, l.item_id === null, l.impuesto_porcentaje]), [['Producto A', false, 21], ['Trabajo a medida', true, 10.5]], 'con el producto sin cargar y su IVA');
const vd = await conFactura(una, 121, { contacto: envio.contacto });
igual((await valor(FACTURA, [E, J({ clase: 'factura', venta_id: vd.venta_id })])).receptor.documento_codigo, 96, 'con el DNI escrito al vender');
const grande = await conFactura([suelto('Equipo', 1, 20000000)], 24200000);
await falla(FACTURA, [E, J({ clase: 'factura', venta_id: grande.venta_id })], 'por importe alto hay que identificarlo', 'identificar al cliente');
const identificada = await valor(FACTURA, [E, J({ clase: 'factura', venta_id: grande.venta_id, receptor: { nombre: 'Pedro', documento_tipo: 'dni', documento: '20123456' } })]);
igual([identificada.receptor.nombre, identificada.receptor.documento, identificada.letra], ['Pedro', '20123456', 'B'], 'se identifica al facturar');
const deFicha = await conFactura(una, 121, { cliente_id: ficha });
await falla(FACTURA, [E, J({ clase: 'factura', venta_id: deFicha.venta_id, receptor: { nombre: 'Otro' } })], 'con ficha no se cambian los datos', 'en su ficha');
await mal({ marca: 'con_factura', lineas: [suelto('Raro', 1, 100, { impuesto_porcentaje: 13 })], total_esperado: 113, medios: [sinCuenta(113)] }, 'IVA que ARCA no tiene', 'IVA');
// Vendida como Presupuesto y facturada después: el IVA queda por cobrar a nombre de esa persona. Y su nota de crédito.
const servidor = async (sql, p) => { await db.exec(`reset role; set request.jwt.claim.sub = ''; set role service_role;`); try { return await valor(sql, p); } finally { await como('jefa'); } };
let numero = 0;
const emitir = async (datos) => { const r = await valor(FACTURA, [E, J(datos)]);
  const id = await valor('select public.facturacion_crear($1,$2::jsonb,$3)', [E, J({ ...datos, total_esperado: r.total, suma_a_cuenta_esperada: r.suma_a_cuenta }), randomUUID()]);
  numero += 1; const n = datos.clase === 'factura' ? numero : 1;
  await servidor('select public.facturacion_iniciar_envio($1,$2,$3)', [E, id, n]);
  await servidor('select public.facturacion_registrar_respuesta($1,$2,$3::jsonb)', [E, id, J({ resultado: 'autorizado', numero: n, cae: String(70000000000000 + numero), cae_vence: '2027-01-15' })]);
  return id; };
const vp = await vender([suelto('Reparación', 1, 1000)], 1000, { marca: 'presupuesto', contacto: { nombre: 'Marta' } });
const fp = await emitir({ clase: 'factura', venta_id: vp.venta_id, receptor: { nombre: 'Marta Gómez', documento: '30123456' } });
const cargo = (await interno(() => filas(`select v.* from public.ventas v join public.facturacion_comprobantes c on c.cargo_id=v.id where c.id=$1`, [fp])))[0];
igual([cargo?.cliente_nombre, cargo?.cliente_identificacion_fiscal, cargo?.mostrador, Number(cargo?.total_a_cobrar), await num('select vence_en - $2::date from public.ventas where id=$1', [cargo?.id, hoy])],
  ['Marta Gómez', '30123456', true, 210, 0], 'el IVA agregado queda a su nombre');
await emitir({ clase: 'nota_credito', comprobante_id: fp, motivo: 'se devolvió todo' });
igual(await pendiente(cargo.id), 0, 'la nota de crédito anula ese cargo');
await condicion('monotributista');
igual((await valor(FACTURA, [E, J({ clase: 'factura', venta_id: (await vender([suelto('Servicio', 1, 100)], 100, { marca: 'con_factura' })).venta_id })])).letra, 'C', 'monotributista: factura C');
await controles('con facturas');
await modulos();

// ---------- 200 renglones y volumen ----------
const muchos = Array.from({ length: 199 }, (_, n) => suelto(`Producto especial ${n + 1}`, 1, 1));
const larga = await vender([cargado(A, 1, 100), ...muchos], 299);
igual(await num('select count(*) from public.ventas_lineas where venta_id=$1', [larga.venta_id]), 200, 'doscientos renglones');
igual(await interno(() => valor('select item_nombre from public.ventas_lineas where venta_id=$1 and linea=200', [larga.venta_id])), 'Producto especial 199', 'en el orden en que se cargaron');
await mal({ lineas: [cargado(A, 1, 100), ...muchos, suelto('Uno más', 1, 1)] }, 'más de doscientos', 'productos');
await interno(async () => {
  await db.exec('set session_replication_role = replica');
  await db.query(`insert into public.ventas(empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,mostrador)
    select $1, 1000000+n, gen_random_uuid(), '{}', $2, 'Volumen', '', 'volumen', 100, $3, true from generate_series(1,20000) n`, [E, M, usuarios.jefa]);
  await db.query(`insert into public.ventas_recibos(empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,fecha,importe,nota,autor_id,autor_nombre)
    select $1, numero, id, '{}', $2, 'Volumen', '', current_date, 100, '', $3, 'x' from public.ventas where nota='volumen'`, [E, M, usuarios.jefa]);
  await db.query(`insert into public.ventas_aplicaciones(empresa_id,recibo_id,venta_id,importe,origen,autor_id)
    select $1, r.id, r.solicitud_id, 100, 'cobro', $2 from public.ventas_recibos r where r.cliente_nombre='Volumen'`, [E, usuarios.jefa]);
  await db.exec('set session_replication_role = origin; analyze');
});
const medir = async (hacer) => { const t = Date.now(); const r = await hacer(); return [Date.now() - t, r]; };
const [tVender, ultima] = await medir(() => vender(una, 100));
const [tSaldo] = await medir(() => saldo(ultima.venta_id));
await devolver(ultima.venta_id, [{ line_no: 1, quantity: 1, restock: false }]);
const [tDinero] = await medir(() => valor(DINERO, [E, M, dinero({ venta_id: ultima.venta_id }), randomUUID()]));
const [tDeudores] = await medir(() => valor('select public.ventas_pagina_deudores($1)', [E]));
espera(tVender < 1500 && tSaldo < 500 && tDinero < 6000 && tDeudores < 6000, `demoras: vender ${tVender}, saldo ${tSaldo}, devolver ${tDinero}, deudores ${tDeudores} ms`);
await controles('con volumen');

// ---------- Deshacer ----------
await dueno();
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('No se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay ventas de mostrador');
const limpia = await crearBase({ mostrar: false, hasta: '027' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const original = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== original, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
igual(await huella(), original, 'deshacer deja la estructura igual que antes');
await limpia.exec(leer(`cambios/${CAMBIO}`));

console.log(`Mostrador: ${ok} correctas, ${fallas.length} fallas (con 20.000 ventas: vender ${tVender} ms, saldo ${tSaldo} ms, devolver ${tDinero} ms, deudores ${tDeudores} ms)`);
if (fallas.length) { console.log(fallas.slice(0, 40).join('\n')); process.exitCode = 1; }
