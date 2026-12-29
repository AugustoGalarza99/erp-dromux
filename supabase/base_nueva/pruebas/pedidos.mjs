// Pedidos y ficha comercial del cliente (022): precio guardado, mercadería apartada, autorizaciones y
// fabricación de lo que falta, en la base local.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '022_ventas_clientes_y_pedidos.sql';
const db = await crearBase({ mostrar: false, hasta: '022' });
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../${ruta}`, import.meta.url)), 'utf8');
const usuarios = Object.fromEntries(['jefa', 'vendedor', 'otro', 'gerente', 'consulta', 'fabrica', 'ajena', 'sinstock']
  .map((n) => [n, randomUUID()]));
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
espera(controles.length === 8 && controles.every((c) => c.correcto === true), `comprobación 022: ${J(controles)}`);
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
await rol('gerente', { ...VENDEDOR, ventas_pedidos: 'ver crear editar gestionar', ventas_de_todos: 'ver', ventas_precios: 'ver editar', ventas_autorizaciones: 'ver gestionar' });
await rol('consulta', { inicio: 'ver', ventas_pedidos: 'ver', ventas_de_todos: 'ver' });
await rol('fabrica', { produccion_ordenes: 'ver crear editar', items: 'ver', stock_saldos: 'ver', ventas_pedidos: 'ver', ventas_de_todos: 'ver' });

await como('jefa');
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
const item = async (codigo, tipo = 'producto_terminado', extra = {}) => valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({
  codigo, nombre: `Producto ${codigo}`, tipo, unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0',
  seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: tipo === 'materia_prima' ? '10' : '', precio_venta_ars: '', activo: 'true', ...extra })]);
const deposito = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [E]);
const mover = (id, tipo, cantidad, lote = null, vence = null) => [E, id, deposito, tipo, cantidad, randomUUID(), lote, vence];
const MOVER = `select public.post_stock_operation($1,$2,$3,null,$4,$5,'movimiento de prueba',$6,$7,$8)`;
const P = {};
for (const c of ['P1', 'P2', 'P3', 'P4']) {
  P[c] = await item(c);
  await valor('select public.erp_set_finished_product_price($1,$2,100)', [E, P[c]]);
}
P.lote = await item('PL', 'producto_terminado', { seguir_lotes: 'true' });
P.infinito = await item('PI', 'producto_terminado', { stock_infinito: 'true' });
for (const c of ['lote', 'infinito']) await valor('select public.erp_set_finished_product_price($1,$2,100)', [E, P[c]]);
const material = await item('MAT', 'materia_prima');
await valor(MOVER, mover(P.P1, 'ingreso', 10));
await valor(MOVER, mover(P.P2, 'ingreso', 100));
await valor(MOVER, mover(material, 'ingreso', 10000));
const lista = (nombre, porDefecto = false) => valor(`select public.save_price_list($1,null,$2,'ARS',null,null,$3,null,0,0,'',false)`, [E, nombre, porDefecto]);
const L = { general: await lista('General', true), mayorista: await lista('Mayorista'), especial: await lista('Especial'), cara: await lista('Cara') };
const precio = (l, i, v) => valor(`select public.set_price_list_item($1,$2,$3,'fijo',$4,'')`, [E, l, i, v]);
await precio(L.general, P.P1, 100); await precio(L.general, P.P2, 100);
await precio(L.mayorista, P.P1, 80); await precio(L.mayorista, P.P2, 80);
await precio(L.especial, P.P1, 60); await precio(L.cara, P.P1, 150);
await valor('select public.save_price_settings($1,21,0,0,0,10)', [E]);

// ---------- Clientes ----------
const CLIENTE = 'select public.ventas_guardar_cliente($1,$2,$3::jsonb)';
await como('vendedor');
const propio = await bien(CLIENTE, [E, null, J({ nombre: 'Cliente Uno', documento_tipo: 'cuit', identificacion_fiscal: '30-50001091-2',
  condicion_iva: 'responsable_inscripto', direccion: 'Calle 1', contactos: [{ nombre: 'Ana', telefono: '11' }],
  direcciones: [{ nombre: 'Planta', direccion: 'Ruta 2' }] })], 'el vendedor carga un cliente');
const ficha = (await filas('select identificacion_fiscal, vendedor_id, contactos from public.ventas_clientes where id=$1', [propio]))[0];
igual([ficha.identificacion_fiscal, ficha.vendedor_id === usuarios.vendedor, ficha.contactos[0].nombre], ['30500010912', true, 'Ana'], 'ficha guardada');
await falla(CLIENTE, [E, null, J({ nombre: 'Mal', documento_tipo: 'cuit', identificacion_fiscal: '30-50001091-3' })], 'CUIT inválido', 'no es válido');
await falla(CLIENTE, [E, null, J({ nombre: 'Mal', documento_tipo: 'dni', identificacion_fiscal: '123' })], 'DNI inválido', 'DNI');
await falla(CLIENTE, [E, null, J({ nombre: 'Repetido', documento_tipo: 'cuit', identificacion_fiscal: '30500010912' })], 'documento repetido', 'Ya hay un cliente');
await falla(CLIENTE, [E, propio, J({ limite_credito: 5000 })], 'el vendedor no fija el límite');
await falla(CLIENTE, [E, propio, J({ listas: [L.especial] })], 'el vendedor no da listas');
await falla(CLIENTE, [E, propio, J({ vendedor_id: usuarios.otro })], 'el vendedor no reasigna');
await falla('update public.ventas_clientes set limite_credito=1 where id=$1', [propio], 'nadie escribe el límite directo', 'permission denied');
await bien(CLIENTE, [E, propio, J({ telefono: '222', limite_credito: null, listas: [] })], 'mandar las condiciones sin cambios se permite');
await bien(`update public.ventas_clientes set telefono='333' where id=$1 returning id`, [propio], 'la pantalla actual sigue editando');
await falla(`update public.ventas_clientes set identificacion_fiscal='1' where id=$1`, [propio], 'también valida el documento', '11 números');
await como('otro');
igual((await filas('select id from public.ventas_clientes')).length, 0, 'otro vendedor no ve un cliente asignado');
await falla(CLIENTE, [E, propio, J({ telefono: '1' })], 'otro vendedor no lo edita', 'inexistente');
await falla('select public.ventas_eliminar_cliente($1,$2)', [E, propio], 'otro vendedor no lo elimina', 'inexistente');
await como('gerente');
const tipo = await bien('select public.ventas_guardar_tipo_cliente($1,null,$2,$3)', [E, 'Distribuidor', L.mayorista], 'el gerente crea un tipo');
await falla('select public.ventas_guardar_tipo_cliente($1,null,$2,null)', [E, ' distribuidor '], 'tipo repetido', 'Ya hay un tipo');
const libre = await bien(CLIENTE, [E, null, J({ nombre: 'Cliente de todos', direccion: 'Calle 9' })], 'el gerente carga un cliente sin vendedor');
const deTipo = await bien(CLIENTE, [E, null, J({ nombre: 'Cliente con tipo', tipo_cliente_id: tipo })], 'cliente con tipo');
await bien(CLIENTE, [E, propio, J({ listas: [L.mayorista, L.general], plazo_dias: 30, anticipo_porcentaje: 50 })], 'el gerente fija condiciones');
igual((await filas('select permitida, principal, nombre from public.ventas_listas_para_cliente($1,$2)', [E, propio])).map((x) => [x.nombre, x.permitida, x.principal]),
  [['Mayorista', true, true], ['General', true, false], ['Cara', false, false], ['Especial', false, false]], 'listas del cliente');
await falla('select public.ventas_eliminar_tipo_cliente($1,$2)', [E, tipo], 'tipo en uso', 'Hay clientes');
const borrable = await valor(CLIENTE, [E, null, J({ nombre: 'Sin uso', listas: [L.general, L.mayorista] })]);
await bien('select public.ventas_eliminar_cliente($1,$2)', [E, borrable], 'elimina un cliente sin historial');

// ---------- Pedido: precio guardado y mercadería apartada ----------
const CREAR = 'select public.ventas_crear_pedido($1,$2::jsonb,$3)';
const r = (i, cantidad, precio_esperado = 100, extra = {}) => ({ item_id: i, cantidad, precio_esperado, ...extra });
const pedido = (cliente, lineas, extra = {}, solicitud = randomUUID()) => [E, J({ cliente_id: cliente, lineas, ...extra }), solicitud];
const linea = async (id, n = 1) => {
  await dueno();
  const x = (await filas('select * from public.ventas_pedidos_lineas where pedido_id=$1 and linea=$2', [id, n]))[0];
  return x && { ...x, r: Number(x.cantidad_reservada), p: Number(x.cantidad_pendiente), precio: Number(x.precio_unitario) };
};
const estado = async (id) => { await dueno(); return valor('select estado from public.ventas_pedidos where id=$1', [id]); };
const detalle = (id) => valor('select public.ventas_detalle_pedido($1,$2)', [E, id]);

await como('vendedor');
const solicitud = randomUUID();
const uno = await bien(CREAR, pedido(propio, [r(P.P1, 6, 80), r(P.P2, 5, 80)], {}, solicitud), 'el vendedor toma un pedido');
igual(await valor(CREAR, pedido(propio, [r(P.P1, 6, 80), r(P.P2, 5, 80)], {}, solicitud)), uno, 'reintento: mismo pedido');
await falla(CREAR, pedido(propio, [r(P.P1, 7, 80)], {}, solicitud), 'reintento con otros datos', 'otros datos');
let l = await linea(uno);
igual([l.r, l.p, l.precio], [6, 6, 80], 'aparta una sola vez, al precio de su lista');
igual(Number(await valor('select sum(cantidad) from public.stock_saldos where item_id=$1', [P.P1])), 10, 'pedir no descuenta stock');
await como('vendedor');
let d = await detalle(uno);
igual([d.estado, d.plazo_dias, Number(d.anticipo_porcentaje), Number(d.total_neto), Number(d.total), d.direccion_entrega, d.lineas[0].falta],
  ['confirmado', 30, 50, 880, 1064.8, 'Calle 1', 0], 'detalle del pedido');
// El otro vendedor llega por lo último que queda.
await como('otro');
const dos = await bien(CREAR, pedido(libre, [r(P.P1, 6)]), 'segundo vendedor pide más de lo que queda');
igual([(await linea(dos)).r, (await linea(uno)).r], [4, 6], 'recibe solo lo que queda; el primero no pierde nada');
// Nadie saca lo apartado.
await como('jefa');
await falla(MOVER, mover(P.P1, 'egreso', 1), 'una salida a mano no toca lo apartado', 'apartada para pedidos');
await falla(`select public.post_sale($1,$2,'venta directa',$3::jsonb,$4)`, [E, libre, J([{ item_id: P.P1, warehouse_id: deposito, quantity: 1, expected_unit_price: 100 }]), randomUUID()],
  'una venta directa no toca lo apartado', 'apartada para pedidos');
await bien(MOVER, mover(P.P2, 'egreso', 95), 'lo libre sí sale');
await falla(MOVER, mover(P.P2, 'egreso', 1), 'y lo apartado no', 'apartada para pedidos');
await valor(MOVER, mover(P.P2, 'ingreso', 95));
await valor(MOVER, mover(P.P1, 'ingreso', 5));
igual((await linea(dos)).r, 6, 'al entrar mercadería se completa el pedido que esperaba');
await como('jefa');
await bien(MOVER, mover(P.P1, 'egreso', 3), 'lo que sobró quedó libre');
// Cambia la lista después de pedir.
await precio(L.mayorista, P.P1, 95);
igual((await linea(uno)).precio, 80, 'cambiar la lista no cambia el pedido');
await dueno();
await falla('update public.ventas_pedidos_lineas set precio_unitario=1 where pedido_id=$1', [uno], 'ni el dueño de la base cambia el precio', 'no se modifican');
await falla('delete from public.ventas_pedidos where id=$1', [uno], 'un pedido no se borra', 'cancelalo');
await falla('update public.ventas_pedidos_estados set motivo=$2 where pedido_id=$1', [uno, 'x'], 'el historial no se toca', 'no se modifica');
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P1, 1, 80)]), 'precio viejo en pantalla', 'cambió');
await falla(CREAR, pedido(propio, [{ item_id: P.P1, cantidad: 1 }]), 'sin confirmar el precio', 'Falta confirmar');
await falla(CREAR, pedido(propio, [r(P.P1, 1, 95), r(P.P1, 1, 95)]), 'producto repetido', 'repetido');
await falla(CREAR, pedido(propio, [r(material, 1, 95)]), 'solo productos terminados', 'no es terminado');
for (const mala of [0, -1, 1.1234567, 'x']) await falla(CREAR, pedido(propio, [r(P.P1, mala, 95)]), `cantidad ${mala}`, 'Revisá la cantidad');
await falla(CREAR, pedido(propio, [r(P.P1, 1, 95)], { fecha_entrega: '2020-01-01' }), 'entrega en el pasado', 'anterior a hoy');
await falla(CREAR, pedido(propio, [r(P.P1, 1, 95)], { vendedor_id: usuarios.otro }), 'no carga a nombre de otro');
await como('otro');
await falla(CREAR, pedido(propio, [r(P.P1, 1, 95)]), 'no toma pedidos de un cliente ajeno', 'cliente activo');
await falla(`select public.create_quote($1,$2,'','','','','',current_date+5,'',false,$3::jsonb,$4)`, [E, propio, J([{ item_id: P.P1, quantity: 1 }]), randomUUID()], 'ni lo cotiza', 'cliente activo');
await falla('select public.ventas_detalle_pedido($1,$2)', [E, uno], 'no abre un pedido ajeno', 'inexistente');
await falla('select public.ventas_cancelar_pedido($1,$2,$3)', [E, uno, 'motivo'], 'no cancela un pedido ajeno', 'inexistente');
igual([(await filas('select id from public.ventas_pedidos')).length, (await filas('select linea from public.ventas_pedidos_lineas')).length,
  (await filas("select id from public.ventas_pagina_pedidos($1,'','todos')", [E])).length], [1, 1, 1], 've solo sus pedidos');
await como('consulta');
igual((await filas("select id from public.ventas_pagina_pedidos($1,'','todos')", [E])).length, 2, 'quien consulta ve todos');
await falla(CREAR, pedido(libre, [r(P.P1, 1)]), 'quien consulta no pide');
await falla('select public.ventas_cancelar_pedido($1,$2,$3)', [E, uno, 'motivo'], 'ni cancela');
await falla('select public.ventas_autorizar_pedido($1,$2,true)', [E, uno], 'ni autoriza');

// ---------- Listas ----------
await como('vendedor');
const tipoPrecio = await filas('select * from public.erp_sale_prices($1,$2,$3)', [E, deTipo, [P.P1]]);
igual([Number(tipoPrecio[0].net_price), tipoPrecio[0].source], [95, 'type'], 'sin lista propia usa la de su tipo');
await bien(CREAR, pedido(propio, [r(P.P2, 1, 100)], { lista_id: L.general }), 'entre sus listas elige libre');
const cara = await bien(CREAR, pedido(propio, [r(P.P1, 1, 150)], { lista_id: L.cara }), 'una lista ajena más cara no pide nada');
igual(await estado(cara), 'confirmado', 'lista más cara: confirmado');
await como('vendedor');
const fuera = await bien(CREAR, pedido(propio, [r(P.P3, 1, 100)]), 'producto fuera de su lista: precio general');
igual([(await linea(fuera)).fuera_de_lista, await estado(fuera)], [true, 'confirmado'], 'queda avisado');
await como('vendedor');
const barata = await bien(CREAR, pedido(propio, [r(P.P1, 1, 60)], { lista_id: L.especial }), 'lista ajena más barata');
l = await linea(barata);
igual([await estado(barata), l.r, l.p, Number(l.precio_habitual)], ['por_autorizar', 0, 0, 95], 'espera autorización y no aparta nada');
await como('vendedor');
await falla('select public.ventas_autorizar_pedido($1,$2,true)', [E, barata], 'el vendedor no se autoriza solo');
await falla(`select public.create_quote($1,$2,'','','','','',current_date+5,'',false,$3::jsonb,$4,false,$5)`, [E, propio, J([{ item_id: P.P1, quantity: 1 }]), randomUUID(), L.especial],
  'tampoco la usa cotizando', 'necesita autorización');
await como('gerente');
igual((await filas("select id from public.ventas_pagina_pedidos($1)", [E]))[0].id, barata, 'lo que espera autorización va primero');
await bien('select public.ventas_autorizar_pedido($1,$2,true,$3)', [E, barata, 'cliente nuevo'], 'el gerente autoriza');
await bien('select public.ventas_autorizar_pedido($1,$2,true,$3)', [E, barata, 'cliente nuevo'], 'autorizar dos veces no repite');
igual([(await linea(barata)).p, (await linea(barata)).precio], [1, 60], 'autorizado con su precio');
await como('gerente');
d = await detalle(barata);
igual(d.historial.map((h) => [h.estado_nuevo, h.autorizo, h.motivo]), [['por_autorizar', false, ''], ['confirmado', true, 'cliente nuevo']], 'queda quién y por qué');
await falla('select public.ventas_autorizar_pedido($1,$2,false,$3)', [E, barata, 'tarde'], 'no se rechaza uno confirmado', 'ya no espera');
await como('jefa');
await bien('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ permite_fuera_de_lista: false })], 'la empresa prohíbe productos fuera de lista');
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P3, 1, 100)]), 'fuera de lista prohibido', 'no está en la lista');
await falla('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ permite_fuera_de_lista: true })], 'el vendedor no cambia opciones');
await como('jefa');
await falla(`select public.post_sale($1,$2,'venta directa',$3::jsonb,$4)`, [E, propio, J([{ item_id: P.P3, warehouse_id: deposito, quantity: 1, expected_unit_price: 100 }]), randomUUID()],
  'tampoco en la venta directa', 'no está en la lista');
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ permite_fuera_de_lista: true })]);

// ---------- Descuento, plazo y límite ----------
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P2, 1, 64, { descuento_porcentaje: 20 })]), 'descuento alto sin motivo', 'Indicá el motivo');
const rebaja = await bien(CREAR, pedido(propio, [r(P.P2, 1, 64, { descuento_porcentaje: 20, descuento_motivo: 'compra grande' })]), 'descuento sobre el tope');
igual(await estado(rebaja), 'por_autorizar', 'el descuento espera autorización');
await como('vendedor');
igual(await estado(await valor(CREAR, pedido(propio, [r(P.P2, 1, 72, { descuento_porcentaje: 10 })]))), 'confirmado', 'dentro del tope sale solo');
await como('gerente');
await falla('select public.ventas_autorizar_pedido($1,$2,false,$3)', [E, rebaja, ''], 'rechazar pide motivo', 'por qué');
await bien('select public.ventas_autorizar_pedido($1,$2,false,$3)', [E, rebaja, 'no corresponde'], 'el gerente rechaza');
igual(await estado(await valor(CREAR, pedido(propio, [r(P.P2, 1, 64, { descuento_porcentaje: 20, descuento_motivo: 'lo autorizo' })]))), 'confirmado', 'quien autoriza no espera');
await como('vendedor');
const plazo = await valor(CREAR, pedido(propio, [r(P.P2, 1, 80)], { plazo_dias: 60 }));
await como('vendedor');
const anticipo = await valor(CREAR, pedido(propio, [r(P.P2, 1, 80)], { anticipo_porcentaje: 0 }));
igual([await estado(plazo), await estado(anticipo)], ['por_autorizar', 'por_autorizar'], 'mejor plazo o menos anticipo esperan');
await como('gerente');
const situacion = await valor('select public.ventas_situacion_cliente($1,$2)', [E, propio]);
await bien(CLIENTE, [E, propio, J({ limite_credito: Number(situacion.en_pedidos) + 100 })], 'límite del cliente');
await como('vendedor');
await falla('select public.ventas_situacion_cliente($1,$2)', [E, propio], 'el vendedor no ve la deuda total');
const entra = await valor(CREAR, pedido(propio, [r(P.P2, 1, 80)]));
await como('vendedor');
const revisado = await valor('select public.ventas_revisar_pedido($1,$2::jsonb)', pedido(propio, [r(P.P2, 1, 80)]).slice(0, 2));
igual([revisado.requiere_autorizacion, revisado.motivos], [true, [{ tipo: 'limite' }]], 'revisar avisa antes de guardar y sin importes');
const excede = await valor(CREAR, pedido(propio, [r(P.P2, 1, 80)]));
igual([await estado(entra), await estado(excede)], ['confirmado', 'por_autorizar'], 'el límite se mira con lo anterior ya sumado');
await como('gerente');
await valor(CLIENTE, [E, propio, J({ limite_credito: null })]);

// ---------- Cotización → pedido ----------
await como('vendedor');
const cotizar = (cantidad) => valor(`select public.create_quote($1,$2,'','','','','',current_date+5,'',false,$3::jsonb,$4)`,
  [E, propio, J([{ item_id: P.P1, quantity: cantidad }]), randomUUID()]);
const cot = await cotizar(2);
await como('jefa');
await precio(L.mayorista, P.P1, 99);
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P1, 3, 95)], { presupuesto_id: cot }), 'más de lo cotizado', 'supera la cotizada');
const deCot = await bien(CREAR, pedido(propio, [r(P.P1, 2, 95)], { presupuesto_id: cot }), 'la cotización pasa a pedido con su precio');
igual((await linea(deCot)).precio, 95, 'respeta lo cotizado');
await como('vendedor');
igual((await valor('select public.erp_quote_detail($1,$2)', [E, cot])).status, 'aceptado', 'la cotización queda aceptada');
await falla(CREAR, pedido(propio, [r(P.P1, 2, 95)], { presupuesto_id: cot }), 'una cotización, un pedido', 'ya tiene el pedido');
await como('jefa');
await falla("select public.set_quote_status($1,$2,'abierto')", [E, cot], 'no se reabre con un pedido en curso', 'pedido en curso');
await falla(CREAR, pedido(libre, [r(P.P1, 2, 95)], { presupuesto_id: cot }), 'cotización de otro cliente', 'otro cliente');
await como('vendedor');
const vencida = await cotizar(2);
await dueno();
await db.exec('alter table public.ventas_presupuestos disable trigger quotes_guard');
await db.query('update public.ventas_presupuestos set vigente_hasta=current_date-3 where id=$1', [vencida]);
await db.exec('alter table public.ventas_presupuestos enable trigger quotes_guard');
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P1, 2, 99)], { presupuesto_id: vencida }), 'cotización vencida', 'vencida');
await bien(CREAR, pedido(propio, [r(P.P1, 2, 99)], { presupuesto_id: vencida, actualizar_precios: true }), 'con precios actualizados sí');

// ---------- Cancelar ----------
await como('gerente');
const tres = await valor(CREAR, pedido(libre, [r(P.P4, 5)]));
await como('jefa');
await valor(MOVER, mover(P.P4, 'ingreso', 5));
await como('gerente');
const cuatro = await valor(CREAR, pedido(libre, [r(P.P4, 5)]));
igual([(await linea(tres)).r, (await linea(cuatro)).r], [5, 0], 'primero el que pidió antes');
await como('gerente');
await falla('select public.ventas_cancelar_pedido($1,$2,$3)', [E, tres, ''], 'cancelar pide motivo', 'por qué');
await bien('select public.ventas_cancelar_pedido($1,$2,$3)', [E, tres, 'se arrepintió'], 'cancela');
await bien('select public.ventas_cancelar_pedido($1,$2,$3)', [E, tres, 'se arrepintió'], 'cancelar dos veces no repite');
igual([(await linea(tres)).r, (await linea(cuatro)).r], [0, 5], 'lo liberado pasa al que esperaba');
await como('gerente');
await valor('select public.ventas_cancelar_pedido($1,$2,$3)', [E, cuatro, 'se arrepintió']);
await falla('select public.ventas_eliminar_cliente($1,$2)', [E, libre], 'un cliente con pedidos no se elimina', 'desactivalo');

// ---------- Fabricar lo que falta ----------
await como('jefa');
await valor('select public.save_production_formula($1,$2,1,$3::jsonb)', [E, P.P3, J([{ component_id: material, quantity: 2 }])]);
await como('gerente');
const previo = await valor(CREAR, pedido(libre, [r(P.P3, 4)]));
await como('gerente');
const paraFabricar = await valor(CREAR, pedido(libre, [r(P.P3, 10), r(P.P4, 8)]));
const FABRICAR = 'select public.ventas_fabricar_faltante($1,$2,$3::jsonb,$4,null,$5)';
await como('vendedor');
await falla(FABRICAR, [E, paraFabricar, null, deposito, randomUUID()], 'el vendedor no crea órdenes');
await como('fabrica');
const pedidoFab = randomUUID();
const ordenes = await bien(FABRICAR, [E, paraFabricar, null, deposito, pedidoFab], 'fábrica crea lo que falta');
igual(ordenes?.length, 1, 'solo lo que tiene fórmula');
igual(await valor(FABRICAR, [E, paraFabricar, null, deposito, pedidoFab]), ordenes, 'reintento: misma orden');
await falla(FABRICAR, [E, paraFabricar, null, deposito, randomUUID()], 'no se manda dos veces', 'No falta fabricar');
await falla(FABRICAR, [E, paraFabricar, J([{ linea: 2 }]), deposito, randomUUID()], 'sin fórmula avisa', 'no tiene fórmula');
await falla(FABRICAR, [E, paraFabricar, J([{ linea: 9 }]), deposito, randomUUID()], 'renglón ajeno', 'no es de este pedido');
await falla(FABRICAR, [E, tres, null, deposito, randomUUID()], 'pedido cancelado', 'confirmados');
d = await detalle(paraFabricar);
igual([d.lineas[0].falta, d.lineas[0].en_fabricacion, d.ordenes.length], [10, 10, 1], 'el pedido muestra lo que se está fabricando');
await como('jefa');
const orden = ordenes[0].orden_id;
await valor('select public.start_production_job($1,$2)', [E, orden]);
await valor(`select public.issue_production_material($1,$2,$3,$4,null,20,'entrega completa',$5)`, [E, orden, material, deposito, randomUUID()]);
await bien(`select public.finish_production_job($1,$2,10,null,null,'',$3)`, [E, orden, randomUUID()], 'termina la orden');
igual([(await linea(paraFabricar)).r, (await linea(previo)).r, (await linea(fuera)).r], [10, 0, 0], 'lo fabricado es para el pedido que lo mandó a hacer');
await como('jefa');
await valor(MOVER, mover(P.P3, 'ingreso', 5));
igual([(await linea(previo)).r, (await linea(fuera)).r], [4, 1], 'lo que entra después completa a los demás');

// Lo apartado y fabricación por el mismo producto (envasar un terminado): fabricación toma solo el resto.
await como('jefa');
await dueno();
await db.query('insert into public.produccion_formulas(empresa_id,producto_id,cantidad_base) values ($1,$2,1)', [E, P.P4]);
await db.query('insert into public.produccion_formulas_lineas(empresa_id,producto_id,componente_id,cantidad) values ($1,$2,$3,1)', [E, P.P4, P.P3]);
await como('jefa');
await valor(MOVER, mover(P.P3, 'ingreso', 3));
const usaP3 = await bien(`select public.create_production_job($1,$2,8,$3,null,'usa lo libre',$4)`, [E, P.P4, deposito, randomUUID()], 'orden que usa el mismo producto');
await dueno();
igual(Number(await valor('select cantidad_reservada from public.produccion_ordenes_reservas where orden_id=$1', [usaP3])), 3, 'fabricación reserva solo lo libre');
igual([(await linea(paraFabricar)).r, (await linea(previo)).r], [10, 4], 'los pedidos conservan lo suyo');
await como('jefa');
igual((await valor('select public.erp_can_manufacture($1,$2,1)', [E, P.P4])).lines[0].free, 0, '¿Alcanza el stock? no cuenta lo apartado');
await bien(`select public.cancel_production_job($1,$2,'ya no hace falta')`, [E, usaP3], 'cancela esa orden');

// ---------- Lotes, stock sin control y reserva apagada ----------
await valor(MOVER, mover(P.lote, 'ingreso', 5, 'A', '2099-01-01'));
await dueno();
await db.query(`insert into public.stock_lotes(empresa_id,item_id,codigo,vencimiento) values ($1,$2,'V','2020-01-01')`, [E, P.lote]);
await como('jefa');
await valor(MOVER, mover(P.lote, 'ingreso', 5, 'V', '2020-01-01'));
await como('gerente');
const conLote = await valor(CREAR, pedido(libre, [r(P.lote, 8), r(P.infinito, 1000)]));
igual([(await linea(conLote)).r, (await linea(conLote, 2)).r], [5, 0], 'no aparta lo vencido ni lo que no se controla');
await como('gerente');
d = await detalle(conLote);
igual(d.lineas.map((x) => x.falta), [3, 0], 'lo que no se controla no falta');
await dueno();
await db.exec('alter table public.stock_lotes disable trigger stock_lots_immutable');
await db.query(`update public.stock_lotes set vencimiento='2020-01-01' where item_id=$1`, [P.lote]);
await db.exec('alter table public.stock_lotes enable trigger stock_lots_immutable');
await como('jefa');
await valor(MOVER, mover(P.lote, 'ingreso', 1, 'B', '2099-01-01'));
igual((await linea(conLote)).r, 1, 'al vencer un lote deja de estar apartado');
await como('jefa');
await bien('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ reserva_stock: false })], 'apaga la reserva');
await dueno();
igual(Number(await valor('select sum(cantidad_reservada) from public.ventas_pedidos_lineas')), 0, 'no queda nada apartado');
await como('jefa');
await bien(MOVER, mover(P.P1, 'egreso', 1), 'y se puede sacar');
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ reserva_stock: true })]);
await dueno();
espera(Number(await valor('select sum(cantidad_reservada) from public.ventas_pedidos_lineas where item_id=$1', [P.P1])) > 0, 'al prenderla se vuelve a apartar');
// Control general: nunca se aparta más de lo que hay.
igual((await filas(`select l.item_id from public.ventas_pedidos_lineas l group by 1, l.empresa_id
  having sum(l.cantidad_reservada) > private.stock_utilizable(l.empresa_id, l.item_id)`)).length, 0, 'apartado nunca supera lo que hay');

// ---------- Marca, con Facturación ----------
await db.query(`update public.empresas set modulos = modulos || '{"facturacion":true}' where id=$1`, [E]);
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P2, 1, 80)]), 'con Facturación hay que elegir', 'con factura');
const marcado = await valor(CREAR, pedido(propio, [r(P.P2, 1, 80)], { marca: 'presupuesto' }));
igual(await estado(marcado), 'confirmado', 'la elige el vendedor');
await como('jefa');
await valor('select public.ventas_guardar_opciones($1,$2::jsonb)', [E, J({ marca_requiere_autorizacion: true })]);
await como('vendedor');
igual(await estado(await valor(CREAR, pedido(propio, [r(P.P2, 1, 80)], { marca: 'presupuesto' }))), 'por_autorizar', 'o pide autorización, si la empresa quiere');

// ---------- Pedido largo ----------
await dueno();
await db.query(`insert into public.stock_items(empresa_id,codigo,nombre,tipo_item,unidad_id,precio_venta_unitario)
  select $1,'G-'||n,'Producto largo '||n,'producto_terminado',$2,10 from generate_series(1,201) n`, [E, unidad]);
const muchos = (await filas(`select id from public.stock_items where codigo like 'G-%' order by codigo`)).map((x) => r(x.id, 1, 10));
await db.query(`insert into public.stock_saldos(empresa_id,item_id,deposito_id,cantidad) select $1,id,$2,5 from public.stock_items where codigo like 'G-%'`, [E, deposito]);
await como('gerente');
await falla(CREAR, pedido(libre, muchos, { marca: 'con_factura' }), 'más de 200 renglones', 'entre 1 y 200');
const inicio = Date.now();
const largo = await bien(CREAR, pedido(libre, muchos.slice(0, 200), { marca: 'con_factura' }), 'pedido de 200 renglones');
const demora = Date.now() - inicio;
await dueno();
igual(Number(await valor('select sum(cantidad_reservada) from public.ventas_pedidos_lineas where pedido_id=$1', [largo])), 200, 'aparta los 200');

// ---------- Lo que encontró la revisión crítica ----------
await db.query(`update public.empresas set modulos = modulos || '{"facturacion":false}' where id=$1`, [E]);
await como('jefa');
const X = await item('PX');
const Y = await item('PY');
for (const i of [X, Y]) { await valor('select public.erp_set_finished_product_price($1,$2,100)', [E, i]); await precio(L.general, i, 100); }
await precio(L.cara, X, 120);
await valor(MOVER, mover(Y, 'ingreso', 10));
const caro = await valor(CLIENTE, [E, null, J({ nombre: 'Paga lista cara', listas: [L.cara, L.mayorista], vendedor_id: usuarios.vendedor, limite_credito: 1000 })]);
await como('vendedor');
await falla('select limite_credito from public.ventas_clientes', [], 'el vendedor no lee el límite', 'permission denied');
const COTIZA = `select public.create_quote($1,$2,'Interesado','','','','',current_date+5,'',false,$3::jsonb,$4,false,$5)`;
const suelta = await valor(COTIZA, [E, null, J([{ item_id: X, quantity: 1 }]), randomUUID(), null]);
await como('vendedor');
igual(await estado(await valor(CREAR, pedido(caro, [r(X, 1)], { presupuesto_id: suelta }))), 'por_autorizar', 'cotizar sin cliente no esquiva su lista');
await como('vendedor');
igual(await estado(await valor(CREAR, pedido(caro, [r(X, 1)], { lista_id: L.mayorista }))), 'por_autorizar', 'elegir una lista propia sin el producto no lo abarata');
await como('vendedor');
await falla(COTIZA, [E, caro, J([{ item_id: X, quantity: 1 }]), randomUUID(), L.mayorista], 'tampoco cotizando', 'necesita autorización');
await como('gerente');
await valor(CLIENTE, [E, caro, J({ listas: [L.mayorista, L.cara] })]);
await como('vendedor');
await falla(`select public.post_sale($1,$2,'venta directa',$3::jsonb,$4)`, [E, caro, J([{ item_id: X, warehouse_id: deposito, quantity: 1, expected_unit_price: 100 }]), randomUUID()],
  'ni en la venta directa', 'necesita autorización');
await como('otro');
await falla('select * from public.erp_sale_prices($1,$2,$3)', [E, caro, [X]], 'no consulta precios de un cliente ajeno', 'inexistente');
await falla('select * from public.erp_resolve_sale_price($1,$2,$3)', [E, caro, X], 'ni de a uno', 'inexistente');
// El límite se vuelve a mirar al autorizar.
await como('vendedor');
const espera1 = await valor(CREAR, pedido(caro, [r(Y, 7, 80, { descuento_porcentaje: 20, descuento_motivo: 'compra grande' })]));
await como('vendedor');
igual([await estado(await valor(CREAR, pedido(caro, [r(Y, 6)])) ), await estado(espera1)], ['confirmado', 'por_autorizar'], 'otro pedido entra mientras espera');
await como('gerente');
await falla('select public.ventas_autorizar_pedido($1,$2,true)', [E, espera1], 'avisa que ahora supera el límite', 'supera su límite');
await bien('select public.ventas_autorizar_pedido($1,$2,true,$3,true)', [E, espera1, 'conocido'], 'lo confirma aparte');
igual((await detalle(espera1)).historial.at(-1).motivo, 'Autorizado sobre el límite. conocido', 'queda anotado');
// Mercadería apartada que se rompe.
igual((await linea(espera1)).r, 4, 'aparta lo que queda');
const BAJA = 'select public.ventas_dar_de_baja_apartado($1,$2,$3,$4,$5,$6)';
await como('gerente');
await falla(BAJA, [E, Y, deposito, 3, 'se rompió', randomUUID()], 'dar de baja exige mover stock');
await como('vendedor');
await falla(BAJA, [E, Y, deposito, 3, 'se rompió', randomUUID()], 'y autorizar ventas');
await como('jefa');
const baja = randomUUID();
await bien(BAJA, [E, Y, deposito, 3, 'se rompió', baja], 'da de baja lo roto');
await bien(BAJA, [E, Y, deposito, 3, 'se rompió', baja], 'reintentar no repite');
await falla(MOVER, mover(Y, 'egreso', 1), 'la salida común sigue frenada', 'apartada para pedidos');
await dueno();
igual([Number(await valor('select sum(cantidad) from public.stock_saldos where item_id=$1', [Y])),
  Number(await valor('select sum(cantidad_reservada) from public.ventas_pedidos_lineas where item_id=$1', [Y]))], [7, 7], 'apartado = lo que quedó');
// Una cotización vencida cuyo pedido se canceló no guarda el precio para siempre.
await como('vendedor');
const vieja = await cotizar(1);
await como('vendedor');
const primero = await valor(CREAR, pedido(propio, [r(P.P1, 1, 99)], { presupuesto_id: vieja }));
await valor('select public.ventas_cancelar_pedido($1,$2,$3)', [E, primero, 'cambio de planes']);
await dueno();
await db.exec('alter table public.ventas_presupuestos disable trigger quotes_guard');
await db.query('update public.ventas_presupuestos set vigente_hasta=current_date-3 where id=$1', [vieja]);
await db.exec('alter table public.ventas_presupuestos enable trigger quotes_guard');
await como('vendedor');
await falla(CREAR, pedido(propio, [r(P.P1, 1, 99)], { presupuesto_id: vieja }), 'vencida y ya usada', 'vencida');
// Precios sin autorizaciones.
await rol('ajena', { ...VENDEDOR, ventas_de_todos: 'ver', ventas_precios: 'ver editar', costos_produccion: 'ver' });
await como('ajena');
await falla('select public.assign_customer_price_list($1,$2,$3)', [E, caro, L.mayorista], 'editar precios no alcanza para asignar listas');
await falla('select public.save_price_settings($1,21,0,0,0,50)', [E], 'ni para subir el tope de descuento');
await bien('select public.save_price_settings($1,21,0,0,0,10)', [E], 'sí el resto de los ajustes');
await dueno();
await db.query('delete from public.empresas_usuarios where usuario_id=$1', [usuarios.ajena]);

// ---------- Otra empresa, sin módulos y sin sesión ----------
await como('ajena');
const B = await valor("select public.create_company('Empresa B')");
for (const [sql, p] of [[CREAR, pedido(libre, [r(P.P1, 1)])], ['select public.ventas_detalle_pedido($1,$2)', [E, uno]],
  ['select * from public.ventas_pagina_pedidos($1)', [E]], ['select public.ventas_cancelar_pedido($1,$2,$3)', [E, uno, 'motivo']],
  [CLIENTE, [E, propio, J({ nombre: 'Robado' })]], ['select public.ventas_opciones($1)', [E]], ['select * from public.ventas_personas($1)', [E]],
  ['select public.ventas_autorizar_pedido($1,$2,true)', [E, plazo]], [FABRICAR, [E, uno, null, deposito, randomUUID()]],
  [BAJA, [E, Y, deposito, 1, 'motivo', randomUUID()]],
  ['select public.ventas_revisar_pedido($1,$2::jsonb)', pedido(libre, [r(P.P1, 1)]).slice(0, 2)],
  ['select public.ventas_eliminar_cliente($1,$2)', [E, propio]], ['select * from public.ventas_listas_para_cliente($1,$2)', [E, propio]],
  ['select public.ventas_situacion_cliente($1,$2)', [E, propio]], ['select public.ventas_guardar_opciones($1,$2::jsonb)', [E, '{}']],
  ['select public.ventas_guardar_tipo_cliente($1,null,$2,null)', [E, 'Ajeno']], ['select public.ventas_eliminar_tipo_cliente($1,$2)', [E, tipo]]]) {
  await falla(sql, p, `otra empresa: ${sql.slice(7, 60)}`);
}
for (const tabla of ['ventas_pedidos', 'ventas_pedidos_lineas', 'ventas_pedidos_estados', 'ventas_pedidos_fabricaciones', 'ventas_clientes', 'ventas_clientes_tipos', 'ventas_clientes_listas']) {
  igual((await filas(`select empresa_id from public.${tabla}`)).length, 0, `otra empresa no lee ${tabla}`);
}
await dueno();
await db.query(`update public.empresas set modulos='{"ventas":true}' where id=$1`, [B]);
await como('ajena');
// Datos de una empresa usados desde otra.
const clienteB = await valor(CLIENTE, [B, null, J({ nombre: 'Cliente B' })]);
await falla(CREAR, [B, J({ cliente_id: propio, lineas: [r(P.P1, 1)] }), randomUUID()], 'cliente de otra empresa', 'cliente activo');
await falla(CREAR, [B, J({ cliente_id: clienteB, lineas: [r(P.P1, 1)] }), randomUUID()], 'producto de otra empresa', 'inactivo');
await falla(CLIENTE, [B, clienteB, J({ listas: [L.general] })], 'lista de otra empresa', 'inexistente');
await falla(CLIENTE, [B, clienteB, J({ vendedor_id: usuarios.vendedor })], 'vendedor de otra empresa', 'usuario activo');
await falla(CLIENTE, [B, clienteB, J({ tipo_cliente_id: tipo })], 'tipo de otra empresa', 'inexistente');
const uB = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [B]);
await dueno();
const pB = await valor(`insert into public.stock_items(empresa_id,codigo,nombre,tipo_item,unidad_id,precio_venta_unitario) values ($1,'B1','Producto B','producto_terminado',$2,50) returning id`, [B, uB]);
await como('ajena');
const pedidoB = await bien(CREAR, [B, J({ cliente_id: clienteB, lineas: [r(pB, 3, 50)] }), randomUUID()], 'pedido sin Stock ni Producción');
d = await valor('select public.ventas_detalle_pedido($1,$2)', [B, pedidoB]);
igual([d.estado, d.lineas[0].falta, d.reserva_stock, d.marca], ['confirmado', 0, false, null], 'no reserva ni marca');
await falla(FABRICAR, [B, pedidoB, null, deposito, randomUUID()], 'sin Producción no fabrica');
await dueno();
await db.exec(`set role anon`);
await falla(CREAR, pedido(libre, [r(P.P1, 1)]), 'sin sesión', 'permission denied');
await dueno();

// Sin el módulo Ventas, lo apartado deja de frenar al depósito.
await db.query(`update public.empresas set modulos = modulos || '{"ventas":false}' where id=$1`, [E]);
await como('jefa');
await bien(MOVER, mover(P.P1, 'egreso', 1), 'sin Ventas el depósito trabaja igual');

// ---------- Deshacer ----------
await dueno();
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('no se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay pedidos');
const limpia = await crearBase({ mostrar: false, hasta: '021' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const antes = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== antes, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
espera(await huella() === antes, 'deshacer deja la estructura igual que antes');

console.log(`Pedidos: ${ok} correctas, ${fallas.length} fallas (200 renglones en ${demora} ms)`);
if (fallas.length) { console.log(fallas.join('\n')); process.exitCode = 1; }
