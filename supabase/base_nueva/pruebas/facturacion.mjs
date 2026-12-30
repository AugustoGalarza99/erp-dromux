// Facturación (025), en la base local: tipo según IVA, facturar por partes, Presupuesto, notas, marca calculada, permisos y
// una tanda al azar donde nunca se factura de más y la cuenta siempre cierra. ARCA se simula: acá no se conecta a nada.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '025_facturacion_comprobantes_y_puntos_de_venta.sql';
const db = await crearBase({ mostrar: false, hasta: '024' });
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
  ventas_clientes: 'ver crear editar', ventas_precios: 'ver', items: 'ver', stock_saldos: 'ver', facturacion: 'ver crear' };
await rol('vendedor', VENDEDOR);
await rol('otro', VENDEDOR);
await rol('cobrador', { inicio: 'ver', facturacion: 'ver crear editar', ventas_de_todos: 'ver', ventas_cobranzas: 'ver' });
// Despacha: ve las ventas y su marca, no factura.
await rol('consulta', { inicio: 'ver', ventas_entregas: 'ver', stock_remitos: 'ver', ventas_de_todos: 'ver' });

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
const COBRAR_CUENTA = 'select public.post_sale_payment_to_account($1,$2,$3,$4,$5,$6,$7,$8,$9)';
const hoy = await valor(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text`);
const cobrar = (venta, importe, medio = 'efectivo', cuenta = caja, referencia = '') => valor(COBRAR_CUENTA, [E, venta, importe, medio, hoy, referencia, '', randomUUID(), cuenta]);
const AJUSTAR = 'select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)';
const devolver = (venta, cantidad, tipo = 'devolucion') => valor(AJUSTAR, [E, venta, tipo, 'motivo de prueba', J([{ line_no: 1, quantity: cantidad, restock: false }]), randomUUID()]);
const VENDER_ANTES = 'select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10)';
const VENDER = VENDER_ANTES.replace('$10', '$10,$11');
const datosVenta = (cliente, lineas, marca, pago = ['pendiente']) => [E, cliente, 'venta de prueba',
  J(lineas.map(([i, cantidad, precio]) => ({ item_id: i, warehouse_id: D, quantity: cantidad, expected_unit_price: precio }))), randomUUID(),
  pago[0] === 'pendiente' ? null : randomUUID(), pago[0], pago[1] ?? null, pago[2] ?? null, pago[3] ?? null, ...(marca === undefined ? [] : [marca])];
const vender = (cliente, lineas, marca, pago) => valor(marca === undefined ? VENDER_ANTES : VENDER, datosVenta(cliente, lineas, marca, pago));

// ---------- Aplicar sobre una empresa que ya vende ----------
const viejo = await nuevoCliente('Cliente viejo');
const vVieja = await vender(viejo, [[A, 2, 100]]);
const deuda = (c) => interno(async () => Number(await valor('select deuda from private.ventas_deuda($1,$2)', [E, c])));
const igualDeuda = async (c, desde, esperado, texto) => igual(+(await deuda(c) - desde).toFixed(2), esperado, texto);
await dueno();
await db.exec(leer(`cambios/${CAMBIO}`));
const controlar = () => filas(leer(`cambios/comprobaciones/${CAMBIO}`));
const controles = await controlar();
espera(controles.length === 8 && controles.every((c) => c.correcto === true), `comprobación 025: ${J(controles)}`);
await como('jefa');
igual(await deuda(viejo), 200, 'la deuda anterior no cambia');
let vueltas = 0;
const cuadra = (texto) => interno(async () => {
  vueltas += 1;
  igual((await controlar()).filter((c) => !c.correcto).map((c) => c.control), [], `${texto}: controles`);
  // Lo autorizado nunca pasa lo que la venta tuvo, y los importes de cada comprobante cierran por alícuota con la tolerancia de ARCA.
  igual(await filas(`select c.id from public.facturacion_comprobantes c cross join lateral (select coalesce(sum(d.base),0) b, coalesce(sum(d.impuesto),0) i,
      coalesce(bool_or(abs(d.impuesto - d.base*d.porcentaje/100) > 0.01 + 0.0001*d.impuesto),false) mal from jsonb_to_recordset(c.impuestos_detalle) d(porcentaje numeric,base numeric,impuesto numeric)) d
    where (c.letra <> 'C' and (d.b <> c.total-c.total_impuesto or d.i <> c.total_impuesto or d.mal and c.clase <> 'nota_credito'))
      or c.total-c.total_impuesto <> (select sum(importe) from public.facturacion_comprobantes_lineas x where x.comprobante_id=c.id)`), [], `${texto}: importes`);
  igual(await filas(`select a.id from public.facturacion_comprobantes a join public.facturacion_comprobantes n on n.asociado_id=a.id and n.clase='nota_credito' and n.estado='autorizado'
    where a.clase<>'nota_credito' group by a.id having sum(n.total) > a.total or sum(n.total_impuesto) > a.total_impuesto`), [], `${texto}: no se acredita de más`);
});

// ---------- Módulo apagado y prendido ----------
const OPCIONES = 'select public.facturacion_opciones($1)';
await falla(OPCIONES, [E], 'con el módulo apagado no hay Facturación');
await falla(VENDER, datosVenta(viejo, [[A, 1, 100]], 'con_factura'), 'sin Facturación la venta no lleva marca', 'no usa Facturación');
await bien(VENDER_ANTES, datosVenta(viejo, [[A, 1, 100]]), 'la pantalla anterior sigue vendiendo');
await dueno();
await db.query('update public.empresas set modulos=$2 where id=$1', [E, modulos({ facturacion: true })]);
await como('jefa');
await falla(VENDER_ANTES, datosVenta(viejo, [[A, 1, 100]]), 'con Facturación hay que elegir', 'Elegí si la venta');
await falla(VENDER, datosVenta(viejo, [[A, 1, 100]], 'facturado'), '«Facturado» no se elige', 'Elegí si la venta');

// ---------- Datos fiscales y puntos de venta ----------
const cuit = (base) => { const p = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]; for (let n = base; ; n += 1) { const t = String(n);
  const d = (11 - ([...t].reduce((s, x, i) => s + x * p[i], 0) % 11)) % 11; if (d < 10) return t + d; } };
igual((await valor(OPCIONES, [E])).faltan.includes('condicion_iva'), true, 'avisa qué falta');
const GUARDAR = 'select public.facturacion_guardar_opciones($1,$2::jsonb)';
const PUNTO = 'select public.facturacion_guardar_punto_venta($1,$2,$3::jsonb)';
const FISCAL = { condicion_iva: 'responsable_inscripto', ingresos_brutos: '901-1', inicio_actividades: '2020-01-01' };
await falla(GUARDAR, [E, J({ ...FISCAL, condicion_iva: 'x' })], 'condición inventada', 'Elegí la condición');
await falla(GUARDAR, [E, J({ ...FISCAL, inicio_actividades: '2020-13-01' })], 'fecha imposible', 'Revisá la fecha');
await bien(GUARDAR, [E, J(FISCAL)], 'guarda los datos fiscales');
await bien(GUARDAR, [E, J({ ...FISCAL, entorno: 'real' })], 'pide pasar a real');
igual((await valor(OPCIONES, [E])).entorno, 'prueba', 'la aplicación no puede pasar a facturar de verdad');
for (const numero of [0, 99999, 1.5, null, 'x']) await falla(PUNTO, [E, null, J({ numero, nombre: 'Central' })], `punto ${numero}`, '');
const p1 = await bien(PUNTO, [E, null, J({ numero: 3, nombre: 'Central' })], 'punto de venta');
await falla(PUNTO, [E, null, J({ numero: 3, nombre: 'Otro' })], 'número repetido', 'Ya existe');
const p2 = await bien(PUNTO, [E, null, J({ numero: 4, nombre: 'Sucursal', predeterminado: true })], 'otro punto, principal');
const p3 = await bien(PUNTO, [E, null, J({ numero: 5, nombre: 'Sin uso' })], 'tercero');
igual((await valor(OPCIONES, [E])).puntos_venta.map((p) => [p.numero, p.predeterminado]), [[3, false], [4, true], [5, false]], 'uno solo principal');
await bien(PUNTO, [E, p1, J({ numero: 3, nombre: 'Central', predeterminado: true })], 'cambia el principal');
await bien('select public.facturacion_eliminar_punto_venta($1,$2)', [E, p3], 'borra uno sin uso');
const REVISAR = 'select public.facturacion_revisar($1,$2::jsonb)';
const CREAR = 'select public.facturacion_crear($1,$2::jsonb,$3)';
const inscripto = await nuevoCliente('Inscripto', { condicion_iva: 'responsable_inscripto', documento_tipo: 'cuit', identificacion_fiscal: cuit(3071000001), plazo_dias: 30 });
const mono = await nuevoCliente('Monotributo', { condicion_iva: 'monotributista', documento_tipo: 'cuit', identificacion_fiscal: cuit(2030000001) });
const exento = await nuevoCliente('Exento', { condicion_iva: 'exento', documento_tipo: 'cuit', identificacion_fiscal: cuit(3072000001) });
const final = await nuevoCliente('Final', { condicion_iva: 'consumidor_final' });
const conDni = await nuevoCliente('Final con DNI', { condicion_iva: 'consumidor_final', documento_tipo: 'dni', identificacion_fiscal: '20.111.222' });
const vPrimera = await vender(inscripto, [[A, 1, 100]], 'con_factura');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: vPrimera })], 'sin CUIT de la empresa no factura', 'Faltan datos fiscales');
await dueno();
await db.query(`insert into public.empresas_perfil(empresa_id,razon_social,identificacion_fiscal,direccion) values ($1,'Empresa A SA',$2,'Calle 1')
  on conflict (empresa_id) do update set razon_social='Empresa A SA', identificacion_fiscal=$2, direccion='Calle 1'`, [E, cuit(3079000001)]);
await como('jefa');
igual((await valor(OPCIONES, [E])).faltan, [], 'no falta nada');

// ---------- ARCA simulado: solo el servidor ----------
const servidor = async (sql, p) => { const id = await valor(`select current_setting('request.jwt.claim.sub')`);
  await db.exec(`reset role; set request.jwt.claim.sub = ''; set role service_role;`);
  try { return await valor(sql, p); } finally { await db.exec(`reset role; set request.jwt.claim.sub = '${id}'; set role authenticated;`); } };
const INICIAR = 'select public.facturacion_iniciar_envio($1,$2,$3)';
const RESPONDER = 'select public.facturacion_registrar_respuesta($1,$2,$3::jsonb)';
const fallaServidor = async (sql, p, texto, patron) => { try { await servidor(sql, p); fallas.push(`${texto}: se permitió`); } catch (e) { espera(e.message.includes(patron), `${texto}: ${e.message}`); } };
const siguiente = (id) => interno(async () => Number(await valor(`select coalesce(max(o.numero),0)+1 from public.facturacion_comprobantes c left join public.facturacion_comprobantes o
  on o.empresa_id=c.empresa_id and o.punto_venta=c.punto_venta and o.codigo_arca=c.codigo_arca and o.estado in ('enviado','autorizado') where c.id=$1`, [id])));
const cae = (numero) => J({ resultado: 'autorizado', numero, cae: String(70000000000000 + numero), cae_vence: '2027-01-15' });
const autorizar = async (id) => { const n = await siguiente(id); await servidor(INICIAR, [E, id, n]); return servidor(RESPONDER, [E, id, cae(n)]); };
const crear = async (datos) => { const r = await valor(REVISAR, [E, J(datos)]);
  return valor(CREAR, [E, J({ ...datos, total_esperado: r.total, suma_a_cuenta_esperada: r.suma_a_cuenta }), randomUUID()]); };
const facturar = async (datos) => { const id = await crear({ clase: 'factura', ...datos }); await autorizar(id); return id; };
const MARCAS = 'select public.facturacion_marcas($1,$2::uuid[],$3::uuid[])';
const marca = async (id) => { const r = (await valor(MARCAS, [E, [id], [id]]))[id]; return r && r.situacion; };
const DETALLE = 'select public.facturacion_detalle($1,$2)';

// ---------- Tipo de comprobante según las dos condiciones de IVA ----------
const revisar = (venta_id) => valor(REVISAR, [E, J({ clase: 'factura', venta_id })]);
for (const [cliente, letra, codigo, condicion, doc] of [[inscripto, 'A', 1, 1, 80], [mono, 'A', 1, 6, 80], [exento, 'B', 6, 4, 80], [final, 'B', 6, 5, 99], [conDni, 'B', 6, 5, 96]]) {
  const r = await revisar(await vender(cliente, [[A, 1, 100]], 'con_factura'));
  igual([r.letra, r.codigo_arca, r.receptor.condicion_codigo, r.receptor.documento_codigo, r.total], [letra, codigo, condicion, doc, 121], `factura ${letra} condición ${condicion}`);
}
const sinDatos = await vender(viejo, [[A, 1, 100]], 'con_factura');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: sinDatos })], 'cliente sin condición de IVA', 'Completá la condición de IVA');
const sinCuit = await nuevoCliente('Sin CUIT', { condicion_iva: 'monotributista' });
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: await vender(sinCuit, [[A, 1, 100]], 'con_factura') })], 'factura A sin CUIT', 'hace falta su CUIT');
const grande = await vender(final, [[A, 90000, 100]], 'con_factura');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: grande })], 'consumidor final por importe alto', 'identificar al cliente');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: vVieja })], 'venta anterior al cambio, cliente sin datos', 'Completá');
const raro = await item('R', 100, 13);
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: await vender(inscripto, [[raro, 1, 100]], 'con_factura') })], 'alícuota que ARCA no tiene', 'no tiene una alícuota');
const cero = await item('Z', 50, 0);
const rCero = await revisar(await vender(inscripto, [[cero, 1, 50], [A, 1, 100]], 'con_factura'));
igual([rCero.exento, rCero.neto_gravado, rCero.total], [50, 100, 171], 'IVA 0 va como exento');

// ---------- Marca: nadie la escribe, nadie autoriza ----------
igual(await marca(vPrimera), 'por_facturar', 'nace por facturar');
const c1 = await crear({ clase: 'factura', venta_id: vPrimera });
igual(await marca(vPrimera), 'por_facturar', 'preparar el comprobante no la da por facturada');
for (const quien of ['jefa', 'cobrador', 'vendedor']) {
  await como(quien);
  await falla(INICIAR, [E, c1, 1], `${quien} no envía`, 'permission denied');
  await falla(RESPONDER, [E, c1, cae(1)], `${quien} no autoriza`, 'permission denied');
  await falla(`update public.facturacion_comprobantes set estado='autorizado'`, [], `${quien} no toca comprobantes`, 'permission denied');
  await falla(`update public.ventas set marca='con_factura'`, [], `${quien} no toca la marca`, '');
  await falla('select private.facturacion_pasar_a_cuenta($1,$2)', [E, c1], `${quien} no llega a lo interno`, 'permission denied');
}
await dueno();
await db.exec('set role service_role');
await falla(`update public.facturacion_comprobantes set estado='autorizado'`, [], 'ni el servidor toca la tabla directo', 'permission denied');
await dueno();
await falla(`update public.facturacion_comprobantes set estado='autorizado', cae='12345678901234', cae_vence=current_date, numero=9 where id=$1`, [c1], 'ni la base salta el envío', 'ya está');
await falla(`update public.ventas set marca='presupuesto' where id=$1`, [vPrimera], 'ni la base cambia la marca de una venta', '');
await como('jefa');
await fallaServidor(RESPONDER, [E, c1, cae(1)], 'respuesta sin envío', 'no espera una respuesta');
await servidor(INICIAR, [E, c1, 1]);
igual(await marca(vPrimera), 'por_facturar', 'enviada y sin respuesta, sigue por facturar');
igual((await servidor(INICIAR, [E, c1, 2])).numero, 1, 'reintentar el envío conserva el número');
await falla('select public.facturacion_descartar($1,$2)', [E, c1], 'lo enviado no se descarta', 'todavía no se envió');
await fallaServidor(RESPONDER, [E, c1, cae(2)], 'respuesta de otro número', 'otro número');
await fallaServidor(RESPONDER, [E, c1, J({ resultado: 'autorizado', numero: 1 })], 'autorizado sin CAE', 'sin CAE');
await servidor(RESPONDER, [E, c1, cae(1)]);
igual((await servidor(RESPONDER, [E, c1, cae(1)])).estado, 'autorizado', 'la misma respuesta dos veces no cambia nada');
igual(await marca(vPrimera), 'facturado', 'con CAE queda facturado');
const det = await valor(DETALLE, [E, c1]);
igual([det.nombre, det.numero_completo, det.cae.length, det.lineas.length, det.transparencia_fiscal], ['Factura A', '00003-00000001', 14, 1, null], 'detalle');
await dueno();
for (const cambio of ["total=1", "receptor='{}'", "cae='99999999999999'", "estado='pendiente'", 'numero=7']) {
  await falla(`update public.facturacion_comprobantes set ${cambio} where id=$1`, [c1], `inmutable: ${cambio}`, '');
}
await falla(`delete from public.facturacion_comprobantes where id=$1`, [c1], 'no se borra', 'no se borra');
await falla(`update public.facturacion_comprobantes_lineas set cantidad=9`, [], 'renglones inmutables', 'no se modifica');
await como('jefa');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: vPrimera })], 'no se factura dos veces', 'No queda nada');
await falla(PUNTO, [E, p1, J({ numero: 8, nombre: 'Central' })], 'punto usado no cambia de número', 'ya tiene comprobantes');
await falla('select public.facturacion_eliminar_punto_venta($1,$2)', [E, p1], 'punto usado no se borra', 'desactivalo');

// ---------- Rechazo, no enviado, descarte y doble clic ----------
const v2 = await vender(inscripto, [[A, 4, 100]], 'con_factura');
const base2 = { clase: 'factura', venta_id: v2 };
await falla(CREAR, [E, J({ ...base2, total_esperado: 1 }), randomUUID()], 'importe distinto del visto', 'Los importes cambiaron');
const datos2 = [E, J({ ...base2, total_esperado: 484 }), randomUUID()];
const c2 = await bien(CREAR, datos2, 'crear');
igual(await valor(CREAR, datos2), c2, 'doble clic: el mismo comprobante');
await falla(CREAR, [E, J({ ...base2, total_esperado: 484, nota: 1 }), datos2[2]], 'misma solicitud, otros datos', 'otros datos');
await falla(REVISAR, [E, J(base2)], 'en trámite ya cuenta: el segundo no factura de nuevo', 'No queda nada');
await servidor(INICIAR, [E, c2, 2]);
await fallaServidor(INICIAR, [E, await crear({ clase: 'factura', venta_id: await vender(inscripto, [[A, 1, 100]], 'con_factura') }), 3], 'de a uno por punto y tipo', 'esperando respuesta');
igual((await servidor(RESPONDER, [E, c2, J({ resultado: 'no_enviado', numero: 2 })])).estado, 'pendiente', 'ARCA no lo recibió: vuelve a pendiente');
await servidor(INICIAR, [E, c2, 2]);
await servidor(RESPONDER, [E, c2, J({ resultado: 'rechazado', numero: 2, errores: ['x'] })]);
igual(await marca(v2), 'por_facturar', 'rechazada: sigue por facturar');
const c3 = await crear(base2);
await bien('select public.facturacion_descartar($1,$2)', [E, c3], 'descartar');
await fallaServidor(INICIAR, [E, c3, 2], 'lo descartado no se envía', 'ya está descartado');
await facturar({ venta_id: v2 });
igual(await marca(v2), 'facturado', 'se factura al final');

// ---------- Por partes: mismos centavos ----------
const PEDIR = 'select public.ventas_crear_pedido($1,$2::jsonb,$3)';
const pedir = (cliente, lineas, m, extra = {}) => valor(PEDIR, [E, J({ cliente_id: cliente, marca: m,
  lineas: lineas.map(([i, cantidad, precio_esperado]) => ({ item_id: i, cantidad, precio_esperado })), ...extra }), randomUUID()]);
const entregar = async (pedido, lineas) => (await valor('select public.ventas_entregar_pedido($1,$2,$3::jsonb,$4)', [E, pedido,
  J({ lineas: lineas.map(([linea, cantidad]) => ({ linea, cantidad, deposito_id: D })) }), randomUUID()])).venta_id;
const partes = await pedir(inscripto, [[B, 7, 33.33], [A, 3, 100]], 'con_factura');
await falla(REVISAR, [E, J({ clase: 'factura', pedido_id: partes, lineas: [{ linea: 1, cantidad: 7.000001 }] })], 'más de lo vendido', 'quedan 7');
await falla(REVISAR, [E, J({ clase: 'factura', pedido_id: partes, lineas: [{ linea: 1, cantidad: 1 }, { linea: 1, cantidad: 1 }] })], 'renglón repetido', 'repetido');
await falla(REVISAR, [E, J({ clase: 'factura', pedido_id: partes, lineas: [{ linea: 9, cantidad: 1 }] })], 'renglón inexistente', 'no corresponde');
for (const cantidad of [0, -1, 'x', null, 1.0000001]) await falla(REVISAR, [E, J({ clase: 'factura', pedido_id: partes, lineas: [{ linea: 1, cantidad }] })], `cantidad ${cantidad}`, 'Revisá');
const trozos = [];
for (const lineas of [[{ linea: 1, cantidad: 1.7 }], [{ linea: 1, cantidad: 0.3 }, { linea: 2, cantidad: 1 }], [{ linea: 1, cantidad: 2.55 }]]) trozos.push(await facturar({ pedido_id: partes, lineas }));
igual(await marca(partes), 'facturado_en_parte', 'facturado en parte, sin haber entregado');
trozos.push(await facturar({ pedido_id: partes }));
igual(await marca(partes), 'facturado', 'completo');
const vistos = await Promise.all(trozos.map((id) => valor(DETALLE, [E, id])));
igual(+vistos.reduce((s, x) => s + Number(x.total), 0).toFixed(2), 620.81, 'las partes suman lo mismo que el pedido');
igual(await valor(DETALLE, [E, trozos[0]]).then((x) => Number(x.suma_a_cuenta)), 0, 'con factura, facturar no cambia la deuda');
const vEntrega = await entregar(partes, [[1, 7], [2, 3]]);
igual(await marca(vEntrega), 'facturado', 'la entrega muestra la marca del pedido');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: vEntrega })], 'la entrega se factura desde el pedido', 'facturá el pedido');
await cuadra('por partes');

// ---------- Presupuesto: facturar una parte suma su IVA a la cuenta ----------
const antes = await deuda(inscripto);
const presu = await pedir(inscripto, [[A, 10, 100]], 'presupuesto');
const vPresu = await entregar(presu, [[1, 10]]);
igual([await marca(presu), await deuda(inscripto) - antes], ['presupuesto', 1000], 'Presupuesto sin IVA');
const mitad = { clase: 'factura', pedido_id: presu, lineas: [{ linea: 1, cantidad: 5 }] };
const rMitad = await valor(REVISAR, [E, J(mitad)]);
igual([rMitad.suma_a_cuenta, rMitad.avisos], [105, ['suma_iva']], 'avisa cuánto suma');
await falla(CREAR, [E, J({ ...mitad, total_esperado: 605 }), randomUUID()], 'sin confirmar lo que suma, no se guarda', 'Los importes cambiaron');
const fMitad = await facturar(mitad);
igual([await marca(presu), await deuda(inscripto) - antes], ['facturado_en_parte', 1105], 'mitad facturado, mitad Presupuesto');
const cargo = (await interno(() => filas('select cargo_id, aviso_cuenta from public.facturacion_comprobantes where id=$1', [fMitad])))[0];
igual([Boolean(cargo.cargo_id), cargo.aviso_cuenta, await marca(cargo.cargo_id)], [true, null, 'facturado'], 'cargo creado');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: cargo.cargo_id })], 'un cargo no se factura', 'no se factura de nuevo');
await falla(AJUSTAR, [E, cargo.cargo_id, 'devolucion', 'motivo de prueba', J([{ line_no: 1, quantity: 1, restock: false }]), randomUUID()], 'un cargo no se devuelve a mano', '');
const cuenta = await valor('select public.ventas_cuenta_cliente($1,$2,null,null,0)', [E, inscripto]);
espera(cuenta.movimientos.some((m) => m.tipo === 'cargo' && /IVA de la Factura A 00003-/.test(m.detalle) && Number(m.debe) === 105), `el cargo se ve en la cuenta: ${J(cuenta.movimientos.slice(0, 2))}`);
await cuadra('presupuesto');

// ---------- Devolución y notas ----------
const nota = async (clase, comprobante_id, extra) => { const id = await crear({ clase, comprobante_id, motivo: 'motivo de prueba', ...extra }); return [id, await autorizar(id)]; };
await falla(REVISAR, [E, J({ clase: 'nota_credito', comprobante_id: fMitad })], 'nota sin motivo', 'motivo');
const PENDIENTES = 'select public.facturacion_pagina_por_facturar($1,$2,$3,$4,$5)';
await valor(AJUSTAR, [E, vPresu, 'devolucion', 'motivo de prueba', J([{ line_no: 1, quantity: 7, restock: false, reorder: false }]), randomUUID()]);
espera((await valor(PENDIENTES, [E, '', 'por_acreditar', 0, 25])).filas.some((x) => x.id === presu && x.a_acreditar), 'devolver de más avisa que falta la nota de crédito');
await falla(REVISAR, [E, J({ clase: 'nota_credito', comprobante_id: fMitad, motivo: 'motivo de prueba', lineas: [{ linea: 1, cantidad: 6 }] })], 'acreditar más que lo facturado', 'quedan 5 por acreditar');
await igualDeuda(inscripto, antes, 405, 'la devolución descuenta la mercadería');
await nota('nota_credito', fMitad, { lineas: [{ linea: 1, cantidad: 2 }] });
igual([await deuda(inscripto) - antes, await marca(presu)], [363, 'facturado'], 'la nota devuelve solo el IVA que había sumado');
await nota('nota_credito', fMitad, { conceptos: [{ descripcion: 'Bonificación', importe: 50, impuesto_porcentaje: 21 }] });
await igualDeuda(inscripto, antes, 302.5, 'la bonificación descuenta neto e IVA');
await falla(REVISAR, [E, J({ clase: 'nota_credito', comprobante_id: fMitad, motivo: 'motivo de prueba', conceptos: [{ descripcion: 'Bonificación', importe: 250.01, impuesto_porcentaje: 21 }] })], 'nota por más de lo que queda', 'supera lo que queda');
await falla(REVISAR, [E, J({ clase: 'nota_credito', comprobante_id: fMitad, motivo: 'motivo de prueba', conceptos: [{ descripcion: 'Bonificación', importe: 1, impuesto_porcentaje: 10.5 }] })], 'nota con otra alícuota', 'supera lo que queda');
const [nd] = await nota('nota_debito', c1, { conceptos: [{ descripcion: 'Intereses', importe: 10, impuesto_porcentaje: 21 }] });
await igualDeuda(inscripto, antes, 314.6, 'la nota de débito suma a la cuenta');
await nota('nota_credito', nd, { conceptos: [{ descripcion: 'Intereses', importe: 10, impuesto_porcentaje: 21 }] });
await igualDeuda(inscripto, antes, 302.5, 'y una de crédito la deja en cero');
await falla(REVISAR, [E, J({ clase: 'nota_debito', comprobante_id: nd, motivo: 'motivo de prueba', conceptos: [{ descripcion: 'x más', importe: 1, impuesto_porcentaje: 21 }] })], 'nota sobre nota', 'no admite una nota');
await valor(AJUSTAR, [E, vPresu, 'anulacion', 'motivo de prueba', J([{ line_no: 1, quantity: 3, restock: false, reorder: false }]), randomUUID()]);
await igualDeuda(inscripto, antes, 52.5, 'anular lo que queda no devuelve dos veces la bonificación');
await nota('nota_credito', fMitad, {});
await igualDeuda(inscripto, antes, 0, 'acreditado todo, la cuenta vuelve al comienzo');
await cuadra('notas');

// ---------- La cuenta cobrada y el CAE que no se pierde ----------
const pagada = await vender(inscripto, [[A, 1, 100]], 'con_factura', ['pagado', 121, 'efectivo', caja]);
const fPagada = await facturar({ venta_id: pagada });
await nota('nota_credito', fPagada, { conceptos: [{ descripcion: 'Bonificación', importe: 10, impuesto_porcentaje: 21 }] });
igual(await interno(async () => Number(await valor('select sum(importe) from public.ventas_aplicaciones where venta_id=$1', [pagada]))), 108.9, 'lo cobrado de más queda a favor');
const vAviso = await vender(inscripto, [[A, 2, 100]], 'con_factura');
const fAviso = await facturar({ venta_id: vAviso });
const nAviso = await crear({ clase: 'nota_credito', comprobante_id: fAviso, motivo: 'motivo de prueba', conceptos: [{ descripcion: 'Bonificación', importe: 150, impuesto_porcentaje: 21 }] });
await valor(AJUSTAR, [E, vAviso, 'devolucion', 'motivo de prueba', J([{ line_no: 1, quantity: 1, restock: false }]), randomUUID()]);
const rAviso = await autorizar(nAviso);
espera(rAviso.estado === 'autorizado' && /supera lo entregado/.test(rAviso.aviso_cuenta), `el CAE queda aunque la cuenta no: ${J(rAviso)}`);
espera((await valor('select public.facturacion_reintentar_cuenta($1,$2)', [E, nAviso])).includes('supera'), 'reintentar avisa lo mismo');
igual((await valor('select public.facturacion_pagina_comprobantes($1,$2,$3)', [E, '', 'con_aviso'])).filas.map((x) => x.id), [nAviso], 'se encuentra en la lista');
await cuadra('aviso');

// ---------- Empresa que no factura IVA ----------
await bien(GUARDAR, [E, J({ ...FISCAL, condicion_iva: 'monotributista' })], 'pasa a monotributo');
igual((await valor('select public.ventas_opciones($1)', [E])).iva_con_factura, false, 'la pantalla sabe que no suma IVA');
const vC = await vender(inscripto, [[A, 2, 100], [B, 1, 33.33]], 'con_factura');
const rC = await revisar(vC);
igual([rC.letra, rC.codigo_arca, rC.total, rC.total_impuesto, rC.impuestos_detalle], ['C', 11, 233.33, 0, []], 'factura C sin IVA');
const fC = await facturar({ venta_id: vC });
await nota('nota_credito', fC, { lineas: [{ linea: 2, cantidad: 1 }] });
await nota('nota_credito', fC, { conceptos: [{ descripcion: 'Bonificación', importe: 50 }] });
await nota('nota_debito', fC, { conceptos: [{ descripcion: 'Intereses', importe: 5 }] });
await falla(REVISAR, [E, J({ clase: 'nota_credito', comprobante_id: fC, motivo: 'motivo de prueba', conceptos: [{ descripcion: 'Bonificación', importe: 151 }] })], 'C: no más que lo que queda', 'supera');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: await vender(inscripto, [[A, 1, 100]], 'presupuesto') , punto_venta_id: randomUUID() })], 'punto inexistente', 'punto de venta activo');
await bien(GUARDAR, [E, J(FISCAL)], 'vuelve a inscripto');
await cuadra('factura C');

// ---------- Permisos, vendedores, despacho y otra empresa ----------
await como('vendedor');
const cVend = await nuevoCliente('Del vendedor', { condicion_iva: 'consumidor_final' });
const vVend = await vender(cVend, [[A, 1, 100]], 'con_factura');
const fVend = await bien(CREAR, [E, J({ clase: 'factura', venta_id: vVend, total_esperado: 121 }), randomUUID()], 'el vendedor factura lo suyo');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: v2 })], 'no factura lo de otro', 'inexistente');
await falla(DETALLE, [E, c1], 'no ve comprobantes de otro');
igual((await valor('select public.facturacion_pagina_comprobantes($1)', [E])).filas.map((x) => x.id), [fVend], 'su lista trae solo lo suyo');
igual(await marca(v2), undefined, 'ni la marca de lo de otro');
await falla(GUARDAR, [E, J(FISCAL)], 'el vendedor no cambia datos fiscales');
await falla(PUNTO, [E, null, J({ numero: 9, nombre: 'Otro' })], 'ni puntos de venta');
await falla(REVISAR, [E, J({ clase: 'nota_credito', comprobante_id: fVend, motivo: 'motivo de prueba' })], 'ni hace notas');
await como('otro');
await falla('select public.facturacion_descartar($1,$2)', [E, fVend], 'otro vendedor no descarta', 'inexistente');
await como('consulta');
igual(await marca(partes), 'facturado', 'quien despacha ve la marca');
igual(Object.keys(Object.values(await valor(MARCAS, [E, [partes], []]))[0]).sort(), ['a_acreditar', 'en_tramite', 'marca', 'situacion'], 'y ningún importe');
await falla(DETALLE, [E, c1], 'quien despacha no abre facturas');
await falla(PENDIENTES, [E, '', 'por_facturar', 0, 25], 'ni ve lo por facturar');
await falla(MARCAS, [E, Array.from({ length: 501 }, () => randomUUID()), []], 'más de 500 marcas', 'hasta 500');
await como('ajena');
const Z = await valor("select public.create_company('Empresa B')");
for (const [sql, p, t] of [[OPCIONES, [E], 'opciones'], [REVISAR, [E, J({ clase: 'factura', venta_id: v2 })], 'revisar'], [DETALLE, [E, c1], 'detalle'], [MARCAS, [E, [partes], []], 'marcas']]) await falla(sql, p, `otra empresa: ${t}`);
await dueno();
await db.query(`update public.empresas set modulos='{"ventas":true,"facturacion":true}' where id=$1`, [Z]);
await como('ajena');
igual(await valor(MARCAS, [Z, [partes], [v2]]), {}, 'pedir marcas ajenas con la empresa propia no trae nada');
await falla(DETALLE, [Z, c1], 'comprobante de otra empresa', 'inexistente');
await falla(PUNTO, [Z, p1, J({ numero: 3, nombre: 'Central' })], 'punto de otra empresa', 'inexistente');
await fallaServidor(INICIAR, [Z, fVend, 1], 'el servidor tampoco mezcla empresas', 'inexistente');
await dueno();
await db.exec('set role anon');
for (const sql of [OPCIONES, MARCAS.replace(',$2::uuid[],$3::uuid[]', '')]) await falla(sql, [E], 'sin sesión', 'permission denied');
await dueno();
await db.query(`update public.ventas_precios_config set marca_requiere_autorizacion=true where empresa_id=$1`, [E]);
await db.query(`insert into public.ventas_precios_config(empresa_id,marca_requiere_autorizacion) values ($1,true) on conflict do nothing`, [E]);
await como('vendedor');
await falla(VENDER, datosVenta(cVend, [[A, 1, 100]], 'presupuesto'), 'Presupuesto con autorización', 'necesita autorización');
const porAutorizar = await pedir(cVend, [[A, 1, 100]], 'presupuesto');
await falla(REVISAR, [E, J({ clase: 'factura', pedido_id: porAutorizar })], 'pedido sin autorizar no se factura', 'no está autorizado');
await dueno();
await db.query(`update public.ventas_precios_config set marca_requiere_autorizacion=false where empresa_id=$1`, [E]);

// ---------- La venta cambia mientras se factura ----------
await como('jefa');
const cambia = await vender(mono, [[A, 2, 100]], 'con_factura');
const cCambia = await crear({ clase: 'factura', venta_id: cambia });
await valor(AJUSTAR, [E, cambia, 'devolucion', 'motivo de prueba', J([{ line_no: 1, quantity: 1, restock: false }]), randomUUID()]);
await fallaServidor(INICIAR, [E, cCambia, await siguiente(cCambia)], 'devuelta antes de enviar', 'cambió desde que se preparó');
await valor('select public.facturacion_descartar($1,$2)', [E, cCambia]);
const rMono = await valor(DETALLE, [E, await facturar({ venta_id: cambia })]);
igual([Number(rMono.total), rMono.leyenda_monotributo], [121, true], 'se rehace por lo que quedó, con su leyenda');

// ---------- Al azar ----------
let semilla = 20261230;
const azar = (n) => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor((semilla / 2147483648) * n); };
const suma = { hechas: 0, rechazadas: 0 };
const origenes = []; const hechos = [];
for (let n = 0; n < 240; n += 1) {
  try {
    const que = azar(8); const o = origenes[azar(origenes.length)]; const c = hechos[azar(hechos.length)];
    const cant = (max) => (1 + azar(max * 100)) / 100;
    if (que === 0) { const p = await pedir(inscripto, [[B, cant(9), 33.33], [A, 2, 100]], azar(2) ? 'con_factura' : 'presupuesto'); origenes.push({ pedido_id: p, ventas: [] }); }
    else if (que === 1) { const v = await vender(inscripto, [[B, cant(9), 33.33], [A, 2, 100]], azar(2) ? 'con_factura' : 'presupuesto'); origenes.push({ venta_id: v, ventas: [v] }); }
    else if (que === 2 && o?.pedido_id) o.ventas.push(await entregar(o.pedido_id, [[1 + azar(2), cant(2)]]));
    else if ((que === 3 || que === 4) && o) { const { ventas, ...x } = o; hechos.push(await facturar({ ...x, ...(azar(3) ? { lineas: [{ linea: 1 + azar(2), cantidad: cant(3) }] } : {}) })); }
    else if (que === 5 && c) hechos.push((await nota('nota_credito', c, azar(2) ? { lineas: [{ linea: 1 + azar(2), cantidad: cant(2) }] } : { conceptos: [{ descripcion: 'Bonificación', importe: cant(20), impuesto_porcentaje: azar(2) ? 21 : 10.5 }] }))[0]);
    else if (que === 6 && c) hechos.push((await nota('nota_debito', c, { conceptos: [{ descripcion: 'Intereses', importe: cant(20), impuesto_porcentaje: 21 }] }))[0]);
    else if (que === 7 && o?.ventas.length) { const v = o.ventas[azar(o.ventas.length)];
      await valor(AJUSTAR, [E, v, 'devolucion', 'motivo de prueba', J([{ line_no: 1, quantity: cant(2), restock: false, ...(o.pedido_id ? { reorder: Boolean(azar(2)) } : {}) }]), randomUUID()]); }
    suma.hechas += 1;
  } catch (error) {
    if (!/supera|quedan|No queda|no admite|ya está acreditado|no corresponde|por importe|en cero|Ese pedido|pendiente|falta|inexistente en la venta/.test(error.message)) fallas.push(`al azar ${n}: ${error.code} ${error.message} ${(error.where ?? '').slice(0, 150)}`);
    suma.rechazadas += 1;
  }
  if (n % 12 === 11) await cuadra(`al azar ${n}`);
}
espera(suma.hechas > 120, `al azar: solo ${suma.hechas} hechas`);
const conAviso = (await valor('select public.facturacion_pagina_comprobantes($1,$2,$3)', [E, '', 'con_aviso'])).total_filas;
igual(conAviso, 1, 'al azar ninguna nota quedó sin pasar a la cuenta');

// ---------- Volumen ----------
await dueno();
await db.query(`insert into public.ventas(empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,marca,creado_en)
  select $1, 100000+n, gen_random_uuid(), '{}', $2, 'Cliente '||lpad(n::text,4,'0'), '', 'venta de prueba', 100, $3, 'con_factura', now()-make_interval(days => n % 90) from generate_series(1,3000) n`, [E, inscripto, usuarios.jefa]);
await db.query(`insert into public.ventas_lineas(empresa_id,venta_id,linea,item_id,item_codigo,item_nombre,unidad_simbolo,deposito_codigo,cantidad,precio_unitario,total_linea,precio_unitario_lista,descuento_porcentaje,impuesto_porcentaje)
  select empresa_id, id, 1, $2, 'A', 'Producto A', 'un', '', 1, 100, 100, 100, 0, 21 from public.ventas where empresa_id=$1 and numero>100000`, [E, A]);
const muchos = [];
for (let n = 0; n < 200; n += 1) muchos.push(await (async () => { await como('jefa'); return item(`M${n}`, +(10.01 + n).toFixed(2)); })());
let reloj = Date.now();
const pagina = await valor(PENDIENTES, [E, '', 'por_facturar', 0, 25]);
const demora = Date.now() - reloj;
espera(pagina.total_filas >= 3000 && pagina.filas.length === 25 && pagina.filas.every((x, n, t) => !n || !x.limite || x.limite >= t[n - 1].limite), `lista grande: ${pagina.total_filas}`);
igual((await valor(PENDIENTES, [E, 'cliente 0007', 'listas', 0, 25])).filas.map((x) => [x.origen, x.neto, x.total, x.lista]), [['venta', 100, 121, true]], 'busca y calcula');
await bien(PENDIENTES, [E, '', 'presupuestos', 0, 25], 'Presupuestos que se pueden facturar');
const largo = await pedir(inscripto, muchos.map((id, n) => [id, 3, +(10.01 + n).toFixed(2)]), 'con_factura');
reloj = Date.now();
const dLargo = await valor(DETALLE, [E, await facturar({ pedido_id: largo })]);
igual([dLargo.lineas.length, await marca(largo)], [200, 'facturado'], '200 renglones en una factura');
const demoraLargo = Date.now() - reloj;

// ---------- Deshacer ----------
await dueno();
let seNego = false;
try { await db.exec(leer(`cambios/deshacer/${CAMBIO}`)); } catch (error) { seNego = error.message.includes('no se puede deshacer'); await db.exec('rollback'); }
espera(seNego, 'deshacer se niega si hay comprobantes');
const limpia = await crearBase({ mostrar: false, hasta: '024' });
const huella = async () => J((await limpia.query(leer('registro/huella.sql'))).rows);
const original = await huella();
await limpia.exec(leer(`cambios/${CAMBIO}`));
espera(await huella() !== original, 'el cambio modifica la base');
await limpia.exec(leer(`cambios/deshacer/${CAMBIO}`));
igual(await huella(), original, 'deshacer deja la estructura igual que antes');

console.log(`Facturación: ${ok} correctas, ${fallas.length} fallas (al azar: ${suma.hechas} hechas y ${suma.rechazadas} rechazadas; se controló ${vueltas} veces; 3000 ventas por facturar ${demora} ms; factura de 200 renglones ${demoraLargo} ms)`);
if (fallas.length) { console.log(fallas.join('\n')); process.exitCode = 1; }
