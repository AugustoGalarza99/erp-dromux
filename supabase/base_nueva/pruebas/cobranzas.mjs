// Cuenta corriente y cobranzas (024), en la base local: cobros anteriores, IVA según la marca, recibos con varios medios y
// ventas, señas, saldo a favor, cheques, anulación, devolución de dinero, permisos y una tanda al azar que siempre debe cerrar.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '024_ventas_cuenta_corriente_y_cobranzas.sql';
const db = await crearBase({ mostrar: false, hasta: '023' });
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');
const usuarios = Object.fromEntries(['jefa', 'vendedor', 'otro', 'cobrador', 'consulta', 'ajena'].map((n) => [n, randomUUID()]));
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
async function bien(sql, p, texto) {
  try { const r = await valor(sql, p); ok += 1; return r; } catch (error) {
    fallas.push(`${texto}: ${error.code} ${error.message}`); return null;
  }
}
async function falla(sql, p, texto, patron = '42501') {
  try { await valor(sql, p); fallas.push(`${texto}: se permitió`); } catch (error) {
    if (!`${error.code} ${error.message}`.includes(patron)) fallas.push(`${texto}: ${error.code} ${error.message}`); else ok += 1;
  }
}
async function interno(leerDatos) {
  const id = await valor(`select current_setting('request.jwt.claim.sub')`);
  await dueno();
  const r = await leerDatos();
  await db.exec(`set request.jwt.claim.sub = '${id}'; set role authenticated;`);
  return r;
}

// ---------- Empresa, roles y productos ----------
await como('jefa');
const E = await valor("select public.create_company('Empresa A')");
await dueno();
const modulos = (extra = {}) => J({ stock: true, produccion: true, compras: true, ventas: true, finanzas: true, reportes: true, facturacion: false, ...extra });
await db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos()]);
async function rol(quien, lista) {
  await como('jefa');
  const permisos = Object.entries(lista).flatMap(([resource, a]) => a.split(' ').map((action) => ({ resource, action })));
  const id = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, `Rol ${quien}`, `rol_${quien}`, J(permisos)]);
  await dueno();
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios[quien], id]);
}
const VENDEDOR = { inicio: 'ver', ventas_pedidos: 'ver crear editar', ventas_entregas: 'ver crear', ventas_cobranzas: 'ver',
  ventas_clientes: 'ver crear editar', ventas_precios: 'ver', items: 'ver', stock_saldos: 'ver' };
await rol('vendedor', VENDEDOR);
await rol('otro', VENDEDOR);
// Cobra lo de todos y no maneja cajas.
await rol('cobrador', { inicio: 'ver', ventas_cobranzas: 'ver crear gestionar', ventas_de_todos: 'ver', ventas_clientes: 'ver' });
await rol('consulta', { inicio: 'ver', ventas_cobranzas: 'ver', ventas_de_todos: 'ver' });

await como('jefa');
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
const item = async (codigo, precio, iva = 21) => {
  const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({
    codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado', unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '',
    stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'true', costo_referencia_ars: '', precio_venta_ars: '', activo: 'true' })]);
  await valor('select public.erp_set_finished_product_price($1,$2,$3)', [E, id, precio]);
  await interno(() => db.query(`insert into public.ventas_items_config(empresa_id,item_id,impuesto_porcentaje) values ($1,$2,$3)
    on conflict (empresa_id,item_id) do update set impuesto_porcentaje=$3`, [E, id, iva]));
  return id;
};
const D = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [E]);
const A = await item('A', 100);
const B = await item('B', 33.33, 10.5);
const nuevoCliente = (nombre, extra = {}) => valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre, ...extra })]);
const caja = await valor("select public.create_treasury_account($1,'Caja','caja',1000)", [E]);
const banco = await valor("select public.create_treasury_account($1,'Banco','banco',0)", [E]);
const VENDER = 'select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10)';
const vender = (cliente, unidades, pago = ['pendiente'], producto = A, precio = 100) => valor(VENDER, [E, cliente, 'venta de prueba',
  J([{ item_id: producto, warehouse_id: D, quantity: unidades, expected_unit_price: precio }]), randomUUID(),
  pago[0] === 'pendiente' ? null : randomUUID(), pago[0], pago[1] ?? null, pago[2] ?? null, pago[3] ?? null]);
const COBRAR = 'select public.post_sale_payment($1,$2,$3,$4,$5,$6,$7,$8)';
const COBRAR_CUENTA = 'select public.post_sale_payment_to_account($1,$2,$3,$4,$5,$6,$7,$8,$9)';
const hoy = await valor(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text`);
const cobrar = (venta, importe, medio = 'efectivo', cuenta = caja, referencia = '') => valor(COBRAR_CUENTA, [E, venta, importe, medio, hoy, referencia, '', randomUUID(), cuenta]);
const AJUSTAR = 'select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)';
const devolver = (venta, cantidad, tipo = 'devolucion') => valor(AJUSTAR, [E, venta, tipo, 'motivo de prueba', J([{ line_no: 1, quantity: cantidad, restock: false }]), randomUUID()]);
const REINTEGRAR = 'select public.refund_sale_credit($1,$2,$3,$4,$5,$6)';
const saldosCaja = async () => (await filas('select name, balance::float8 b from public.treasury_balances($1) order by 1', [E])).map((x) => [x.name, x.b]);
const porCobrar = async () => (await filas('select sale_number::int n, total::float8 t, outstanding::float8 o from public.sale_receivables($1,0,$2) order by 1', [E, ''])).map((x) => [x.n, x.t, x.o]);

// ---------- Cobros anteriores al cambio ----------
const viejo = await nuevoCliente('Cliente viejo');
const vParcial = await vender(viejo, 1.2, ['parcial', 50, 'efectivo', caja]);
await valor('select public.reverse_sale_payment($1,$2,$3)', [E, await cobrar(vParcial, 70, 'cheque', banco, '445566'), 'cheque sin fondos']);
const vDevuelta = await vender(viejo, 1.2);
const cobroViejo = await cobrar(vDevuelta, 120, 'transferencia', banco);
await devolver(vDevuelta, 1.2, 'anulacion');
await valor(REINTEGRAR, [E, vDevuelta, banco, 100, 'motivo de prueba', randomUUID()]);
const vDosCobros = await vender(viejo, 3);
await cobrar(vDosCobros, 100); await cobrar(vDosCobros, 200, 'transferencia', banco);
await devolver(vDosCobros, 1.5);
await vender(viejo, 2);
const antes = { caja: await saldosCaja(), deudas: await porCobrar() };
const clienteDeuda = async (c) => Number(await interno(() => valor('select deuda from private.ventas_deuda($1,$2)', [E, c])));
const deudaVieja = await clienteDeuda(viejo);
await dueno();
await db.exec(leer(`cambios/${CAMBIO}`));
const controles = await filas(leer(`cambios/comprobaciones/${CAMBIO}`));
espera(controles.length === 9 && controles.every((c) => c.correcto === true), `comprobación 024: ${J(controles)}`);
await como('jefa');
igual(await saldosCaja(), antes.caja, 'los saldos de caja quedan iguales');
igual(await porCobrar(), antes.deudas, 'lo que falta cobrar de cada venta queda igual');
igual(await clienteDeuda(viejo), deudaVieja, 'la deuda del cliente queda igual');
const credito = async (v) => { const r = (await filas('select * from public.sale_credit_balance($1,$2)', [E, v]))[0]; return [r.net_total, r.paid, r.refunded, r.credit_due].map(Number); };
igual(await credito(vDevuelta), [0, 120, 100, 20], 'el crédito que quedaba de una venta anulada');
igual(await credito(vDosCobros), [150, 300, 0, 150], 'el crédito que quedaba de una devolución');
igual((await interno(() => filas(`select numero, estado, banco from public.finanzas_cheques`))), [{ numero: '445566', estado: 'anulado', banco: '' }], 'el cheque anterior pasa al registro');
await falla('select public.reverse_sale_payment($1,$2,$3)', [E, cobroViejo, 'motivo de prueba'], 'no se anula un cobro anterior ya reintegrado', 'no puede anularse');
await falla(REINTEGRAR, [E, vDevuelta, banco, 20.01, 'motivo de prueba', randomUUID()], 'reintegro de más', 'supera');
await bien(REINTEGRAR, [E, vDevuelta, banco, 20, 'motivo de prueba', randomUUID()], 'se devuelve lo que quedaba');

// La cuenta de todos los clientes cierra, calculada por caminos distintos.
let vueltas = 0;
const cuadra = (texto) => interno(async () => {
  vueltas += 1;
  const mal = (await filas(leer(`cambios/comprobaciones/${CAMBIO}`))).filter((c) => !c.correcto).map((c) => c.control);
  const movimientos = await filas(`select c.nombre from public.ventas_clientes c where (select d.deuda from private.ventas_deuda(c.empresa_id, c.id) d)
    <> (select coalesce(sum(m.debe - m.haber), 0) from private.ventas_movimientos_cuenta(c.empresa_id, c.id) m)`);
  igual([mal, movimientos], [[], []], `${texto}: la cuenta cierra`);
});
await cuadra('después de aplicar');

// ---------- IVA según la marca ----------
const CREAR = 'select public.ventas_crear_pedido($1,$2::jsonb,$3)';
const ENTREGAR = 'select public.ventas_entregar_pedido($1,$2,$3::jsonb,$4)';
const pedir = (cliente, lineas, extra = {}) => valor(CREAR, [E, J({ cliente_id: cliente,
  lineas: lineas.map(([i, cantidad, precio]) => ({ item_id: i, cantidad, precio_esperado: precio })), ...extra }), randomUUID()]);
const entregar = async (pedido, lineas) => (await valor(ENTREGAR, [E, pedido, J({ lineas: lineas.map(([linea, cantidad]) => ({ linea, cantidad, deposito_id: D })) }), randomUUID()])).venta_id;
const venta = (id) => interno(async () => { const v = (await filas('select total, total_impuesto, total_a_cobrar, vence_en::text, impuestos_detalle from public.ventas where id=$1', [id]))[0];
  return { neto: Number(v.total), iva: Number(v.total_impuesto), cobrar: Number(v.total_a_cobrar), vence: v.vence_en, detalle: v.impuestos_detalle }; });
const pendiente = (id) => interno(async () => Number(await valor('select private.ventas_pendiente($1,$2)', [E, id])));
const pedidoDe = (id) => interno(async () => { const p = (await filas('select suma_iva, total_neto, total_impuesto, total_a_cobrar from public.ventas_pedidos where id=$1', [id]))[0];
  return [p.suma_iva, Number(p.total_neto), Number(p.total_impuesto), Number(p.total_a_cobrar)]; });
const sinMarca = await pedir(await nuevoCliente('Sin marca'), [[A, 1, 100]]);
igual(await pedidoDe(sinMarca), [false, 100, 21, 100], 'sin Facturación y sin elegirlo, se cobra el neto como hasta hoy');
const OPCIONES = 'select public.ventas_guardar_opciones($1,$2::jsonb)';
await bien(OPCIONES, [E, J({ iva_sin_marca: true })], 'la empresa elige sumar IVA');
igual((await valor('select public.ventas_opciones($1)', [E])).iva_sin_marca, true, 'la opción se lee');
igual(await pedidoDe(sinMarca), [false, 100, 21, 100], 'cambiar la opción no toca un pedido hecho');
igual((await pedidoDe(await pedir(viejo, [[A, 1, 100]])))[3], 121, 'un pedido nuevo suma IVA');
const directaIva = await vender(viejo, 1, ['pagado', 121, 'efectivo', caja]);
igual([(await venta(directaIva)).cobrar, await pendiente(directaIva)], [121, 0], 'la venta directa se cobra con IVA');
await valor(OPCIONES, [E, J({ iva_sin_marca: false })]);
await dueno();
await db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos({ facturacion: true })]);
await como('jefa');
const uno = await nuevoCliente('Cliente Uno', { plazo_dias: 30 });
const presu = await pedir(uno, [[A, 2, 100], [B, 3, 33.33]], { marca: 'presupuesto' });
igual(await pedidoDe(presu), [false, 299.99, 52.5, 299.99], 'un Presupuesto se cobra sin IVA');
const factura = await pedir(uno, [[A, 3, 100], [B, 7, 33.33]], { marca: 'con_factura' });
igual(await pedidoDe(factura), [true, 533.31, 87.5, 620.81], 'con factura se cobra con el IVA de cada producto');
const vPresu = await entregar(presu, [[1, 2], [2, 3]]);
igual([(await venta(vPresu)).iva, (await venta(vPresu)).cobrar], [0, 299.99], 'la entrega de un Presupuesto va sin IVA');
const partes = [await entregar(factura, [[1, 1], [2, 1]]), await entregar(factura, [[2, 1.7]]), await entregar(factura, [[2, 0.3], [1, 1]]), await entregar(factura, [[1, 1], [2, 4]])];
const vistas = [];
for (const id of partes) vistas.push(await venta(id));
igual([+vistas.reduce((s, v) => s + v.neto, 0).toFixed(2), +vistas.reduce((s, v) => s + v.iva, 0).toFixed(2)], [533.31, 87.5], 'entregado por partes suma los mismos centavos');
const enTreinta = await valor('select ($1::date + 30)::text', [hoy]);
igual(vistas[0].vence, enTreinta, 'vence según el plazo del pedido');
const devolverPedido = (id, lineas, tipo = 'devolucion', reorder = false) => valor(AJUSTAR, [E, id, tipo, 'motivo de prueba',
  J(lineas.map(([line_no, quantity]) => ({ line_no, quantity, restock: false, reorder }))), randomUUID()]);
await devolverPedido(partes[3], [[2, 1.3]]);
await devolverPedido(partes[3], [[2, 2.7]]);
igual(await pendiente(partes[3]), 121, 'devolver por partes devuelve todo el IVA de esa alícuota');
await devolverPedido(partes[3], [[1, 1]], 'anulacion');
igual(await pendiente(partes[3]), 0, 'anulada, no queda ni un centavo');
await cuadra('IVA');

// ---------- Recibo: varios medios, varias ventas ----------
const RECIBO = 'select public.ventas_registrar_recibo($1,$2::jsonb,$3)';
const recibo = (cliente, medios, aplicaciones = [], extra = {}) => [E, J({ cliente_id: cliente, medios, aplicaciones, ...extra }), randomUUID()];
const cliente = await nuevoCliente('Cliente Dos', { plazo_dias: 0 });
const diez = [];
for (let n = 0; n < 10; n += 1) diez.push(await vender(cliente, 1));
await dueno();
await db.exec('alter table public.ventas disable trigger sales_immutable');
await db.query('update public.ventas set vence_en=current_date-10 where id=$1', [diez[0]]);
await db.exec('alter table public.ventas enable trigger sales_immutable');
await como('cobrador');
const cheque = (numero, extra = {}) => ({ medio_pago: 'cheque', importe: 300, cheque: { banco: 'Banco Uno', numero, fecha_cobro: enTreinta, librador: 'Firma', librador_identificacion: '30-1', ...extra } });
const medios = [{ medio_pago: 'efectivo', importe: 200.5 }, { medio_pago: 'transferencia', importe: 449.5, referencia: 'T-1' }, cheque('001')];
const pagos = diez.map((venta_id, n) => ({ venta_id, importe: n === 9 ? 51 : 100 }));
await falla(RECIBO, recibo(cliente, medios, pagos), 'lo que sobra o falta se controla', 'Lo aplicado');
pagos[9].importe = 49; pagos[8].importe = 1;
const datosDiez = recibo(cliente, medios, pagos, { a_favor: 100 });
await falla(RECIBO, recibo(cliente, medios, pagos), 'lo que sobra se confirma', 'sin aplicar');
const r1 = await bien(RECIBO, datosDiez, 'un recibo de tres medios para diez ventas');
igual(await valor(RECIBO, datosDiez), r1, 'reintento: el mismo recibo');
await falla(RECIBO, [E, J({ ...JSON.parse(datosDiez[1]), nota: 'otra' }), datosDiez[2]], 'reintento con otros datos', 'otros datos');
igual([await pendiente(diez[0]), await pendiente(diez[8]), await pendiente(diez[9])], [0, 99, 51], 'cada venta recibe lo suyo');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 100 }], [{ venta_id: diez[8], importe: 99.01 }], { a_favor: 0.99 }), 'segundo cobro por más de lo que queda', 'quedan $ 99');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 100 }], [{ venta_id: diez[8], importe: 50 }, { venta_id: diez[8], importe: 50 }]), 'venta repetida', 'repetida');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 10 }], [{ venta_id: vPresu, importe: 10 }]), 'venta de otro cliente', 'no es de este cliente');
for (const importe of [0, -5, 1.005, 'x', null]) await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe }], []), `importe ${importe}`, 'Revisá');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'vale', importe: 5 }], [], { a_favor: 5 }), 'medio que no existe', 'medio de pago');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 5 }], [], { a_favor: 5, fecha: enTreinta }), 'fecha futura', 'futura');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 5, cuenta_id: caja }], [], { a_favor: 5 }), 'sin permiso de Finanzas no elige caja');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'pago_a_tercero', importe: 5 }], [], { a_favor: 5 }), 'pago a un tercero sin decir a quién', 'a quién');
await falla(RECIBO, recibo(cliente, [cheque('001')], [], { a_favor: 300 }), 'el mismo cheque dos veces', 'ya está cargado');
await falla(RECIBO, recibo(cliente, [cheque('')], [], { a_favor: 300 }), 'cheque sin número', 'hacen falta');
await falla(RECIBO, recibo(cliente, [cheque('9', { fecha_emision: enTreinta, fecha_cobro: hoy })], [], { a_favor: 300 }), 'cheque que se cobra antes de emitirse', 'fechas del cheque');
await cuadra('recibo');

// ---------- Cajas y cheques ----------
await como('jefa');
let cajas = await saldosCaja();
await falla(RECIBO, recibo(cliente, [{ ...cheque('002'), cuenta_id: banco }], [], { a_favor: 300 }), 'un cheque no entra al banco al recibirlo', 'no entra en una caja');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 5, cuenta_id: banco }], [], { a_favor: 5 }), 'efectivo en un banco', 'compatible');
await bien(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 40, cuenta_id: caja }, { medio_pago: 'transferencia', importe: 11, cuenta_id: banco }, { medio_pago: 'pago_a_tercero', importe: 9, referencia: 'Proveedor X, op 1' }], [{ venta_id: diez[9], importe: 51 }], { a_favor: 9 }), 'cobro repartido en caja y banco');
igual(await saldosCaja(), [['Banco', cajas[0][1] + 11], ['Caja', cajas[1][1] + 40]], 'cada medio entra en su cuenta; lo pagado a un tercero, en ninguna');
const cobroDe = (numero, medio) => interno(() => valor(`select c.id from public.ventas_cobros c join public.ventas_recibos r on r.id=c.recibo_id where r.empresa_id=$1 and r.numero=$2 and c.medio_pago=$3`, [E, numero, medio]));
const ASIGNAR = 'select public.assign_sale_payment_account($1,$2,$3)';
await falla(ASIGNAR, [E, await cobroDe(r1.numero + 1, 'pago_a_tercero'), banco], 'un pago a un tercero no se asigna a una caja', 'no pasa por la caja');
cajas = await saldosCaja();
await bien(ASIGNAR, [E, await cobroDe(r1.numero, 'cheque'), banco], 'el cheque se cobra y entra al banco');
igual([(await saldosCaja())[0][1] - cajas[0][1], await interno(() => valor("select estado from public.finanzas_cheques where numero='001'"))], [300, 'cobrado'], 'recién ahí suma en el banco');
espera((await filas('select note from public.treasury_activity($1)', [E])).some((x) => x.note === `Recibo Nº ${r1.numero} · Cliente Dos`), 'caja y bancos nombra el recibo');

// ---------- Saldo a favor, devolución y dinero devuelto ----------
const APLICAR = 'select public.ventas_aplicar_a_favor($1,$2,$3::jsonb,$4)';
const CUENTA = 'select public.ventas_cuenta_cliente($1,$2)';
const DEVOLVER = 'select public.ventas_devolver_dinero($1,$2,$3::jsonb,$4)';
const resumen = async (c) => { const x = await valor(CUENTA, [E, c]); return [x.pendiente, x.a_favor, x.senas, x.saldo]; };
igual(await resumen(cliente), [99, 109, 0, -10], 'debe 99 y tiene 109 a favor');
const claveAplicar = randomUUID();
await falla(APLICAR, [E, cliente, J([{ venta_id: diez[8], importe: 100 }]), randomUUID()], 'usar más que lo pendiente', 'quedan $ 99');
await bien(APLICAR, [E, cliente, J([{ venta_id: diez[8], importe: 99 }]), claveAplicar], 'paga con el saldo a favor');
await bien(APLICAR, [E, cliente, J([{ venta_id: diez[8], importe: 99 }]), claveAplicar], 'el reintento no vuelve a usarlo');
igual(await resumen(cliente), [0, 10, 0, -10], 'quedan 10 a favor');
await devolver(diez[0], 0.4);
igual(await resumen(cliente), [0, 50, 0, -50], 'lo devuelto de una venta pagada queda a favor');
igual(await credito(diez[0]), [60, 100, 0, 40], 'la venta muestra lo que dejó a favor');
const nueva = await vender(cliente, 1);
await falla(APLICAR, [E, cliente, J([{ venta_id: nueva, importe: 60 }]), randomUUID()], 'usar más que lo que hay a favor', 'no alcanza');
igual(await pendiente(nueva), 100, 'el intento rechazado no deja nada a medias');
const dinero = (importe, extra = {}) => J({ importe, medio_pago: 'efectivo', cuenta_id: caja, motivo: 'pidió su dinero', ...extra });
await falla(DEVOLVER, [E, cliente, dinero(50.01), randomUUID()], 'devolver más que lo que hay a favor', 'supera');
await falla(DEVOLVER, [E, cliente, dinero(10, { cuenta_id: null }), randomUUID()], 'con Finanzas hay que elegir la caja', 'de qué cuenta');
cajas = await saldosCaja();
const claveDinero = randomUUID();
const dev = await bien(DEVOLVER, [E, cliente, dinero(30), claveDinero], 'devuelve 30');
igual(await valor(DEVOLVER, [E, cliente, dinero(30), claveDinero]), dev, 'reintento: la misma devolución');
igual([(await saldosCaja())[1][1] - cajas[1][1], await resumen(cliente)], [-30, [100, 20, 0, 80]], 'sale una sola vez de la caja');
await cuadra('a favor');

// ---------- Anular ----------
const ANULAR = 'select public.ventas_anular_recibo($1,$2,$3)';
await falla(ANULAR, [E, r1.recibo_id, 'motivo de prueba'], 'no se anula un recibo con dinero devuelto', 'no puede anularse');
await como('cobrador');
await falla(ANULAR, [E, r1.recibo_id, 'no'], 'anular sin motivo', 'motivo');
const r2 = await bien(RECIBO, recibo(cliente, [cheque('003'), { medio_pago: 'efectivo', importe: 5 }], [{ venta_id: nueva, importe: 100 }], { a_favor: 205 }), 'recibo para anular');
const detalle = await valor('select public.ventas_detalle_recibo($1,$2)', [E, r2.recibo_id]);
igual([detalle.medios.length, detalle.ventas.map((v) => v.importe), detalle.a_favor, detalle.medios.find((m) => m.cheque).cheque.numero, 'solicitud_datos' in detalle], [2, [100], 205, '003', false], 'detalle del recibo');
await falla('select public.reverse_sale_payment($1,$2,$3)', [E, await cobroDe(r2.numero, 'cheque'), 'motivo de prueba'], 'no se anula un medio suelto', 'inexistente');
await bien(ANULAR, [E, r2.recibo_id, 'cheque rechazado'], 'anula el recibo entero');
igual([await pendiente(nueva), (await resumen(cliente))[1], (await valor('select public.ventas_detalle_recibo($1,$2)', [E, r2.recibo_id])).ventas.length], [100, 20, 1], 'la venta vuelve a deberse');
await falla(ANULAR, [E, r2.recibo_id, 'motivo de prueba'], 'anular dos veces', 'ya fue anulado');
await bien(RECIBO, recibo(cliente, [cheque('003')], [], { a_favor: 300 }), 'el cheque de un recibo anulado se puede cargar de nuevo');
const conCaja = await interno(() => valor(`select r.id from public.ventas_recibos r where r.numero=$1 and r.empresa_id=$2`, [r1.numero + 1, E]));
await falla(ANULAR, [E, conCaja, 'motivo de prueba'], 'lo que entró en una caja lo anula Finanzas');
await como('jefa');
cajas = await saldosCaja();
await bien(ANULAR, [E, conCaja, 'motivo de prueba'], 'Finanzas anula un recibo que entró en dos cuentas');
igual(await saldosCaja(), [['Banco', cajas[0][1] - 11], ['Caja', cajas[1][1] - 40]], 'y sale de las dos');
await cuadra('anulaciones');

// ---------- Señas ----------
const s = await nuevoCliente('Cliente Seña');
const conSena = await pedir(s, [[A, 10, 100]], { marca: 'presupuesto', anticipo_porcentaje: 50 });
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 5 }], [], { a_favor: 5, pedido_id: conSena }), 'seña con el pedido de otro cliente', 'pedido abierto');
await bien(RECIBO, recibo(s, [{ medio_pago: 'efectivo', importe: 500, cuenta_id: caja }], [], { a_favor: 500, pedido_id: conSena }), 'seña de 500');
igual(await resumen(s), [0, 500, 500, -500], 'la seña queda guardada');
const cuentaS = await valor(CUENTA, [E, s]);
igual([cuentaS.pedidos[0].anticipo_importe, cuentaS.pedidos[0].sena_recibida], [500, 500], 'el pedido muestra el anticipo y lo recibido');
const aparte = await vender(s, 1);
await falla(APLICAR, [E, s, J([{ venta_id: aparte, importe: 100 }]), randomUUID()], 'la seña no paga otra venta', 'no alcanza');
await falla(DEVOLVER, [E, s, dinero(10), randomUUID()], 'la seña de un pedido abierto no se devuelve', 'supera');
const e1 = await entregar(conSena, [[1, 4]]);
igual([await pendiente(e1), (await resumen(s))[2]], [0, 100], 'la primera entrega se paga con la seña');
const e2 = await entregar(conSena, [[1, 3]]);
igual(await pendiente(e2), 200, 'la segunda usa lo que quedaba');
await devolverPedido(e1, [[1, 4]], 'anulacion', true);
igual((await resumen(s))[2], 400, 'anular la entrega devuelve la seña al pedido');
await valor('select public.ventas_cancelar_pedido($1,$2,$3)', [E, conSena, 'motivo de prueba']);
igual((await resumen(s)).slice(1, 3), [400, 0], 'cancelado el pedido, la seña queda a favor');
await bien(APLICAR, [E, s, J([{ venta_id: aparte, importe: 100 }, { venta_id: e2, importe: 200 }]), randomUUID()], 'y ahora paga otras ventas');
await cuadra('señas');

// ---------- Límite de crédito ----------
const l = await nuevoCliente('Con límite', { limite_credito: 250 });
const REVISAR = 'select public.ventas_revisar_pedido($1,$2::jsonb)';
const motivos = async (marca) => (await valor(REVISAR, [E, J({ cliente_id: l, marca, lineas: [{ item_id: A, cantidad: 2.5 }] })])).motivos.map((m) => m.tipo);
igual([await motivos('presupuesto'), await motivos('con_factura')], [[], ['limite']], 'el límite mira lo que se va a cobrar');
await valor(RECIBO, recibo(l, [{ medio_pago: 'otro', importe: 60 }], [], { a_favor: 60 }));
igual(await motivos('con_factura'), [], 'lo que tiene a favor agranda lo disponible');

// ---------- Permisos ----------
const mio = await nuevoCliente('Del vendedor');
await interno(() => db.query('update public.ventas_clientes set vendedor_id=$2 where id=$1', [mio, usuarios.vendedor]));
await vender(mio, 1);
await como('vendedor');
const propia = await vender(cliente, 1);
igual((await valor(CUENTA, [E, mio])).saldo, 100, 'el vendedor ve la cuenta de su cliente, aunque la venta la cargó otro');
const parcial = await valor(CUENTA, [E, cliente]);
igual([parcial.completa, parcial.pendientes.map((x) => x.venta_id), 'saldo' in parcial, 'movimientos' in parcial], [false, [propia], false, false], 'de un cliente sin asignar ve solo sus ventas');
await falla(RECIBO, recibo(mio, [{ medio_pago: 'efectivo', importe: 5 }], [], { a_favor: 5 }), 'el vendedor no cobra');
await falla(APLICAR, [E, mio, '[]', randomUUID()], 'el vendedor no usa saldos a favor');
await falla(ANULAR, [E, r1.recibo_id, 'motivo de prueba'], 'el vendedor no anula');
await falla(DEVOLVER, [E, mio, dinero(5), randomUUID()], 'el vendedor no devuelve dinero');
await falla('select public.ventas_detalle_recibo($1,$2)', [E, r1.recibo_id], 'no ve recibos de otros', 'inexistente');
igual((await filas('select id from public.ventas_recibos')).length, 0, 'no lee recibos ajenos directo');
const DEUDORES = 'select public.ventas_pagina_deudores($1,$2,$3,$4,$5,$6,$7)';
igual((await valor(DEUDORES, [E, '', 'todos', null, null, 0, 25])).filas.map((x) => [x.nombre, x.saldo]).sort(), [['Cliente Dos', 100], ['Del vendedor', 100]], 'su lista de deudores');
await como('otro');
await falla(CUENTA, [E, mio], 'otro vendedor no ve ese cliente', 'inexistente');
await como('consulta');
await bien(CUENTA, [E, cliente], 'quien consulta ve la cuenta');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 5 }], [], { a_favor: 5 }), 'quien consulta no cobra');
for (const tabla of ['ventas_aplicaciones', 'finanzas_cheques']) await falla(`select count(*) from public.${tabla}`, [], `${tabla} no se lee directo`);
await falla(`select solicitud_datos from public.ventas_recibos limit 1`, [], 'los datos crudos del recibo no se leen');
await como('cobrador');
await falla(`update public.ventas_recibos set importe=1`, [], 'un recibo no se edita directo');
await falla(`insert into public.ventas_aplicaciones(empresa_id,recibo_id,venta_id,importe,origen,autor_id) values ($1,$2,$3,1,'cobro',$4)`, [E, r1.recibo_id, nueva, usuarios.cobrador], 'no se aplica dinero directo');
await falla(DEVOLVER, [E, cliente, dinero(5), randomUUID()], 'con Finanzas, devolver dinero pide permiso de caja');
await dueno();
await falla(`update public.ventas_recibos set importe=1 where id=$1`, [r1.recibo_id], 'ni la base deja cambiar un recibo', 'no se modifica');
await falla(`delete from public.finanzas_cheques`, [], 'ni borrar un cheque', 'no se borra');
await falla(`insert into public.ventas_aplicaciones(empresa_id,recibo_id,venta_id,importe,origen,autor_id) values ($1,$2,$3,99999,'cobro',$4)`, [E, r1.recibo_id, nueva, usuarios.jefa], 'última barrera: más que el recibo', 'saldo disponible');

// ---------- Empresa sin Finanzas ni Stock, y otra empresa ----------
await como('ajena');
const Z = await valor("select public.create_company('Empresa B')");
await falla(CUENTA, [E, cliente], 'otra empresa no ve cuentas');
await falla(RECIBO, recibo(cliente, [{ medio_pago: 'efectivo', importe: 5 }], [], { a_favor: 5 }), 'otra empresa no cobra');
await falla(DEUDORES, [E, '', 'todos', null, null, 0, 25], 'otra empresa no ve deudores');
await dueno();
await db.query(`update public.empresas set modulos='{"ventas":true}' where id=$1`, [Z]);
await como('ajena');
const cZ = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [Z, J({ nombre: 'Cliente B' })]);
const enZ = (lista) => [Z, ...lista.slice(1)];
await falla(RECIBO, enZ(recibo(cliente, [{ medio_pago: 'efectivo', importe: 5 }], [], { a_favor: 5 })), 'cliente de otra empresa', 'inexistente');
await falla(RECIBO, enZ(recibo(cZ, [{ medio_pago: 'efectivo', importe: 5 }], [{ venta_id: nueva, importe: 5 }])), 'venta de otra empresa', 'no es de este cliente');
await falla(ANULAR, [Z, r1.recibo_id, 'motivo de prueba'], 'recibo de otra empresa', 'inexistente');
await falla(RECIBO, enZ(recibo(cZ, [{ medio_pago: 'efectivo', importe: 5, cuenta_id: caja }], [], { a_favor: 5 })), 'sin Finanzas no hay caja');
await bien(RECIBO, enZ(recibo(cZ, [{ medio_pago: 'efectivo', importe: 80 }], [], { a_favor: 80 })), 'sin Finanzas cobra sin elegir caja');
await bien(DEVOLVER, [Z, cZ, dinero(30, { cuenta_id: null }), randomUUID()], 'y devuelve dinero sin caja');
igual((await valor(CUENTA, [Z, cZ])).saldo, -50, 'su cuenta corriente funciona');
await dueno();
await db.exec('set role anon');
await falla(CUENTA, [E, cliente], 'sin sesión', 'permission denied');

// ---------- Al azar: la cuenta siempre cierra ----------
await como('jefa');
let semilla = 20261229;
const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor((semilla / 2147483648) * n); };
const pesos = (max) => (1 + azar(Math.max(1, Math.round(max * 100)))) / 100;
const grupo = [await nuevoCliente('Azar 1'), await nuevoCliente('Azar 2')];
const suma = { hechas: 0, rechazadas: 0 };
const pedidosAzar = [];
for (let n = 0; n < 260; n += 1) {
  const c = grupo[azar(2)];
  const cuenta = await valor(CUENTA, [E, c]);
  const debe = cuenta.pendientes;
  try {
    const que = azar(9);
    if (que === 0) await vender(c, pesos(5), ['pendiente'], B, 33.33);
    else if (que === 1) { const p = await pedir(c, [[A, 3, 100], [B, pesos(9), 33.33]], { marca: azar(2) ? 'con_factura' : 'presupuesto' }); pedidosAzar.push([p, c]); }
    else if (que === 2 && pedidosAzar.length) await entregar(pedidosAzar[azar(pedidosAzar.length)][0], [[1, 1], [2, pesos(2)]]);
    else if (que === 3 && pedidosAzar.length) { const [p, dueño] = pedidosAzar[azar(pedidosAzar.length)]; const m = pesos(200); await valor(RECIBO, recibo(dueño, [{ medio_pago: 'otro', importe: m }], [], { a_favor: m, pedido_id: p })); }
    else if (que === 4 || que === 5) {
      const elegidas = debe.slice(0, azar(4)).map((x) => ({ venta_id: x.venta_id, importe: azar(3) ? x.pendiente : pesos(x.pendiente) }));
      const extra = azar(3) ? 0 : pesos(40);
      const total = +(elegidas.reduce((a, x) => a + x.importe, 0) + extra).toFixed(2);
      const parte = +(total / 3).toFixed(2);
      if (parte > 0) await valor(RECIBO, recibo(c, [{ medio_pago: 'efectivo', importe: parte, cuenta_id: caja }, { medio_pago: 'tarjeta', importe: +(total - parte).toFixed(2) }], elegidas, { a_favor: extra }));
    } else if (que === 6 && debe.length) await valor(APLICAR, [E, c, J([{ venta_id: debe[0].venta_id, importe: pesos(debe[0].pendiente) }]), randomUUID()]);
    else if (que === 7) {
      const v = (await interno(() => filas(`select v.id, v.pedido_id, l.linea, l.cantidad - (select coalesce(sum(x.cantidad),0) from public.ventas_ajustes_lineas x where x.venta_id=v.id and x.venta_linea=l.linea) q
        from public.ventas v join public.ventas_lineas l on l.venta_id=v.id where v.cliente_id=$1 order by v.numero desc, l.linea desc limit 6`, [c])))[azar(6)];
      if (v && Number(v.q) > 0) await valor(AJUSTAR, [E, v.id, 'devolucion', 'motivo de prueba', J([{ line_no: v.linea, quantity: azar(2) ? Number(v.q) : +(Number(v.q) / 2).toFixed(4), restock: false, ...(v.pedido_id ? { reorder: Boolean(azar(2)) } : {}) }]), randomUUID()]);
    } else if (que === 8) {
      const r = await interno(() => filas('select id from public.ventas_recibos where cliente_id=$1 and anulado_en is null order by numero desc limit 5', [c]));
      if (azar(2) && r.length) await valor(ANULAR, [E, r[azar(r.length)].id, 'motivo de prueba']);
      else await valor(DEVOLVER, [E, c, dinero(pesos(30)), randomUUID()]);
    }
    suma.hechas += 1;
  } catch (error) {
    if (!/supera|no alcanza|no puede anularse|pendiente|quedan|Ese pedido|pedido abierto/.test(error.message)) fallas.push(`al azar ${n}: ${error.code} ${error.message}`);
    suma.rechazadas += 1;
  }
  if (n % 10 === 9) await cuadra(`al azar ${n}`);
}
espera(suma.hechas > 150, `al azar: solo ${suma.hechas} operaciones hechas`);
const extracto = await valor(CUENTA, [E, grupo[0]]);
igual(extracto.movimientos[0]?.saldo, extracto.saldo, 'el último renglón del resumen es el saldo');

// ---------- Listas grandes ----------
await dueno();
await db.query(`insert into public.ventas_clientes(empresa_id,nombre) select $1, 'Deudor '||lpad(n::text,3,'0') from generate_series(1,220) n`, [E]);
await db.query(`insert into public.ventas(empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,vence_en)
  select c.empresa_id, 100000+row_number() over(), gen_random_uuid(), '{}', c.id, c.nombre, '', 'venta de prueba', 10*n, $2, current_date-n+10
  from public.ventas_clientes c cross join generate_series(1,20) n where c.empresa_id=$1 and c.nombre like 'Deudor %'`, [E, usuarios.jefa]);
await como('jefa');
let reloj = Date.now();
const pagina = await valor(DEUDORES, [E, '', 'todos', null, null, 0, 25]);
const demora = Date.now() - reloj;
espera(pagina.total_filas >= 220 && pagina.filas.length === 25, `220 deudores en páginas: ${pagina.total_filas}`);
espera(pagina.filas.every((x, n, t) => x.vencido > 0 && (n === 0 || x.vence_primero >= t[n - 1].vence_primero)), 'lo vencido hace más tiempo va primero');
igual((await valor(DEUDORES, [E, 'deudor 007', 'vencidos', null, null, 0, 25])).filas.map((x) => [x.nombre, x.pendiente, x.ventas]), [['Deudor 007', 2100, 20]], 'busca un cliente');
espera((await valor(DEUDORES, [E, '', 'todos', 'con_factura', null, 0, 25])).por_marca.every((x) => x.marca === 'con_factura'), 'filtra por marca');
espera((await valor(DEUDORES, [E, '', 'todos', null, usuarios.vendedor, 0, 25])).filas.every((x) => x.a_favor === 0), 'filtra por vendedor');
await falla(DEUDORES, [E, '', 'cualquiera', null, null, 0, 25], 'filtro inventado', 'inválido');
reloj = Date.now();
await bien('select public.erp_operational_dashboard($1)', [E], 'tablero');
await bien('select public.erp_dashboard($1)', [E], 'inicio');
const demoraTablero = Date.now() - reloj;

// ---------- Deshacer ----------
await dueno();
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('no se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay cobros nuevos');
const limpia = await crearBase({ mostrar: false, hasta: '023' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const original = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== original, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
igual(await huella(), original, 'deshacer deja la estructura igual que antes');

console.log(`Cobranzas: ${ok} correctas, ${fallas.length} fallas (al azar: ${suma.hechas} hechas y ${suma.rechazadas} rechazadas; la cuenta se revisó ${vueltas} veces; 4400 ventas: deudores ${demora} ms, tableros ${demoraTablero} ms)`);
if (fallas.length) { console.log(fallas.join('\n')); process.exitCode = 1; }
