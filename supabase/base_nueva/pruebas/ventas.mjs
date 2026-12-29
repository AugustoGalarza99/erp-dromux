// Ventas (021): permisos por pantalla, ventas propias y módulos independientes, en la base local.
// Primero reproduce H-V01 sin el cambio; después lo aplica, lo prueba con cada rol y lo deshace.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '021_ventas_permisos_y_modulos.sql';
const db = await crearBase({ mostrar: false, hasta: '020' });
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');

const usuarios = Object.fromEntries(['jefa', 'vendedor', 'otro', 'gerente', 'administracion', 'cobrador', 'precios',
  'deposito', 'viejo', 'consulta', 'ajena', 'sinstock'].map((n) => [n, randomUUID()]));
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
const espera = (condicion, texto) => {
  if (condicion) ok += 1;
  else fallas.push(texto);
};
async function bien(sql, p, texto) {
  try {
    const r = await valor(sql, p);
    ok += 1;
    return r;
  } catch (error) {
    fallas.push(`${texto}: ${error.code} ${error.message}`);
    return null;
  }
}
async function falla(sql, p, texto, patron = '42501') {
  try {
    await valor(sql, p);
    fallas.push(`${texto}: se permitió`);
  } catch (error) {
    if (!`${error.code} ${error.message}`.includes(patron)) fallas.push(`${texto}: ${error.code} ${error.message}`);
    else ok += 1;
  }
}
const huellas = async () => {
  await dueno();
  return J(await filas(leer('registro/huella.sql')));
};

// ---------- Empresa con datos ----------
await como('jefa');
const empresa = await valor("select public.create_company('Empresa A')");
await dueno();
await db.query(`update public.empresas set modulos = '{"stock":true,"produccion":true,"compras":true,"ventas":true,"finanzas":true,"reportes":true}' where id=$1`, [empresa]);

const permisos = (lista) => J(Object.entries(lista).flatMap(([resource, acciones]) => (
  acciones.split(' ').map((action) => ({ resource, action })))));
async function rol(quien, lista) {
  await como('jefa');
  const id = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)', [empresa, `Rol ${quien}`, `rol_${quien}`, permisos(lista)]);
  await dueno();
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [empresa, usuarios[quien], id]);
  return id;
}
async function cargar(emp, conStock = true) {
  const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
    values ($1,'un','Unidad','un','cantidad') returning id`, [emp]);
  const producto = async (codigo, lotes = 'false') => {
    const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [emp, J({
      codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado', unit_id: unidad, category_id: null,
      codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: lotes, stock_infinito: 'false',
      costo_referencia_ars: '', precio_venta_ars: '', activo: 'true',
    })]);
    await valor('select public.erp_set_finished_product_price($1,$2,100)', [emp, id]);
    return id;
  };
  const datos = { p1: await producto('P1'), p2: await producto('P2'), lote: await producto('PL', 'true') };
  datos.cliente = await valor(`insert into public.ventas_clientes(empresa_id,nombre) values ($1,'Cliente Uno') returning id`, [emp]);
  if (conStock) {
    datos.deposito = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [emp]);
    for (const [item, lote] of [[datos.p1, null], [datos.p2, null], [datos.lote, 'L-1']]) {
      await valor(`select public.post_stock_operation($1,$2,$3,null,'ingreso',100,'carga inicial',$4,$5,null)`,
        [emp, item, datos.deposito, randomUUID(), lote]);
    }
  }
  return datos;
}
await como('jefa');
const A = await cargar(empresa);
const caja = await valor(`select public.create_treasury_account($1,'Caja','caja',0)`, [empresa]);

const VENDER = 'select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10)';
const linea = (item, cantidad = 1, extra = {}) => ({
  item_id: item, warehouse_id: A.deposito, lot_code: null, quantity: cantidad, expected_unit_price: 100, ...extra,
});
const venta = (lineas, { solicitud = randomUUID(), modo = 'pendiente', importe = null, cuenta = null } = {}) => [
  empresa, A.cliente, 'venta de prueba', J(lineas), solicitud,
  modo === 'pendiente' ? null : randomUUID(), modo, importe, modo === 'pendiente' ? null : 'efectivo', cuenta];
const MOVER = `select public.post_stock_operation($1,$2,$3,null,$4,1,'movimiento a mano',$5,null,null)`;
const mover = (tipo) => [empresa, A.p1, A.deposito, tipo, randomUUID()];
const AJUSTAR = 'select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)';
const REMITO = `select public.issue_sale_delivery_note($1,$2,'Cliente Uno','entrega de prueba',$3::jsonb,$4)`;
const COBRAR = `select public.post_sale_payment($1,$2,$3,'efectivo','2026-12-29','','cobro de prueba',$4)`;
// El servidor ordena los renglones a su manera: se busca el número por producto.
const renglon = (idVenta, item) => valor('select linea from public.ventas_lineas where venta_id=$1 and item_id=$2', [idVenta, item]);
const saldo = async (item = A.p1) => {
  await dueno();
  return Number(await valor('select sum(cantidad) from public.stock_saldos where item_id=$1', [item]));
};

// ---------- Antes: H-V01 ----------
await rol('viejo', { inicio: 'ver', ventas: 'ver crear editar', items: 'ver', stock_saldos: 'ver' });
await como('viejo');
await falla(VENDER, venta([linea(A.p1)]), 'antes: el vendedor no puede vender (H-V01)');
await como('jefa');
const historica = await bien(VENDER, venta([linea(A.p1)]), 'antes: vende el administrador');
const antes = await huellas();

await db.exec(leer(`cambios/${CAMBIO}`));
await dueno();
const controles = await filas(leer(`cambios/comprobaciones/${CAMBIO}`));
espera(controles.length === 7 && controles.every((c) => c.correcto === true), `comprobación 021: ${J(controles)}`);

// ---------- Roles que ya existían ----------
const delRol = (quien) => valor(`select string_agg(p.recurso||':'||p.accion, ' ' order by p.recurso, p.accion)
  from public.ajustes_roles_permisos p join public.ajustes_roles r on r.id=p.rol_id
  where r.codigo=$1 and (p.recurso like 'ventas%' or p.recurso='facturacion')`, [`rol_${quien}`]);
espera(await delRol('viejo') === 'ventas_clientes:crear ventas_clientes:editar ventas_clientes:ver ventas_pedidos:crear '
  + 'ventas_pedidos:editar ventas_pedidos:ver ventas_precios:ver', `rol anterior: ${await delRol('viejo')}`);

// ---------- Plantillas nuevas (roleTemplates.js) ----------
const VENDEDOR = {
  inicio: 'ver', ventas_pedidos: 'ver crear editar', ventas_entregas: 'ver crear', ventas_cobranzas: 'ver',
  ventas_clientes: 'ver crear editar', ventas_precios: 'ver', items: 'ver', stock_saldos: 'ver',
};
await rol('vendedor', VENDEDOR);
await rol('otro', VENDEDOR);
await rol('gerente', { ...VENDEDOR, ventas_pedidos: 'ver crear editar gestionar', ventas_de_todos: 'ver', ventas_precios: 'ver editar' });
await rol('administracion', {
  inicio: 'ver', ventas_pedidos: 'ver crear editar gestionar', ventas_de_todos: 'ver', ventas_entregas: 'ver crear gestionar',
  ventas_cobranzas: 'ver crear gestionar', ventas_clientes: 'ver crear editar', ventas_precios: 'ver', finanzas: 'ver crear editar',
  items: 'ver', stock_saldos: 'ver', reportes: 'ver',
});
await rol('cobrador', { inicio: 'ver', ventas_cobranzas: 'ver crear gestionar', ventas_de_todos: 'ver' });
await rol('precios', { ventas_precios: 'ver editar', items: 'ver', costos_produccion: 'ver' });
await rol('deposito', { items: 'ver', stock: 'ver crear editar eliminar' });
await rol('consulta', { inicio: 'ver', ventas_pedidos: 'ver', items: 'ver' });

// ---------- Vendedor: vende y no mueve stock por fuera ----------
const inicial = await saldo();
await como('vendedor');
const solicitud = randomUUID();
const propia = await bien(VENDER, venta([linea(A.p1, 3), linea(A.lote, 2, { lot_code: 'L-1' })], { solicitud }), 'el vendedor vende');
espera(await valor(VENDER, venta([linea(A.p1, 3), linea(A.lote, 2, { lot_code: 'L-1' })], { solicitud })) === propia, 'reintento: misma venta');
const linea1 = await renglon(propia, A.p1);
espera(await saldo() === inicial - 3 && await saldo(A.lote) === 98, 'descuenta una sola vez');
await como('vendedor');
for (const tipo of ['ingreso', 'egreso']) await falla(MOVER, mover(tipo), `el vendedor no hace un ${tipo} a mano`);
for (const [clave, id] of [['dromux.venta', propia], ['dromux.venta', randomUUID()], ['dromux.venta_ajuste', propia]]) {
  await db.query('select set_config($1,$2,false)', [clave, id]);
  await falla(MOVER, mover('egreso'), `${clave}: una venta anterior no habilita movimientos`);
  await db.exec(`reset ${clave}`);
}
await falla(`with v as materialized (select public.post_sale($1,$2,'venta de prueba',$3::jsonb,$4) id)
  select public.post_stock_operation($1,$5,$6,null,'egreso',1,'a la par',$7,null,null) from v where v.id is not null`,
[empresa, A.cliente, J([linea(A.p2)]), randomUUID(), A.p1, A.deposito, randomUUID()], 'vender no deja abierto otro movimiento');
await falla(VENDER, venta([linea(A.p1, 5000)]), 'no vende más de lo que hay', 'insuficiente');
espera(await saldo() === inicial - 3, 'una venta rechazada no toca el stock');
await dueno();
espera(Number(await valor(`select count(*) from public.ventas where empresa_id=$1`, [empresa])) === 2, 'una venta rechazada no queda registrada');
await como('vendedor');
await falla(VENDER, venta([linea(A.p1, 1, { discount_percent: 10, expected_unit_price: 90 })]), 'descuento sobre el tope', 'supera el máximo');
await falla(VENDER, venta([linea(A.p1)], { modo: 'pagado', importe: 100, cuenta: caja }), 'el vendedor no cobra');
await falla(COBRAR, [empresa, propia, 10, randomUUID()], 'el vendedor no registra cobros');
await falla(AJUSTAR, [empresa, propia, 'anulacion', 'motivo de prueba', J([]), randomUUID()], 'el vendedor no anula');
await falla(`select public.issue_delivery_note($1,'productos',null,'Alguien','remito suelto',$2::jsonb,$3)`,
  [empresa, J([{ item_id: A.p1, warehouse_id: A.deposito, lot_code: null, quantity: 1 }]), randomUUID()], 'el vendedor no hace remitos sueltos');
await falla('select public.erp_set_finished_product_price($1,$2,1)', [empresa, A.p1], 'el vendedor no cambia precios');
await falla('select * from public.erp_price_settings($1)', [empresa], 'el vendedor no ve márgenes');
await falla('select costo_unitario_estimado from public.ventas_lineas limit 1', [], 'el vendedor no ve costos', 'permission denied');
await falla('select * from public.treasury_balances($1)', [empresa], 'el vendedor no ve la caja');
await falla('select public.erp_admin_sales_profit_summary($1,current_date,current_date)', [empresa], 'el vendedor no ve ganancias', '');

// Remito propio
const remito = await bien(REMITO, [empresa, propia, J([{ line_no: linea1, quantity: 1 }]), randomUUID()], 'el vendedor hace el remito de su venta');
espera((await filas('select id from public.stock_remitos')).length === 1
  && (await filas('select linea from public.stock_remitos_lineas')).length === 1, 'el vendedor lee su remito');
await falla('select public.void_delivery_note($1,$2,$3)', [empresa, remito, 'motivo de prueba'], 'el vendedor no anula remitos');
const presupuesto = await bien(`select public.create_quote($1,$2,'','','','','',current_date+10,'',false,$3::jsonb,$4)`,
  [empresa, A.cliente, J([{ item_id: A.p1, quantity: 1 }]), randomUUID()], 'el vendedor cotiza');

// ---------- Cada vendedor ve lo suyo ----------
const contarTodo = async () => J({
  ventas: (await filas('select id from public.ventas')).length,
  lineas: (await filas('select linea from public.ventas_lineas')).length,
  presupuestos: (await filas('select id from public.ventas_presupuestos')).length,
  lineasPresupuesto: (await filas('select linea from public.ventas_presupuestos_lineas')).length,
  pagina: (await filas('select id from public.erp_quotes_page($1)', [empresa])).length,
  cobros: (await filas('select sale_id from public.sale_receivables($1)', [empresa])).length,
  remitos: (await filas('select id from public.stock_remitos')).length,
  mes: (await valor('select public.erp_operational_dashboard($1)', [empresa])).sales_30d,
  tablero: (await valor('select public.erp_dashboard($1)', [empresa])).sales,
});
espera(await contarTodo() === J({ ventas: 1, lineas: 2, presupuestos: 1, lineasPresupuesto: 1, pagina: 1, cobros: 1, remitos: 1, mes: 1, tablero: 1 }),
  `el vendedor ve lo suyo: ${await contarTodo()}`);
await como('otro');
espera(await contarTodo() === J({ ventas: 0, lineas: 0, presupuestos: 0, lineasPresupuesto: 0, pagina: 0, cobros: 0, remitos: 0, mes: 0, tablero: 0 }),
  `otro vendedor no ve nada ajeno: ${await contarTodo()}`);
await falla(REMITO, [empresa, propia, J([{ line_no: linea1, quantity: 1 }]), randomUUID()], 'otro vendedor no remite una venta ajena', 'inexistente');
await falla('select public.erp_quote_detail($1,$2)', [empresa, presupuesto], 'otro vendedor no abre un presupuesto ajeno', 'inexistente');
await falla("select public.set_quote_status($1,$2,'aceptado')", [empresa, presupuesto], 'otro vendedor no responde un presupuesto ajeno', 'inexistente');
espera((await filas('select * from public.sale_credit_balance($1,$2)', [empresa, propia])).length === 0, 'otro vendedor no ve el saldo ajeno');
await como('gerente');
espera(await contarTodo() === J({ ventas: 2, lineas: 3, presupuestos: 1, lineasPresupuesto: 1, pagina: 1, cobros: 2, remitos: 1, mes: 2, tablero: 2 }),
  `el gerente ve todo: ${await contarTodo()}`);
await bien('select public.erp_set_finished_product_price($1,$2,100)', [empresa, A.p2], 'el gerente cambia un precio sin ser administrador');
await falla('select * from public.erp_price_settings($1)', [empresa], 'el gerente no ve márgenes sin permiso de costos');
await falla('select public.save_price_settings($1,21,0,0,0,50)', [empresa], 'el gerente no cambia el tope de descuento sin ver costos');
await como('precios');
await bien('select * from public.erp_price_settings($1)', [empresa], 'con permiso de costos se ven márgenes');
espera((await filas('select id from public.ventas')).length === 0, 'quien solo maneja precios no ve ventas');
await como('consulta');
await falla(VENDER, venta([linea(A.p1)]), 'quien solo consulta no vende');
espera((await filas('select id from public.ventas_clientes')).length === 0, 'sin permiso de clientes no los lee');

// ---------- Devolución con permiso «Gestionar», sin Stock ----------
await como('gerente');
const previo = await saldo();
await como('gerente');
const devolver = [empresa, propia, 'devolucion', 'vuelve una unidad', J([{ line_no: linea1, quantity: '1', restock: true }]), randomUUID()];
await bien(AJUSTAR, devolver, 'el gerente registra una devolución');
await bien(AJUSTAR, devolver, 'reintento de la devolución');
await falla(MOVER, mover('ingreso'), 'devolver no habilita ingresos a mano');
espera(await saldo() === previo + 1, 'la devolución reingresa una sola vez');

// ---------- Cobros ----------
await como('cobrador');
const cobro = await bien(COBRAR, [empresa, propia, 50, randomUUID()], 'cobra sin permiso de Finanzas');
espera((await filas('select id from public.ventas_cobros')).length === 1, 'lee los cobros');
espera((await filas('select linea from public.ventas_lineas')).length === 0, 'quien cobra no lee el detalle de productos');
await falla(`select public.post_sale_payment_to_account($1,$2,10,'efectivo','2026-12-29','','cobro de prueba',$3,$4)`,
  [empresa, propia, randomUUID(), caja], 'sin Finanzas no entra plata a una cuenta');
await falla(COBRAR, [empresa, propia, 5000, randomUUID()], 'no cobra de más', 'supera');
await bien('select public.reverse_sale_payment($1,$2,$3)', [empresa, cobro, 'cobro mal cargado'], 'anula un cobro sin cuenta');
await como('administracion');
const enCaja = await bien(`select public.post_sale_payment_to_account($1,$2,40,'efectivo','2026-12-29','','cobro de prueba',$3,$4)`,
  [empresa, propia, randomUUID(), caja], 'administración cobra en una caja');
await falla(VENDER, venta([linea(A.p1)], { modo: 'pagado', importe: 100 }), 'quien maneja cuentas tiene que elegirla', 'cuenta');
await bien(VENDER, venta([linea(A.p1)], { modo: 'pagado', importe: 100, cuenta: caja }), 'administración vende y cobra');
await como('cobrador');
await falla('select public.reverse_sale_payment($1,$2,$3)', [empresa, enCaja, 'motivo de prueba'], 'no anula un cobro que ya entró en caja');
await como('administracion');
await bien('select public.reverse_sale_payment($1,$2,$3)', [empresa, enCaja, 'motivo de prueba'], 'administración sí lo anula');
espera(Number((await filas('select * from public.treasury_balances($1)', [empresa]))[0].balance) === 100, 'la caja queda con lo cobrado');
await bien('select public.void_delivery_note($1,$2,$3)', [empresa, remito, 'motivo de prueba'], 'administración anula el remito');
await bien('select public.erp_operational_report($1,current_date-1,current_date+1)', [empresa], 'reporte');

// ---------- Depósito: su stock sí, las ventas no ----------
await como('deposito');
await bien(MOVER, mover('ingreso'), 'depósito mueve stock');
await falla(VENDER, venta([linea(A.p1)]), 'depósito no vende');
await falla(REMITO, [empresa, propia, J([{ line_no: linea1, quantity: 1 }]), randomUUID()], 'depósito no remite ventas');
espera((await filas('select id from public.ventas')).length === 0, 'depósito no ve ventas');

// ---------- Otra empresa ----------
await como('ajena');
await valor("select public.create_company('Empresa B')");
await falla(VENDER, venta([linea(A.p1)]), 'otra empresa no vende');
await falla(COBRAR, [empresa, propia, 10, randomUUID()], 'otra empresa no cobra');
espera((await filas('select id from public.ventas')).length === 0 && (await filas('select id from public.ventas_clientes')).length === 0,
  'otra empresa no lee nada');

// ---------- Empresas con distintos módulos ----------
await dueno();
const conModulos = async (emp, m) => {
  await dueno();
  await db.query('update public.empresas set modulos=$2::jsonb where id=$1', [emp, J(m)]);
};
await conModulos(empresa, { ventas: false, stock: true, finanzas: true });
for (const quien of ['vendedor', 'administracion', 'jefa']) {
  await como(quien);
  await falla(VENDER, venta([linea(A.p1)]), `sin módulo Ventas no vende: ${quien}`);
  espera((await filas('select id from public.ventas')).length === 0, `sin módulo Ventas no lee: ${quien}`);
}
await como('sinstock');
const B = await valor("select public.create_company('Empresa solo ventas')");
await conModulos(B, { ventas: true });
await como('sinstock');
const S = await cargar(B, false);
const venderB = (lineas, cobro = [null, 'pendiente', null, null]) => [B, S.cliente, 'venta sin stock', J(lineas), randomUUID(), ...cobro, null];
const sinDeposito = (item, cantidad = 1) => ({ item_id: item, quantity: cantidad, expected_unit_price: 100 });
const ventaB = await bien(VENDER, venderB([sinDeposito(S.p1, 5), sinDeposito(S.lote, 2)]), 'vende sin el módulo Stock, también con lotes');
espera((await filas('select linea from public.ventas_lineas where deposito_id is null and operacion_stock_id is null')).length === 2, 'sin depósito');
await dueno();
espera(Number(await valor('select count(*) from public.stock_operaciones where empresa_id=$1', [B])) === 0, 'no mueve stock');
await como('sinstock');
await bien(VENDER, venderB([sinDeposito(S.p2)], [randomUUID(), 'pagado', 100, 'efectivo']), 'vende y cobra sin Finanzas');
const lineaB = await renglon(ventaB, S.p1);
await bien(REMITO, [B, ventaB, J([{ line_no: lineaB, quantity: 5 }]), randomUUID()], 'remito sin Stock');
espera((await filas('select id from public.stock_remitos')).length === 1, 'lee el remito sin Stock');
await falla(AJUSTAR, [B, ventaB, 'devolucion', 'motivo de prueba', J([{ line_no: lineaB, quantity: '1', restock: true }]), randomUUID()],
  'no reingresa lo que nunca salió', 'no descontó stock');
await bien(AJUSTAR, [B, ventaB, 'devolucion', 'motivo de prueba', J([{ line_no: lineaB, quantity: '1', restock: false }]), randomUUID()], 'devuelve sin Stock');
espera((await filas('select sale_id from public.sale_receivables($1)', [B])).length === 2, 've cobros sin Finanzas');
await bien('select public.save_price_settings($1,21,0,0,0,5)', [B], 'configura precios sin Finanzas');
await conModulos(B, { ventas: true, stock: true });
await como('sinstock');
await falla(VENDER, venderB([sinDeposito(S.p1)]), 'al contratar Stock pide depósito', 'depósito');
await falla(AJUSTAR, [B, ventaB, 'devolucion', 'motivo de prueba', J([{ line_no: lineaB, quantity: '1', restock: true }]), randomUUID()],
  'una venta anterior a Stock no reingresa', 'no descontó stock');

// ---------- Deshacer ----------
await dueno();
await falla('select 1/0', [], 'control de la prueba', 'division');
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('no se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay ventas sin depósito');
const limpia = await crearBase({ mostrar: false, hasta: '020' });
const huellaLimpia = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
espera(await huellaLimpia() === antes, 'la base limpia parte igual');
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huellaLimpia() !== antes, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
espera(await huellaLimpia() === antes, 'deshacer deja la estructura igual que antes');
espera(Boolean(historica), 'venta anterior conservada');

console.log(`Ventas: ${ok} correctas, ${fallas.length} fallas`);
if (fallas.length) {
  console.log(fallas.join('\n'));
  process.exitCode = 1;
}
