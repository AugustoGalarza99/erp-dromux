// Entregas y devoluciones de pedidos (023), en la base local: por partes, con lotes, sin doble descuento ni doble
// devolución, permisos, empresa sin Stock y 200 renglones.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '023_ventas_entregas_y_devoluciones.sql';
const db = await crearBase({ mostrar: false, hasta: '023' });
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');
const usuarios = Object.fromEntries(['jefa', 'vendedor', 'otro', 'despacho', 'consulta', 'ajena'].map((n) => [n, randomUUID()]));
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

// ---------- Empresa, roles y productos ----------
const controles = await filas(leer(`cambios/comprobaciones/${CAMBIO}`));
espera(controles.length === 7 && controles.every((c) => c.correcto === true), `comprobación 023: ${J(controles)}`);
await como('jefa');
const E = await valor("select public.create_company('Empresa A')");
await dueno();
await db.query(`update public.empresas set modulos='{"stock":true,"produccion":true,"compras":true,"ventas":true,"finanzas":true,"reportes":true}' where id=$1`, [E]);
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
// Quien despacha: entrega lo de todos y no ve pedidos con precios ni mueve stock a mano.
await rol('despacho', { inicio: 'ver', ventas_entregas: 'ver crear', ventas_de_todos: 'ver' });
await rol('consulta', { inicio: 'ver', ventas_pedidos: 'ver', ventas_de_todos: 'ver', ventas_entregas: 'ver' });

await como('jefa');
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
const item = async (codigo, extra = {}, precio = 100) => {
  const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({
    codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado', unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '',
    stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: '', precio_venta_ars: '', activo: 'true', ...extra })]);
  await valor('select public.erp_set_finished_product_price($1,$2,$3)', [E, id, precio]);
  return id;
};
const nuevoDeposito = (codigo, nombre) => valor('insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,$2,$3) returning id', [E, codigo, nombre]);
const D = await nuevoDeposito('central', 'Central');
const D2 = await nuevoDeposito('norte', 'Norte');
const MOVER = `select public.post_stock_operation($1,$2,$3,null,$4,$5,'movimiento de prueba',$6,$7,$8)`;
const mover = (id, tipo, cantidad, deposito = D, lote = null, vence = null) => [E, id, deposito, tipo, cantidad, randomUUID(), lote, vence];
const cliente = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre: 'Cliente Uno', direccion: 'Calle 1' })]);
const CREAR = 'select public.ventas_crear_pedido($1,$2::jsonb,$3)';
const ENTREGAR = 'select public.ventas_entregar_pedido($1,$2,$3::jsonb,$4)';
const AJUSTAR = 'select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)';
const CANCELAR = 'select public.ventas_cancelar_pedido($1,$2,$3)';
const PREPARAR = 'select public.ventas_preparar_entrega($1,$2)';
const pedir = (lineas, extra = {}) => valor(CREAR, [E, J({ cliente_id: cliente, direccion_entrega: 'Calle 1',
  lineas: lineas.map(([i, cantidad, precio = 100]) => ({ item_id: i, cantidad, precio_esperado: precio })), ...extra }), randomUUID()]);
const sale = (linea, cantidad, deposito_id = D, lote = null) => ({ linea, cantidad, deposito_id, lote });
const entrega = (pedido, lineas, extra = {}, solicitud = randomUUID()) => [E, pedido, J({ lineas, ...extra }), solicitud];
const vuelve = (line_no, quantity, restock, reorder) => ({ line_no, quantity, restock, reorder });
const ajuste = (venta, tipo, lineas, solicitud = randomUUID()) => [E, venta, tipo, 'motivo de prueba', J(lineas), solicitud];
const quien = async () => valor(`select current_setting('request.jwt.claim.sub')`);
// Lee como dueño y vuelve a la persona que estaba.
async function interno(leerDatos) {
  const id = await quien();
  await dueno();
  const r = await leerDatos();
  await db.exec(`set request.jwt.claim.sub = '${id}'; set role authenticated;`);
  return r;
}
const linea = (pedido, n = 1) => interno(async () => {
  const x = (await filas('select cantidad_pendiente p, cantidad_reservada r, cantidad_entregada e from public.ventas_pedidos_lineas where pedido_id=$1 and linea=$2', [pedido, n]))[0];
  return [Number(x.p), Number(x.r), Number(x.e)];
});
const estado = (pedido) => interno(() => valor('select estado from public.ventas_pedidos where id=$1', [pedido]));
const stock = (id) => interno(async () => Number(await valor('select coalesce(sum(cantidad),0) from public.stock_saldos where item_id=$1', [id])));
// Lo que nunca puede fallar: cada renglón cuadra, nada apartado sin existencia y un solo movimiento por renglón.
const cuadra = (texto) => interno(async () => {
  igual((await filas(leer(`cambios/comprobaciones/${CAMBIO}`))).filter((c) => !c.correcto), [], `${texto}: el pedido cuadra`);
  igual(await filas(`select i.codigo from public.stock_items i where i.usa_lotes = false and not i.stock_infinito
    and private.ventas_reservado(i.empresa_id, i.id) > private.stock_utilizable(i.empresa_id, i.id)`), [], `${texto}: nada apartado sin existencia`);
  igual(await filas(`select i.codigo from public.stock_items i where not i.stock_infinito and i.empresa_id = $1
    and coalesce((select sum(cantidad) from public.stock_saldos b where b.item_id = i.id), 0) <>
      coalesce((select sum(o.cantidad) from public.stock_operaciones o where o.item_id = i.id and o.tipo = 'ingreso' and o.nota = 'movimiento de prueba'), 0)
      - coalesce((select sum(o.cantidad) from public.stock_operaciones o where o.item_id = i.id and o.tipo = 'egreso' and o.nota = 'movimiento de prueba'), 0)
      - coalesce((select sum(l.cantidad) from public.ventas_lineas l where l.item_id = i.id and l.operacion_stock_id is not null), 0)
      + coalesce((select sum(a.cantidad) from public.ventas_ajustes_lineas a join public.ventas_lineas l on l.venta_id = a.venta_id and l.linea = a.venta_linea
          where l.item_id = i.id and a.reingresado), 0)`, [E]), [], `${texto}: el stock es lo que entró menos lo entregado más lo devuelto`);
});

// ---------- Entregar por partes ----------
const A = await item('A');
await valor(MOVER, mover(A, 'ingreso', 10));
await como('vendedor');
const uno = await pedir([[A, 10]]);
await como('otro');
await falla(PREPARAR, [E, uno], 'otro vendedor no prepara un pedido ajeno', 'inexistente');
await falla(ENTREGAR, entrega(uno, [sale(1, 1)]), 'otro vendedor no entrega un pedido ajeno', 'inexistente');
await como('consulta');
await falla(ENTREGAR, entrega(uno, [sale(1, 1)]), 'quien solo consulta no entrega');
await como('despacho');
let hoja = await bien(PREPARAR, [E, uno], 'quien despacha prepara la entrega');
igual([hoja.lineas[0].pendiente, hoja.lineas[0].apartada, hoja.lineas[0].se_puede_entregar, hoja.lineas[0].ubicaciones], [10, 10, 10,
  [{ disponible: 10, deposito_id: D, lote_codigo: null, vencimiento: null, deposito_nombre: 'Central' }]], 'qué hay y dónde está');
espera(!/precio|total|importe|costo/.test(J(hoja)), 'la hoja de entrega no lleva precios ni costos');
igual((await filas('select id from public.ventas_pedidos')).length, 0, 'quien despacha no lee pedidos directo');
await falla(MOVER, mover(A, 'egreso', 1), 'quien despacha no mueve stock a mano');
await falla('select public.ventas_detalle_pedido($1,$2)', [E, uno], 'quien despacha no ve el pedido con precios');
const clave = randomUUID();
const e1 = await bien(ENTREGAR, entrega(uno, [sale(1, 6)], { destinatario: 'Ana Pérez', nota: 'por la mañana' }, clave), 'entrega 6 de 10');
igual(await linea(uno), [4, 4, 6], 'quedan 4 pendientes y apartadas');
igual(await stock(A), 4, 'salieron 6 del stock');
igual(await valor(ENTREGAR, entrega(uno, [sale(1, 6)], { destinatario: 'Ana Pérez', nota: 'por la mañana' }, clave)), e1, 'reintento: misma entrega y mismo remito');
igual([await stock(A), await linea(uno)], [4, [4, 4, 6]], 'el reintento no descuenta de nuevo');
await falla(ENTREGAR, entrega(uno, [sale(1, 5)], {}, clave), 'reintento con otros datos', 'otros datos');
await falla(ENTREGAR, entrega(uno, [sale(1, 6)]), 'segunda entrega igual, con otra solicitud', 'quedan 4 por entregar');
await falla(ENTREGAR, entrega(uno, [sale(1, 2), sale(1, 2)]), 'mismo renglón y depósito dos veces', 'repetido');
await falla(ENTREGAR, entrega(uno, [sale(1, 3), sale(1, 2, D2)]), 'la suma de dos depósitos también cuenta', 'quedan 4 por entregar');
await falla(ENTREGAR, entrega(uno, [sale(1, 1, D2)]), 'depósito sin existencia', 'insuficiente');
await falla(ENTREGAR, entrega(uno, [sale(1, 1, null)]), 'sin depósito', 'de qué depósito');
await falla(ENTREGAR, entrega(uno, [sale(2, 1)]), 'renglón que no existe', 'no es de este pedido');
for (const mala of [0, -1, 1.0000001, null, 'x']) await falla(ENTREGAR, entrega(uno, [sale(1, mala)]), `cantidad ${mala}`, 'cantidades entregadas');
await falla(ENTREGAR, entrega(uno, []), 'entrega vacía', 'entre 1 y 500');
igual([await stock(A), await linea(uno), await estado(uno)], [4, [4, 4, 6], 'confirmado'], 'los intentos rechazados no dejan nada a medias');
await cuadra('entrega parcial');

const v1 = await interno(async () => (await filas('select * from public.ventas where id=$1', [e1.venta_id]))[0]);
igual([v1.autor_id, v1.entregado_por, v1.pedido_id, Number(v1.total)], [usuarios.vendedor, usuarios.despacho, uno, 600], 'la venta es del vendedor y dice quién despachó');
const remito1 = await interno(async () => (await filas('select tipo, venta_id, destinatario, direccion_entrega, nota, estado from public.stock_remitos where id=$1', [e1.remito_id]))[0]);
igual(remito1, { tipo: 'venta', venta_id: e1.venta_id, destinatario: 'Ana Pérez', direccion_entrega: 'Calle 1', nota: `Pedido Nº ${hoja.numero} · por la mañana`, estado: 'emitido' }, 'remito unido a su pedido');
await falla('select public.issue_sale_delivery_note($1,$2,$3,$4,$5::jsonb,$6)', [E, e1.venta_id, 'Ana Pérez', 'segundo', J([{ line_no: 1, quantity: 1 }]), randomUUID()], 'no se hace otro remito por lo mismo', 'supera el saldo');
await como('vendedor');
igual((await filas('select id from public.ventas where id=$1', [e1.venta_id])).length, 1, 'el vendedor ve la entrega de su pedido');
let d = await valor('select public.ventas_detalle_pedido($1,$2)', [E, uno]);
igual([d.entregas.length, d.entregas[0].total, d.entregas[0].remito_numero, d.lineas[0].cantidad_entregada], [1, 600, e1.remito_numero, 6], 'el pedido muestra sus entregas');
await como('otro');
igual((await filas('select id from public.ventas')).length, 0, 'otro vendedor no la ve');
await falla(MOVER, mover(A, 'egreso', 1), 'un vendedor no mueve stock a mano');

// Lo apartado de otro pedido no se toca; lo que le falta al propio se puede completar con lo libre.
await como('jefa');
const B = await item('B');
await valor(MOVER, mover(B, 'ingreso', 5));
const primero = await pedir([[B, 3]], { fecha_entrega: '2030-01-01' });
const segundo = await pedir([[B, 4]], { fecha_entrega: '2030-02-01' });
igual([await linea(primero), await linea(segundo)], [[3, 3, 0], [4, 2, 0]], 'dos pedidos por lo último que queda');
await falla(ENTREGAR, entrega(segundo, [sale(1, 3)]), 'no usa lo apartado de otro pedido', 'apartada');
hoja = await valor(PREPARAR, [E, segundo]);
igual(hoja.lineas[0].se_puede_entregar, 2, 'avisa hasta cuánto se puede');
await bien(ENTREGAR, entrega(segundo, [sale(1, 2)]), 'entrega lo suyo');
igual([await linea(primero), await linea(segundo)], [[3, 3, 0], [2, 0, 2]], 'el otro pedido conserva lo apartado');
await bien(ENTREGAR, entrega(primero, [sale(1, 3)]), 'el otro pedido entrega completo');
igual([await estado(primero), await linea(primero), await stock(B)], ['entregado', [0, 0, 3], 0], 'pedido entregado');
await falla(ENTREGAR, entrega(primero, [sale(1, 1)]), 'entregado: no se entrega más', 'nada pendiente');
await falla(CANCELAR, [E, primero, 'ya no lo quiere'], 'entregado: no se cancela', 'ya se entregó');
await cuadra('dos pedidos');

// ---------- Devolver y anular ----------
const venta = async (pedido) => interno(() => valor('select id from public.ventas where pedido_id=$1 order by numero desc limit 1', [pedido]));
await falla(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [{ line_no: 1, quantity: 1, reorder: false }]), 'obliga a decir si vuelve al stock', 'vuelve al stock');
await falla(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [{ line_no: 1, quantity: 1, restock: true }]), 'obliga a decir si se vuelve a entregar', 'vuelve a entregar');
await falla(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [vuelve(1, 7, true, true)]), 'devolver más de lo entregado', 'supera');
await falla('select public.void_delivery_note($1,$2,$3)', [E, e1.remito_id, 'me equivoqué'], 'el remito de una entrega no se anula suelto', 'anulá la entrega');
const claveDevolucion = randomUUID();
const dev = await bien(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [vuelve(1, 2, true, true)], claveDevolucion), 'vuelven 2 y se entregan de nuevo');
igual([await linea(uno), await stock(A)], [[6, 6, 4], 6], 'vuelven al stock y al pedido, apartadas');
igual(await valor(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [vuelve(1, 2, true, true)], claveDevolucion)), dev, 'reintento: misma devolución');
await falla(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [vuelve(1, 2, true, false)], claveDevolucion), 'reintento con otra respuesta', 'otros datos');
igual([await linea(uno), await stock(A)], [[6, 6, 4], 6], 'el reintento no devuelve de nuevo');
await bien(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [vuelve(1, 1, false, false)]), 'vuelve 1 rota: ni al stock ni al pedido');
igual([await linea(uno), await stock(A)], [[6, 6, 3], 6], 'la rota no suma en ningún lado');
await falla(AJUSTAR, ajuste(e1.venta_id, 'devolucion', [vuelve(1, 4, true, true)]), 'entre todas no superan lo entregado', 'supera');
await falla(AJUSTAR, ajuste(e1.venta_id, 'anulacion', [vuelve(1, 2, true, true)]), 'anular es por todo lo que queda', 'toda la cantidad');
await bien(AJUSTAR, ajuste(e1.venta_id, 'anulacion', [vuelve(1, 3, true, true)]), 'anula el resto de la entrega');
igual([await linea(uno), await stock(A), await estado(uno)], [[9, 9, 0], 9, 'confirmado'], 'todo vuelve una sola vez');
await falla(AJUSTAR, ajuste(e1.venta_id, 'anulacion', [vuelve(1, 3, true, true)]), 'anular dos veces', 'ya está anulada');
igual(await interno(() => valor('select estado from public.stock_remitos where id=$1', [e1.remito_id])), 'anulado', 'el remito queda anulado con la entrega');
igual(Number(await interno(() => valor('select sum(credito_total) from public.ventas_ajustes where venta_id=$1', [e1.venta_id]))), 600, 'se acredita todo lo entregado, una vez');
await cuadra('devoluciones');
await bien(ENTREGAR, entrega(uno, [sale(1, 9)]), 'se entrega lo que volvió');
igual([await estado(uno), await linea(uno)], ['entregado', [0, 0, 9]], 'entregado otra vez');
await bien(AJUSTAR, ajuste(await venta(uno), 'devolucion', [vuelve(1, 1, true, true)]), 'devolución sobre un pedido ya entregado');
igual([await estado(uno), await linea(uno)], ['confirmado', [1, 1, 8]], 'se reabre por lo que hay que volver a entregar');
d = await valor('select public.ventas_detalle_pedido($1,$2)', [E, uno]);
igual(d.historial.map((h) => h.estado_nuevo), ['confirmado', 'entregado', 'confirmado'], 'historial del pedido');

// Cancelar lo que falta deja cerrado lo entregado.
await bien(CANCELAR, [E, uno, 'no quiere el resto'], 'cancela lo que falta');
igual([await estado(uno), await linea(uno), await stock(A)], ['cerrado', [0, 0, 8], 1], 'cerrado: lo entregado no cambia y se libera el resto');
await falla(ENTREGAR, entrega(uno, [sale(1, 1)]), 'cerrado: no se entrega', 'nada pendiente');
await bien(AJUSTAR, ajuste(await venta(uno), 'anulacion', [vuelve(1, 8, true, false)]), 'anula sin volver a entregar');
igual([await estado(uno), await stock(A)], ['cancelado', 9], 'sin nada entregado ni pendiente queda cancelado');
await cuadra('cierre');

// La mercadería de una entrega no vuelve al stock, pero el pedido se entrega de nuevo.
const C = await item('C');
await valor(MOVER, mover(C, 'ingreso', 8));
const roto = await pedir([[C, 4]]);
await valor(ENTREGAR, entrega(roto, [sale(1, 4)]));
await bien(AJUSTAR, ajuste(await venta(roto), 'devolucion', [vuelve(1, 4, false, true)]), 'llegó rota: se repone');
igual([await linea(roto), await stock(C)], [[4, 4, 0], 4], 'se aparta otra vez de lo que hay, sin reingresar la rota');

// Venta directa: sigue como antes.
const directa = await bien('select public.post_sale($1,$2,$3,$4::jsonb,$5)', [E, cliente, 'venta directa', J([{ item_id: A, warehouse_id: D, quantity: '1', expected_unit_price: 100 }]), randomUUID()], 'venta directa');
await falla(AJUSTAR, ajuste(directa, 'devolucion', [{ line_no: 1, quantity: 1 }]), 'venta directa: también obliga a decir si vuelve', 'vuelve al stock');
await falla(AJUSTAR, ajuste(directa, 'devolucion', [vuelve(1, 1, true, true)]), 'venta directa: no hay pedido al que volver', 'no salió de un pedido');
const rDirecta = await bien('select public.issue_sale_delivery_note($1,$2,$3,$4,$5::jsonb,$6)', [E, directa, 'Ana Pérez', 'remito', J([{ line_no: 1, quantity: 1 }]), randomUUID()], 'venta directa: remito aparte');
await bien('select public.void_delivery_note($1,$2,$3)', [E, rDirecta, 'mal hecho'], 'venta directa: su remito se anula');
await bien(AJUSTAR, ajuste(directa, 'anulacion', [{ line_no: 1, quantity: 1, restock: true }]), 'venta directa: se anula como siempre');
await cuadra('venta directa');

// ---------- Lotes y varios depósitos ----------
const L = await item('L', { seguir_lotes: 'true' });
await valor(MOVER, mover(L, 'ingreso', 5, D, 'L-1', '2031-01-01'));
await valor(MOVER, mover(L, 'ingreso', 5, D, 'L-2', '2030-01-01'));
await valor(MOVER, mover(L, 'ingreso', 2, D2, 'L-1', '2031-01-01'));
const conLote = await pedir([[L, 11], [A, 1]]);
hoja = await valor(PREPARAR, [E, conLote]);
igual(hoja.lineas[0].ubicaciones.map((u) => [u.lote_codigo, u.deposito_nombre, u.disponible]), [['L-2', 'Central', 5], ['L-1', 'Central', 5], ['L-1', 'Norte', 2]], 'primero lo que vence antes');
await falla(ENTREGAR, entrega(conLote, [sale(1, 1)]), 'sin lote', 'Elegí el lote');
await falla(ENTREGAR, entrega(conLote, [sale(1, 1, D, 'L-9')]), 'lote inexistente', 'Elegí el lote');
await falla(ENTREGAR, entrega(conLote, [sale(1, 6, D, 'L-2')]), 'más que lo que hay en el lote', 'insuficiente');
await falla(ENTREGAR, entrega(conLote, [sale(1, 2, D, 'l-2'), sale(1, 2, D, 'L-2')]), 'mismo lote escrito distinto', 'repetido');
const eLote = await bien(ENTREGAR, entrega(conLote, [sale(1, 5, D, 'l-2'), sale(1, 3, D, 'L-1'), sale(1, 2, D2, 'L-1'), sale(2, 1)]), 'un producto de dos lotes y dos depósitos');
igual([await linea(conLote), await linea(conLote, 2)], [[1, 1, 10], [0, 0, 1]], 'descuenta cada renglón');
const porLote = () => interno(async () => (await filas(`select l.codigo, b.deposito_id = $2 as central, b.cantidad::float8 c from public.stock_lotes_saldos b join public.stock_lotes l on l.id=b.lote_id
  where b.item_id=$1 order by 1, 2 desc`, [L, D])).map((x) => [x.codigo, x.central, x.c]));
igual(await porLote(), [['L-1', true, 2], ['L-1', false, 0], ['L-2', true, 0]], 'sale del lote y el depósito elegidos');
const lineasLote = await interno(() => filas('select linea, lote_codigo from public.ventas_lineas where venta_id=$1 order by linea', [eLote.venta_id]));
igual(lineasLote.map((x) => x.lote_codigo), ['L-2', 'L-1', 'L-1', null], 'el lote queda con su nombre exacto');
await bien(AJUSTAR, ajuste(eLote.venta_id, 'devolucion', [vuelve(3, 1, true, true)]), 'devuelve del segundo depósito');
igual(await porLote(), [['L-1', true, 2], ['L-1', false, 1], ['L-2', true, 0]], 'vuelve a su lote y a su depósito');
igual(await linea(conLote), [2, 2, 9], 'y al pedido');
await cuadra('lotes');
// Un lote apartado que venció: al preparar la entrega se vuelve a repartir (H-V03).
await dueno();
await db.exec('alter table public.stock_lotes disable trigger stock_lots_immutable');
await db.query(`update public.stock_lotes set vencimiento='2020-01-01' where item_id=$1`, [L]);
await db.exec('alter table public.stock_lotes enable trigger stock_lots_immutable');
await como('jefa');
hoja = await valor(PREPARAR, [E, conLote]);
igual([hoja.lineas[0].apartada, hoja.lineas[0].se_puede_entregar, hoja.lineas[0].ubicaciones], [0, 0, []], 'lo vencido deja de figurar apartado');
await falla(ENTREGAR, entrega(conLote, [sale(1, 1, D, 'L-1')]), 'no entrega un lote vencido', 'vencido');

// ---------- Centavos ----------
const M = await item('M', {}, 0.33);
await valor(MOVER, mover(M, 'ingreso', 100));
const centavos = await pedir([[M, 4.5, 0.33]]);
for (const c of [1.5, 1.5, 1.5]) await valor(ENTREGAR, entrega(centavos, [sale(1, c)]));
const suma = await interno(async () => (await filas('select (select sum(total) from public.ventas where pedido_id=$1)::float8 v, (select total_neto from public.ventas_pedidos where id=$1)::float8 p', [centavos]))[0]);
igual(suma.v, suma.p, 'entregado en partes suma lo mismo que el pedido');
const ultima = await venta(centavos);
for (const c of [0.5, 0.5, 0.5]) await bien(AJUSTAR, ajuste(ultima, 'devolucion', [vuelve(1, c, true, false)]), 'devolver de a poco');
igual(await interno(() => valor('select (v.total - (select sum(credito_total) from public.ventas_ajustes where venta_id=v.id))::float8 from public.ventas v where id=$1', [ultima])), 0, 'lo devuelto acredita exactamente lo cobrado');

// ---------- Deuda y reportes ----------
const deudor = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre: 'Cliente Dos', limite_credito: 5000 })]);
const N = await item('N');
await valor(MOVER, mover(N, 'ingreso', 50));
const cuenta = await valor(CREAR, [E, J({ cliente_id: deudor, lineas: [{ item_id: N, cantidad: 10, precio_esperado: 100 }] }), randomUUID()]);
const situacion = async () => { const s = await valor('select public.ventas_situacion_cliente($1,$2)', [E, deudor]); return [s.deuda, s.en_pedidos, s.disponible]; };
igual(await situacion(), [0, 1000, 4000], 'pedido sin entregar');
await valor(ENTREGAR, entrega(cuenta, [sale(1, 4)]));
igual(await situacion(), [400, 600, 4000], 'entregar pasa de pedido a deuda, sin contar dos veces');
await bien('select public.post_sale_payment($1,$2,400,$3,current_date,$4,$5,$6)', [E, await venta(cuenta), 'efectivo', '', '', randomUUID()], 'se cobra como cualquier venta');
igual(await situacion(), [0, 600, 4400], 'cobrado');
igual(Number((await filas('select outstanding from public.sale_receivables($1) where sale_id=$2', [E, await venta(cuenta)]))[0].outstanding), 0, 'aparece en Cobros');

// ---------- Recepción y listado ----------
await como('despacho');
const RECIBIO = 'select public.ventas_confirmar_recepcion($1,$2,$3)';
await falla(RECIBIO, [E, e1.remito_id, 'Juan'], 'remito anulado', 'anulado');
await bien(RECIBIO, [E, eLote.remito_id, 'Juan Gómez'], 'anota quién recibió');
await bien(RECIBIO, [E, eLote.remito_id, 'Juan Gómez'], 'anotarlo de nuevo no cambia nada');
await falla(RECIBIO, [E, eLote.remito_id, 'Otra persona'], 'no lo cambia sin gestionar');
await como('jefa');
await bien(RECIBIO, [E, eLote.remito_id, 'Juana Gómez'], 'quien gestiona lo corrige');
await como('otro');
await falla(RECIBIO, [E, eLote.remito_id, 'Intruso'], 'otro vendedor no confirma', 'inexistente');
igual((await filas('select id from public.ventas_pagina_entregas($1)', [E])).length, 0, 'cada vendedor ve solo lo suyo por entregar');
await como('despacho');
const lista = await filas('select * from public.ventas_pagina_entregas($1)', [E]);
espera(lista.length >= 4 && !/precio|total_neto|importe/.test(J(Object.keys(lista[0]))), 'lista por entregar, sin precios');
igual((await filas(`select id from public.ventas_pagina_entregas($1,'','listos')`, [E])).some((x) => x.id === conLote), false, 'lo que no tiene mercadería no figura listo');
espera((await filas(`select id from public.ventas_pagina_entregas($1,'','en_parte')`, [E])).some((x) => x.id === cuenta), 'entregado en parte');
await falla(`select * from public.ventas_pagina_entregas($1,'','otro')`, [E], 'filtro inválido', 'Filtro');
igual((await filas('select total, id from public.ventas_lineas l join public.ventas v on v.id=l.venta_id')).length, 0, 'quien despacha no lee precios por producto');
await como('jefa');
igual((await filas(`select con_entregas from public.ventas_pagina_pedidos($1,'','cerrado')`, [E])).length, 0, 'filtro cerrado');
espera((await filas(`select con_entregas from public.ventas_pagina_pedidos($1,'','entregado')`, [E])).every((x) => x.con_entregas), 'filtro entregado');

// ---------- Cotización, reserva apagada y stock sin control ----------
const cot = await valor(`select public.create_quote($1,$2,'','','','','',current_date + 30,'',true,$3::jsonb,$4,false,null)`, [E, cliente, J([{ item_id: N, quantity: '1', discount_percent: '0' }]), randomUUID()]);
const deCot = await valor(CREAR, [E, J({ cliente_id: cliente, presupuesto_id: cot, lineas: [{ item_id: N, cantidad: 1, precio_esperado: 100 }] }), randomUUID()]);
await valor(ENTREGAR, entrega(deCot, [sale(1, 1)]));
await falla(CREAR, [E, J({ cliente_id: cliente, presupuesto_id: cot, lineas: [{ item_id: N, cantidad: 1, precio_esperado: 100 }] }), randomUUID()], 'una cotización entregada no da otro pedido', 'ya tiene el pedido');
await falla("select public.set_quote_status($1,$2,'abierto')", [E, cot], 'ni se reabre', 'entregado');
await falla("select public.set_quote_status($1,$2,'aceptado')", [E, randomUUID()], 'mensaje con la palabra nueva', 'Cotización inexistente');
const I = await item('I', { stock_infinito: 'true' });
const sinControl = await pedir([[I, 5]]);
await bien(ENTREGAR, entrega(sinControl, [sale(1, 2)]), 'producto sin control de stock');
igual(await linea(sinControl), [3, 0, 2], 'descuenta lo pendiente una sola vez');
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ reserva_stock: false })]);
const O = await item('O');
await valor(MOVER, mover(O, 'ingreso', 5));
const libre = await pedir([[O, 5]]);
igual(await linea(libre), [5, 0, 0], 'con la reserva apagada no aparta');
await bien(ENTREGAR, entrega(libre, [sale(1, 5)]), 'con la reserva apagada entrega igual');
igual([await stock(O), await estado(libre)], [0, 'entregado'], 'y descuenta');
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ reserva_stock: true })]);
await cuadra('opciones');

// Una entrega no se lleva lo que ya tiene una orden de fabricación.
const F = await item('F');
const compuesto = await item('G');
await valor(MOVER, mover(F, 'ingreso', 10));
await dueno();
await db.query('update public.stock_items set costo_unitario_referencia=10 where id=$1', [F]);
await db.query('insert into public.produccion_formulas(empresa_id,producto_id,cantidad_base) values ($1,$2,1)', [E, compuesto]);
await db.query('insert into public.produccion_formulas_lineas(empresa_id,producto_id,componente_id,cantidad) values ($1,$2,$3,1)', [E, compuesto, F]);
await como('jefa');
await valor(`select public.create_production_job($1,$2,8,$3,null,'usa lo libre',$4)`, [E, compuesto, D, randomUUID()]);
const compite = await pedir([[F, 5]]);
igual(await linea(compite), [5, 2, 0], 'el pedido aparta lo que la orden dejó');
await falla(ENTREGAR, entrega(compite, [sale(1, 3)]), 'no se lleva lo de fabricación', 'insuficiente');
await bien(ENTREGAR, entrega(compite, [sale(1, 2)]), 'entrega solo lo suyo');
igual(Number(await interno(() => valor('select sum(cantidad_reservada) from public.produccion_ordenes_reservas where componente_id=$1', [F]))), 8, 'la orden conserva lo reservado');
// ---------- 200 renglones ----------
const muchos = [];
for (let n = 0; n < 200; n += 1) {
  const id = await item(`X${n}`);
  await valor(MOVER, mover(id, 'ingreso', 3));
  muchos.push(id);
}
const grande = await pedir(muchos.map((id) => [id, 2]));
let reloj = Date.now();
hoja = await valor(PREPARAR, [E, grande]);
const demoraHoja = Date.now() - reloj;
reloj = Date.now();
const eGrande = await bien(ENTREGAR, entrega(grande, muchos.map((_, n) => sale(n + 1, 1))), 'entrega de 200 renglones');
const demora = Date.now() - reloj;
igual([hoja.lineas.length, (await linea(grande, 200))], [200, [1, 1, 1]], '200 renglones');
reloj = Date.now();
await bien(AJUSTAR, ajuste(eGrande.venta_id, 'anulacion', muchos.map((_, n) => vuelve(n + 1, 1, true, true))), 'anula una entrega de 200 renglones');
const demoraAnular = Date.now() - reloj;
await cuadra('200 renglones');

// ---------- Otra empresa, sin módulos y sin sesión ----------
await como('ajena');
const Z = await valor("select public.create_company('Empresa B')");
await falla(PREPARAR, [E, cuenta], 'otra empresa no prepara');
await falla(ENTREGAR, entrega(cuenta, [sale(1, 1)]), 'otra empresa no entrega');
await falla(RECIBIO, [E, eLote.remito_id, 'Intruso'], 'otra empresa no confirma');
await falla('select * from public.ventas_pagina_entregas($1)', [E], 'otra empresa no lista');
await falla(AJUSTAR, ajuste(await venta(cuenta), 'devolucion', [vuelve(1, 1, true, true)]), 'otra empresa no devuelve');
await dueno();
await db.query(`update public.empresas set modulos='{"ventas":true}' where id=$1`, [Z]);
await como('ajena');
await falla(ENTREGAR, [Z, cuenta, J({ lineas: [sale(1, 1)] }), randomUUID()], 'pedido de otra empresa desde la propia', 'inexistente');
await falla(RECIBIO, [Z, eLote.remito_id, 'Intruso'], 'remito de otra empresa desde la propia', 'inexistente');
const uZ = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [Z]);
await dueno();
const pZ = await valor(`insert into public.stock_items(empresa_id,codigo,nombre,tipo_item,unidad_id,precio_venta_unitario) values ($1,'B1','Producto B','producto_terminado',$2,50) returning id`, [Z, uZ]);
await como('ajena');
const cZ = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [Z, J({ nombre: 'Cliente B' })]);
const pedidoZ = await valor(CREAR, [Z, J({ cliente_id: cZ, lineas: [{ item_id: pZ, cantidad: 3, precio_esperado: 50 }] }), randomUUID()]);
const eZ = await bien(ENTREGAR, [Z, pedidoZ, J({ lineas: [{ linea: 1, cantidad: 2 }] }), randomUUID()], 'sin Stock entrega sin depósito');
igual([await linea(pedidoZ), await interno(() => valor('select count(*)::int from public.stock_operaciones where empresa_id=$1', [Z]))], [[1, 0, 2], 0], 'marca lo entregado y no mueve stock');
await falla(AJUSTAR, [Z, eZ.venta_id, 'devolucion', 'motivo de prueba', J([vuelve(1, 1, true, true)]), randomUUID()], 'sin Stock no hay reingreso', 'no descontó stock');
await bien(AJUSTAR, [Z, eZ.venta_id, 'anulacion', 'motivo de prueba', J([vuelve(1, 2, false, true)]), randomUUID()], 'sin Stock anula');
igual(await linea(pedidoZ), [3, 0, 0], 'y vuelve a quedar pendiente');
await dueno();
await db.exec('set role anon');
await falla(ENTREGAR, entrega(cuenta, [sale(1, 1)]), 'sin sesión', 'permission denied');
await dueno();
await db.query('update public.empresas set activo=false where id=$1', [E]);
await como('despacho');
await falla(ENTREGAR, entrega(cuenta, [sale(1, 1)]), 'empresa suspendida');

// ---------- Deshacer ----------
await dueno();
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('no se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay entregas');
const limpia = await crearBase({ mostrar: false, hasta: '022' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const antes = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== antes, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
espera(await huella() === antes, 'deshacer deja la estructura igual que antes');

console.log(`Entregas: ${ok} correctas, ${fallas.length} fallas (200 renglones: preparar ${demoraHoja} ms, entregar ${demora} ms, anular ${demoraAnular} ms)`);
if (fallas.length) { console.log(fallas.join('\n')); process.exitCode = 1; }
