// Recepción de compras (018): órdenes largas (H-C01) y rol de compras (H-C02), en la base local.
// Primero reproduce los dos problemas sin el cambio; después lo aplica, lo prueba y lo deshace.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const db = await crearBase({ mostrar: false, hasta: '017' });
const leerCambio = (ruta) => readFileSync(fileURLToPath(new URL(`../cambios/${ruta}`, import.meta.url)), 'utf8');

const usuarios = Object.fromEntries(['jefa', 'compras', 'lector', 'soloOrdenes', 'ajena'].map((n) => [n, randomUUID()]));
for (const [nombre, id] of Object.entries(usuarios)) {
  await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${nombre.toLowerCase()}@ejemplo.test`]);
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
async function falla(sql, p, texto, patron) {
  try {
    await valor(sql, p);
    fallas.push(`${texto}: se permitió`);
  } catch (error) {
    if (patron && !`${error.code} ${error.message}`.includes(patron)) fallas.push(`${texto}: ${error.code} ${error.message}`);
    else ok += 1;
  }
}

await como('jefa');
const empresa = await valor("select public.create_company('Empresa A')");
await dueno();
await db.query(`update public.empresas set modulos = '{"stock":true,"produccion":true,"compras":true}' where id=$1`, [empresa]);
await como('jefa');

// Plantilla «Encargado de compras» (roleTemplates.js) y dos roles recortados.
const permisos = (lista) => J(Object.entries(lista).flatMap(([resource, acciones]) => (
  acciones.split(' ').map((action) => ({ resource, action })))));
const rol = async (usuario, nombre, lista) => {
  const creado = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)',
    [empresa, nombre, nombre.toLowerCase().replaceAll(' ', '_'), permisos(lista)]);
  await dueno();
  const id = await valor('select id from public.ajustes_roles where empresa_id=$1 and nombre=$2', [empresa, nombre]);
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)',
    [empresa, usuarios[usuario], id]);
  await como('jefa');
  return creado;
};
const PLANTILLA = {
  inicio: 'ver', compras_resumen: 'ver', compras_pedidos: 'ver crear editar gestionar',
  compras_ordenes: 'ver crear editar', compras_proveedores: 'ver crear editar', compras_cuentas: 'ver',
  items: 'ver', stock_saldos: 'ver crear', costos_materiales: 'ver',
};
await rol('compras', 'Compras', PLANTILLA);
await rol('lector', 'Consulta', { inicio: 'ver', compras_ordenes: 'ver', stock_saldos: 'ver crear' });
await rol('soloOrdenes', 'Ordenes', { inicio: 'ver', compras_ordenes: 'ver crear', stock_saldos: 'ver' });

const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,'un','Unidad','un','cantidad') returning id`, [empresa]);
const deposito = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre)
  values ($1,'central','Central') returning id`, [empresa]);
const proveedor = await valor(`insert into public.compras_proveedores(empresa_id,nombre)
  values ($1,'Proveedor Uno') returning id`, [empresa]);
const items = [];
for (let n = 1; n <= 200; n += 1) {
  items.push(await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [empresa, J({
    codigo: `M${n}`, nombre: `Material ${n}`, tipo: 'insumo', unit_id: unidad, category_id: null,
    codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false',
    costo_referencia_ars: '10', precio_venta_ars: '', activo: 'true',
  })]));
}
// Cada ítem de una orden necesita el precio del proveedor.
for (const item_id of items) {
  await valor('select public.save_supplier_quote($1,$2,$3,10,$4,$5,null,0,null,true)',
    [empresa, proveedor, item_id, '', 'ARS']);
}
const orden = await valor('select public.create_purchase_order_once($1,$2,$3,$4::jsonb,$5)', [empresa, proveedor,
  'orden larga', J(items.map((item_id) => ({ item_id, quantity: 2, unit_price: 10 }))), randomUUID()]);

const RECIBIR = 'select public.receive_purchase_order($1,$2,$3,$4,$5::jsonb)';
const linea = (numero, cantidad = 1) => ({
  line_no: numero, quantity: cantidad, warehouse_id: deposito, lot_code: null, expires_on: null,
});
const rango = (desde, hasta, cantidad) => Array.from({ length: hasta - desde + 1 }, (_, i) => linea(desde + i, cantidad));
const recibir = (lineas, solicitud = randomUUID()) => [empresa, orden, solicitud, 'recepción de prueba', J(lineas)];
const MOVER = 'select public.post_stock_operation($1,$2,$3,null,$4,$5,$6,$7,null,null)';
const movimiento = (tipo) => [empresa, items[0], deposito, tipo, 1, 'movimiento manual', randomUUID()];
const contar = async () => {
  await dueno();
  const r = (await filas(`select
    (select count(*)::int from public.compras_recepciones where empresa_id=$1) recepciones,
    (select count(*)::int from public.stock_operaciones where empresa_id=$1) operaciones,
    (select coalesce(sum(cantidad),0)::float from public.stock_saldos where empresa_id=$1) saldo`, [empresa]))[0];
  return r;
};

const definiciones = async () => {
  await dueno();
  return J((await filas(`select proname, proacl::text acl, pg_get_functiondef(oid) d from pg_proc
    where proname in ('receive_purchase_order','can_post_stock','can_receive_purchase') order by proname`))
    .map((f) => ({ ...f, d: f.d.replaceAll('\r', '') })));
};
const originales = await definiciones();

// Antes del cambio: los dos problemas.
await como('jefa');
await falla(RECIBIR, recibir([linea(100)]), 'antes: línea 100 rechazada', 'Línea de recepción inválida');
await como('compras');
await falla(RECIBIR, recibir([linea(1)]), 'antes: compras sin permiso', '42501');

await dueno();
await db.exec(leerCambio('018_compras_recepcion.sql'));
const control = await db.exec(leerCambio('comprobaciones/018_compras_recepcion.sql'));
espera(control[0].rows.length === 6 && control[0].rows.every((f) => f.ok), `comprobaciones: ${J(control[0].rows)}`);
espera(control[2].rows.length === 0, `nadie pierde el permiso: ${J(control[2].rows)}`);

// Rol de compras: recibe, incluidas las líneas 100 a 200, en una sola transacción.
await como('compras');
const solicitud = randomUUID();
const inicio = Date.now();
const primera = await valor(RECIBIR, recibir(rango(1, 200), solicitud));
console.log(`Recepción de 200 líneas: ${Date.now() - inicio} ms (base local en memoria)`);
espera(Boolean(primera), 'compras recibe 200 líneas');
espera(await valor(RECIBIR, recibir(rango(1, 200), solicitud)) === primera, 'reintento devuelve la misma recepción');
let n = await contar();
espera(n.recepciones === 1 && n.operaciones === 200 && n.saldo === 200, `un solo ingreso: ${J(n)}`);
espera(await valor('select estado from public.compras_ordenes where id=$1', [orden]) === 'parcial', 'queda parcial');

await como('compras');
await falla(RECIBIR, recibir([linea(150, 5)]), 'no supera lo pendiente', 'supera lo pendiente');
await falla(RECIBIR, recibir([linea(201)]), 'línea inexistente', 'Línea inexistente');
await falla(RECIBIR, recibir([linea(1000)]), 'línea de cuatro dígitos', 'Línea de recepción inválida');
// El permiso de recibir no abre los movimientos manuales, ni siquiera armando el contexto a mano.
await falla(MOVER, movimiento('ingreso'), 'compras no ingresa stock a mano', '42501');
await falla(MOVER, movimiento('egreso'), 'compras no egresa stock a mano', '42501');
await db.query("select set_config('dromux.purchase_receipt', $1, false)", [randomUUID()]);
await falla(MOVER, movimiento('ingreso'), 'contexto con recepción inexistente', '42501');
await dueno();
const anterior = await valor('select id from public.compras_recepciones where empresa_id=$1', [empresa]);
await como('compras');
await db.query("select set_config('dromux.purchase_receipt', $1, false)", [anterior]);
await falla(MOVER, movimiento('ingreso'), 'una recepción anterior propia no habilita ingresos', '42501');
await falla(MOVER, movimiento('egreso'), 'una recepción anterior propia no habilita egresos', '42501');
await db.exec("reset dromux.purchase_receipt");

// Ítems con lote y vencimiento, y de stock infinito, recibidos por el rol de compras.
await como('jefa');
const especial = async (codigo, lotes, infinito) => {
  const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [empresa, J({
    codigo, nombre: `Material ${codigo}`, tipo: 'insumo', unit_id: unidad, category_id: null,
    codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: lotes, stock_infinito: infinito,
    costo_referencia_ars: '10', precio_venta_ars: '', activo: 'true',
  })]);
  await valor('select public.save_supplier_quote($1,$2,$3,10,$4,$5,null,0,null,true)',
    [empresa, proveedor, id, '', 'ARS']);
  return id;
};
const conLote = await especial('LOTE', 'true', 'false');
const infinito = await especial('INF', 'false', 'true');
const otraOrden = await valor('select public.create_purchase_order_once($1,$2,$3,$4::jsonb,$5)', [empresa, proveedor,
  'lote e infinito', J([conLote, infinito].map((item_id) => ({ item_id, quantity: 3, unit_price: 10 }))), randomUUID()]);
await como('compras');
espera(Boolean(await valor(RECIBIR, [empresa, otraOrden, randomUUID(), 'recepción con lote', J([
  { ...linea(1, 3), lot_code: 'L-001', expires_on: '2030-01-31' }, linea(2, 3),
])])), 'compras recibe lote e ítem infinito');
espera(await valor('select estado from public.compras_ordenes where id=$1', [otraOrden]) === 'recibida', 'lote e infinito: recibida');

for (const quien of ['lector', 'soloOrdenes']) {
  await como(quien);
  await falla(RECIBIR, recibir([linea(150)]), `${quien} no recibe`, '42501');
}
await como('ajena');
await valor("select public.create_company('Empresa B')");
await falla(RECIBIR, recibir([linea(150)]), 'otra empresa no recibe', '42501');

await como('jefa');
espera(Boolean(await valor(RECIBIR, recibir(rango(1, 200)))), 'el administrador completa la orden');
espera(await valor('select estado from public.compras_ordenes where id=$1', [orden]) === 'recibida', 'queda recibida');
espera(Boolean(await valor(MOVER, movimiento('ingreso'))), 'el administrador sigue moviendo stock');
n = await contar();
espera(n.recepciones === 3 && n.saldo === 404, `saldo final: ${J(n)}`);
const antesDeDeshacer = n.operaciones;

// Deshacer deja todo como antes y conserva el historial.
await db.exec(leerCambio('deshacer/018_compras_recepcion.sql'));
espera(await definiciones() === originales, 'deshacer restaura definiciones y permisos');
await como('compras');
await falla(RECIBIR, recibir([linea(1)]), 'deshacer: compras vuelve a no poder', '42501');
n = await contar();
espera(n.recepciones === 3 && n.operaciones === antesDeDeshacer, `deshacer conserva el historial: ${J(n)}`);

console.log(`Recepción: ${ok} correctas, ${fallas.length} fallas`);
if (fallas.length) {
  console.log(fallas.join('\n'));
  process.exitCode = 1;
}
