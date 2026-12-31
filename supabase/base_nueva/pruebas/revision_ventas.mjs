// Revisión crítica de Ventas (030), en la base local: una venta entera con cada rol y cada combinación de módulos, y las fallas corregidas.
// Primero se comprueba que cada falla existía (hasta el 029) y después, con el 030 aplicado, que ya no está.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const CAMBIO = '030_ventas_revision_critica.sql';
const db = await crearBase({ mostrar: false, hasta: '029' });
const ruta = (r) => fileURLToPath(new URL(`../${r}`, import.meta.url));
const J = JSON.stringify;
const PERSONAS = ['jefa', 'despacho', 'vendedor', 'otro', 'operario', 'compras', 'consulta', 'administracion', 'supervisor', 'gerente', 'ajena'];
const usuarios = Object.fromEntries(PERSONAS.map((n) => [n, randomUUID()]));
for (const [n, id] of Object.entries(usuarios)) await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${n}@ejemplo.test`]);

let ok = 0;
const fallas = [];
const dueno = () => db.exec('reset role');
const como = (q) => db.exec(`reset role; set request.jwt.claim.sub = '${usuarios[q]}'; set role authenticated;`);
const filas = async (sql, p = []) => (await db.query(sql, p)).rows;
const valor = async (sql, p = []) => Object.values((await filas(sql, p))[0] ?? {})[0];
const espera = (c, texto) => { if (c) ok += 1; else fallas.push(texto); };
const igual = (real, esperado, texto) => espera(J(real) === J(esperado), `${texto}: dio ${J(real)}, se esperaba ${J(esperado)}`);
const intento = async (sql, p = []) => { try { return { valor: await valor(sql, p) }; } catch (e) { return { error: `${e.code} ${e.message}` }; } };
const falla = async (sql, p, texto, patron = '42501') => {
  const r = await intento(sql, p);
  espera(r.error?.includes(patron), `${texto}: ${r.error ?? 'se permitió'}`);
};
const interno = async (leer) => {
  const id = await valor(`select current_setting('request.jwt.claim.sub')`);
  await dueno();
  try { return await leer(); } finally { await db.exec(`set request.jwt.claim.sub = '${id}'; set role authenticated;`); }
};

// ---------- Empresa, productos, clientes y roles ----------
await como('ajena');
const OTRA = await valor("select public.create_company('Empresa B')");
await como('jefa');
const E = await valor("select public.create_company('Empresa A')");
const TODOS = { stock: true, produccion: true, compras: true, ventas: true, finanzas: true, reportes: true, facturacion: true };
const modulos = (extra = {}) => interno(() => db.query('update public.empresas set modulos=$2 where id=$1', [E, J({ ...TODOS, ...extra })]));
await modulos({ facturacion: false });
async function rol(quien, permisos) {
  await como('jefa');
  const id = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, `Rol ${quien}`, `rol_${quien}`, J(permisos)]);
  await dueno();
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios[quien], id]);
  await como('jefa');
}
const permisos = (lista) => Object.entries(lista).flatMap(([resource, a]) => a.split(' ').map((action) => ({ resource, action })));
await rol('despacho', permisos({ inicio: 'ver', ventas_entregas: 'ver crear', ventas_de_todos: 'ver' }));
// Los demás roles son las plantillas que ofrece la pantalla de Roles, tal como están en el código.
const { ROLE_TEMPLATES, applyTemplate } = await import('../../../src/modulos/ajustes/roles/roleTemplates.js');
const catalogo = await interno(() => filas(`select recurso as resource, modulo as module, acciones as actions, es_grupo as is_group, solo_admin as admin_only from public.ajustes_permisos_catalogo`));
const deLaPlantilla = { vendedor: 'ventas', otro: 'ventas', gerente: 'gerente_ventas', operario: 'operario', compras: 'compras', consulta: 'consulta', administracion: 'administracion', supervisor: 'supervisor' };
for (const [quien, plantilla] of Object.entries(deLaPlantilla)) await rol(quien, applyTemplate(ROLE_TEMPLATES.find((t) => t.id === plantilla), catalogo));

const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
const D = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [E]);
const item = async (codigo, precio, iva) => {
  const id = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({ codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado',
    unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'true',
    costo_referencia_ars: '7', precio_venta_ars: '', activo: 'true' })]);
  await valor('select public.erp_set_finished_product_price($1,$2,$3)', [E, id, precio]);
  await interno(() => db.query(`insert into public.ventas_items_config(empresa_id,item_id,impuesto_porcentaje) values ($1,$2,$3)
    on conflict (empresa_id,item_id) do update set impuesto_porcentaje=$3`, [E, id, iva]));
  return id;
};
const A = await item('A', 100, 21);
const B = await item('B', 100, 10.5);
const cliente = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre: 'Cliente uno', condicion_iva: 'consumidor_final' })]);
const caja = await valor("select public.create_treasury_account($1,'Caja','caja',0)", [E]);
const banco = await valor("select public.create_treasury_account($1,'Banco','banco',0)", [E]);
const hoy = await valor(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text`);
const VENDER = 'select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11)';
const vender = (lineas, marca = null, de = cliente) => valor(marca ? VENDER : VENDER.replace(',$11', ''), [E, de, 'nota',
  J(lineas.map(([i, c]) => ({ item_id: i, warehouse_id: D, quantity: c, expected_unit_price: 100 }))), randomUUID(), null, 'pendiente', null, null, null, ...(marca ? [marca] : [])]);
const COBRAR = 'select public.post_sale_payment($1,$2,$3,$4,$5,$6,$7,$8)';
const devolver = async (venta, lineas) => {
  const de = await interno(async () => Object.fromEntries((await filas('select item_id, linea from public.ventas_lineas where venta_id=$1', [venta])).map((l) => [l.item_id, l.linea])));
  return valor('select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)', [E, venta, 'devolucion', 'motivo de prueba',
    J(lineas.map(([i, c]) => ({ line_no: de[i], quantity: c, restock: false }))), randomUUID()]);
};
const pendiente = (venta) => interno(async () => Number(await valor('select private.ventas_pendiente($1,$2)', [E, venta])));

// ---------- Cómo estaba ----------
const v1 = await vender([[A, 2]]);
const PAGAR_EN = 'select public.post_sale_payment_to_account($1,$2,$3,$4,$5,$6,$7,$8,$9)';
const enBanco = () => [E, v1, 10, 'efectivo', hoy, '', '', randomUUID(), banco];
const conFecha = (fecha) => [E, v1, 10, 'efectivo', fecha, '', '', randomUUID()];
await como('despacho');
espera(/expected_unit_price/.test((await filas('select solicitud_datos::text t from public.ventas where id=$1', [v1]))[0]?.t), 'antes: quien despacha leía los precios');
await como('jefa');
espera(!(await intento(COBRAR, conFecha('2099-01-01'))).error, 'antes: se cobraba con fecha futura');
espera(!(await intento(PAGAR_EN, enBanco())).error, 'antes: el efectivo entraba en un banco');

// Bonificación por nota de crédito y devolución después.
const cuit = (() => { const p = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]; for (let n = 3070000000; ; n += 1) { const t = String(n);
  const d = (11 - ([...t].reduce((s, x, i) => s + x * p[i], 0) % 11)) % 11; if (d < 10) return t + d; } })();
await modulos();
await valor('select public.facturacion_guardar_opciones($1,$2::jsonb)', [E, J({ condicion_iva: 'responsable_inscripto', ingresos_brutos: '901-1', inicio_actividades: '2020-01-01' })]);
await valor('select public.facturacion_guardar_punto_venta($1,null,$2::jsonb)', [E, J({ numero: 1, nombre: 'Central', predeterminado: true })]);
await interno(() => db.query(`insert into public.empresas_perfil(empresa_id,razon_social,identificacion_fiscal,direccion) values ($1,'Empresa A',$2,'Calle 1')
  on conflict (empresa_id) do update set razon_social='Empresa A', identificacion_fiscal=$2, direccion='Calle 1'`, [E, cuit]));
let caes = 70000000000000;
async function preparar(datos) {
  const r = await valor('select public.facturacion_revisar($1,$2::jsonb)', [E, J(datos)]);
  const id = await valor('select public.facturacion_crear($1,$2::jsonb,$3)', [E, J({ ...datos, total_esperado: r.total, suma_a_cuenta_esperada: r.suma_a_cuenta }), randomUUID()]);
  return id;
}
async function autorizar(id) {
  return interno(async () => {
    const n = Number(await valor(`select coalesce(max(o.numero),0)+1 from public.facturacion_comprobantes c left join public.facturacion_comprobantes o
      on o.empresa_id=c.empresa_id and o.codigo_arca=c.codigo_arca and o.estado in ('enviado','autorizado') where c.id=$1`, [id]));
    await db.exec("set request.jwt.claim.sub = ''; set role service_role");
    try {
      await valor('select public.facturacion_iniciar_envio($1,$2,$3)', [E, id, n]);
      return await valor('select public.facturacion_registrar_respuesta($1,$2,$3::jsonb)', [E, id, J({ resultado: 'autorizado', numero: n, cae: String(caes += 1), cae_vence: '2027-01-15' })]);
    } finally { await dueno(); }
  });
}
const emitir = async (datos) => { const id = await preparar(datos); await autorizar(id); return id; };
const notaPorImporte = (factura, importe) => ({ clase: 'nota_credito', comprobante_id: factura, motivo: 'bonificación', conceptos: [{ descripcion: 'Bonificación', importe, impuesto_porcentaje: 21 }] });
async function bonificada(lineas, bonifica, devuelve) {
  const v = await vender(lineas, 'con_factura');
  await emitir(notaPorImporte(await emitir({ clase: 'factura', venta_id: v }), bonifica));
  for (const d of devuelve) await devolver(v, [d]);
  const u = await interno(() => filas('select credito_total, credito_impuesto from public.ventas_ajustes where venta_id=$1 order by creado_en desc limit 1', [v]));
  return { venta: v, pendiente: await pendiente(v), ultimo: [Number(u[0].credito_total), Number(u[0].credito_impuesto)] };
}
igual((await bonificada([[A, 2], [B, 1]], 100, [[A, 2]])).pendiente, 10.5, 'antes: se devolvían $ 100 de más');
// Una nota en curso y una devolución en el medio: la nota quedaba autorizada sin llegar a la cuenta.
async function notaEnCurso() {
  const v = await vender([[A, 10]], 'con_factura');
  const nota = await preparar(notaPorImporte(await emitir({ clase: 'factura', venta_id: v }), 500));
  return { v, nota };
}
const trabada = await notaEnCurso();
await devolver(trabada.v, [[A, 6]]);
espera(/supera lo entregado/.test((await autorizar(trabada.nota)).aviso_cuenta), 'antes: la nota se autorizaba y no se acreditaba');

// ---------- Con el cambio ----------
await dueno();
await db.exec(readFileSync(ruta(`cambios/${CAMBIO}`), 'utf8'));
const controles = await filas(readFileSync(ruta(`cambios/comprobaciones/${CAMBIO}`), 'utf8'));
espera(controles.length === 6, 'la comprobación trae 6 filas');
igual(controles.filter((c) => !c.correcto).map((c) => c.control), [], 'comprobaciones del 030');

// ---------- Quien despacha ----------
await modulos({ facturacion: false });
await como('jefa');
const remitoDe = async (venta, item_ = A, cantidad = 1) => valor('select public.issue_sale_delivery_note($1,$2,$3,$4,$5::jsonb,$6)', [E, venta, 'Quien recibe', 'nota de entrega',
  J([{ line_no: await interno(() => valor('select linea from public.ventas_lineas where venta_id=$1 and item_id=$2', [venta, item_])), quantity: cantidad }]), randomUUID()]);
const remito = await remitoDe(v1);
await como('despacho');
igual(await filas('select id from public.ventas'), [], 'quien despacha no lee importes de ventas');
igual((await filas('select id from public.stock_remitos where id=$1', [remito])).length, 1, 'quien despacha sigue viendo el remito');
igual((await filas('select linea from public.stock_remitos_lineas where remito_id=$1', [remito])).length, 1, 'y sus renglones');
const datos = await filas('select * from public.ventas_datos_de_remitos($1,$2::uuid[])', [E, [v1]]);
igual([datos.length, Object.keys(datos[0]).sort()], [1, ['cliente_nombre', 'id', 'numero', 'pedido_id']], 'del remito sale la venta, sin importes');
await como('vendedor');
igual(await filas('select * from public.ventas_datos_de_remitos($1,$2::uuid[])', [E, [v1]]), [], 'el vendedor no ve ventas ajenas');
igual(await filas('select id from public.stock_remitos where id=$1', [remito]), [], 'ni sus remitos');
await como('ajena');
igual(await filas('select * from public.ventas_datos_de_remitos($1,$2::uuid[])', [E, [v1]]), [], 'otra empresa no consulta');
await falla('select public.ventas_sin_vendedor($1)', [E], 'otra empresa no lista ventas');
await como('jefa');
await falla('select solicitud_datos from public.ventas', [], 'nadie lee la solicitud original');

// ---------- Cobros ----------
for (const fecha of ['2099-01-01', '1990-01-01']) await falla(COBRAR, conFecha(fecha), `cobro con fecha ${fecha}`, 'no puede ser futura');
await falla(PAGAR_EN, enBanco(), 'efectivo en un banco', 'compatible con el medio');
const repetido = conFecha(hoy);
const cobro = await valor(COBRAR, repetido);
igual(await valor(COBRAR, repetido), cobro, 'reintentar un cobro devuelve el mismo');
const ASIGNAR = 'select public.assign_sale_payment_account($1,$2,$3)';
await falla(ASIGNAR, [E, cobro, banco], 'asignar efectivo a un banco', 'compatible con el medio');
espera(!(await intento(ASIGNAR, [E, cobro, caja])).error, 'asignar efectivo a la caja');

// ---------- Bonificación y devolución ----------
await modulos();
await como('jefa');
let b = await bonificada([[A, 2], [B, 1]], 100, [[A, 2]]);
igual([b.pendiente, b.ultimo], [110.5, [100, 21]], 'devuelve solo lo que quedaba del 21 %');
b = await bonificada([[A, 2], [B, 1]], 100, [[A, 1], [A, 1]]);
igual([b.pendiente, b.ultimo], [110.5, [0, 0]], 'en dos partes da lo mismo');
b = await bonificada([[A, 2], [B, 1]], 100, [[A, 2], [B, 1]]);
igual(b.pendiente, 0, 'devolver todo deja la venta en cero');
const sinBonificar = await vender([[A, 3], [B, 1]], 'con_factura');
await devolver(sinBonificar, [[A, 1]]);
igual(await pendiente(sinBonificar), 352.5, 'sin bonificación no cambia nada');
await devolver(sinBonificar, [[A, 2], [B, 1]]);
igual(await pendiente(sinBonificar), 0, 'y cierra en cero');
// Presupuesto que después se factura: el IVA está en un cargo aparte y el tope vale igual.
const presupuesto = await vender([[A, 2], [B, 1]], 'presupuesto');
await emitir(notaPorImporte(await emitir({ clase: 'factura', venta_id: presupuesto }), 100));
await devolver(presupuesto, [[A, 2]]);
igual(await pendiente(presupuesto), 100, 'Presupuesto facturado: queda lo del producto que no volvió');

// ---------- Nota en curso ----------
const curso = await notaEnCurso();
const una = await interno(() => valor('select linea from public.ventas_lineas where venta_id=$1', [curso.v]));
await falla('select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)', [E, curso.v, 'devolucion', 'motivo de prueba', J([{ line_no: una, quantity: 6, restock: false }]), randomUUID()],
  'no se devuelve con una nota en curso', 'nota de crédito sin terminar');
igual((await autorizar(curso.nota)).aviso_cuenta, null, 'la nota llega a la cuenta');
await devolver(curso.v, [[A, 6]]);
igual(await pendiente(curso.v), 0, 'y la devolución usa lo que queda');
const otraNota = await notaEnCurso();
await valor('select public.facturacion_descartar($1,$2)', [E, otraNota.nota]);
await devolver(otraNota.v, [[A, 6]]);
igual(await pendiente(otraNota.v), 484, 'descartada la nota, se puede devolver');

// ---------- Mensajes de CUIT y clasificación del IVA 0 ----------
const Z = await item('Z', 100, 0);
const conCero = await emitir({ clase: 'factura', venta_id: await vender([[Z, 1]], 'con_factura') });
await valor('select public.facturacion_guardar_opciones($1,$2::jsonb)', [E, J({ condicion_iva: 'responsable_inscripto', ingresos_brutos: '901-1', inicio_actividades: '2020-01-01', iva_cero: 'no_gravado' })]);
const notaCero = await valor('select public.facturacion_revisar($1,$2::jsonb)', [E, J({ clase: 'nota_credito', comprobante_id: conCero, motivo: 'corrección' })]);
igual([notaCero.exento, notaCero.no_gravado], [100, 0], 'la nota usa la columna de su factura');
const paraFacturar = await vender([[A, 1]], 'con_factura');
const REVISAR = 'select public.facturacion_revisar($1,$2::jsonb)';
const ponerCuit = (n) => interno(() => db.query('update public.empresas_perfil set identificacion_fiscal=$2 where empresa_id=$1', [E, n]));
await ponerCuit('30700000000');
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: paraFacturar })], 'CUIT de la empresa mal', 'datos fiscales de la empresa');
await ponerCuit(cuit);
const malo = await valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre: 'Cliente dos', condicion_iva: 'consumidor_final' })]);
await interno(async () => {
  await db.exec('set session_replication_role = replica');
  await db.query(`update public.ventas_clientes set documento_tipo='cuit', identificacion_fiscal='30700000000' where id=$1`, [malo]);
  await db.exec('set session_replication_role = origin');
});
await falla(REVISAR, [E, J({ clase: 'factura', venta_id: await vender([[A, 1]], 'con_factura', malo) })], 'CUIT del cliente mal', 'documento de Cliente dos');

// ---------- Ganancia ----------
const detalle = await filas('select * from public.erp_admin_sales_profit_detail($1,$2,$2)', [E, hoy]);
const totales = await interno(() => filas(`select v.id, v.total - coalesce((select sum(a.credito_total) from public.ventas_ajustes a where a.venta_id=v.id),0) as neto
  from public.ventas v where v.empresa_id=$1 and v.clase='mercaderia'`, [E]));
igual(detalle.filter((f) => Number(f.net_revenue) !== Number(totales.find((t) => t.id === f.sale_id).neto)).length, 0, 'la ganancia usa el neto real de cada venta');
const resumen = (await filas('select * from public.erp_admin_sales_profit_summary($1)', [E]))[0];
igual(Number(resumen.sales_total), totales.reduce((t, f) => t + Number(f.neto), 0), 'y el resumen también');
const inicio = await valor('select public.erp_operational_dashboard($1)', [E]);
igual(Number(inicio.profit_30d), Number(resumen.estimated_profit), 'Inicio muestra la misma ganancia');

// ---------- Finanzas apagada después de cobrar ----------
const saldoCaja = async () => Number((await filas('select * from public.treasury_balances($1)', [E])).find((c) => c.account_id === caja).balance);
const RECIBO = 'select public.ventas_registrar_recibo($1,$2::jsonb,$3)';
const v2 = await vender([[A, 1]], 'con_factura');
const antesDeCobrar = await saldoCaja();
const recibo = await valor(RECIBO, [E, J({ cliente_id: cliente, medios: [{ medio_pago: 'efectivo', importe: 121, cuenta_id: caja }], aplicaciones: [{ venta_id: v2, importe: 121 }], a_favor: 0 }), randomUUID()]);
igual(await saldoCaja(), antesDeCobrar + 121, 'el cobro entró en la caja');
const ANULAR = 'select public.ventas_anular_recibo($1,$2,$3)';
await rol('compras2', permisos({ inicio: 'ver', ventas_cobranzas: 'ver crear gestionar', ventas_de_todos: 'ver' })).catch(() => {});
await modulos({ finanzas: false });
await como('jefa');
espera(!(await intento(ANULAR, [E, recibo.recibo_id, 'cobro equivocado'])).error, 'sin Finanzas se puede anular un cobro que pasó por la caja');
igual(await pendiente(v2), 121, 'la venta vuelve a deber');
await modulos();
await como('jefa');
igual(await saldoCaja(), antesDeCobrar, 'y la caja queda como antes');

// ---------- Comisiones: sin vendedor, liquidar y anular con Finanzas apagada ----------
await valor('select public.ventas_guardar_opciones_comisiones($1,$2::jsonb)', [E, J({ activas: true, momento: 'al_vender', en_presupuesto: true, dia_pago: null })]).catch(async () =>
  valor('select public.ventas_guardar_opciones_comisiones($1,$2::jsonb)', [E, J({ activas: true, momento: 'vendido', en_presupuesto: true, dia_pago: null })]));
await valor('select public.ventas_guardar_vendedor($1,$2,$3::jsonb)', [E, usuarios.vendedor, J({ vende: true, gerente: false, alcance: 'equipo', incluye_propias: false, equipo: [] })]);
await valor('select public.ventas_guardar_porcentajes($1,$2::jsonb)', [E, J([{ papel: 'vendedor', porcentaje: 10, vigente_desde: hoy }])]);
const v3 = await vender([[A, 1]], 'con_factura');
const SIN = 'select public.ventas_sin_vendedor($1,$2,$3,$4)';
const huerfanas = await valor(SIN, [E, '', 0, 25]);
igual([huerfanas.total_filas, huerfanas.filas[0].venta_id, huerfanas.filas[0].neto], [1, v3, 100], 'lista la venta sin vendedor');
igual((await valor('select public.ventas_resumen_comisiones($1)', [E])).sin_vendedor, 1, 'coincide con el aviso');
igual((await valor(SIN, [E, 'nadie así', 0, 25])).total_filas, 0, 'se puede buscar');
await como('vendedor');
await falla(SIN, [E, '', 0, 25], 'el vendedor no ve las ventas de todos');
await como('jefa');
await valor('select public.ventas_corregir_comision($1,$2,$3,$4)', [E, v3, usuarios.vendedor, 'la vendió esta persona']);
igual((await valor(SIN, [E, '', 0, 25])).total_filas, 0, 'asignada, sale de la lista');
const liquidar = [E, hoy, J([{ persona_id: usuarios.vendedor, importe: 10 }]), randomUUID()];
const LIQUIDAR = 'select public.ventas_liquidar_comisiones($1,$2,$3::jsonb,$4)';
const liquidacion = (await valor(LIQUIDAR, liquidar))[0].liquidacion_id;
igual((await valor(LIQUIDAR, liquidar))[0].liquidacion_id, liquidacion, 'reintentar no liquida dos veces');
const antesDePagar = await saldoCaja();
await valor('select public.ventas_pagar_liquidacion($1,$2,$3::jsonb,$4)', [E, liquidacion, J({ medio_pago: 'efectivo', cuenta_id: caja, fecha: hoy, referencia: '' }), randomUUID()]);
igual(await saldoCaja(), antesDePagar - 10, 'el pago salió de la caja');
await modulos({ finanzas: false });
await como('jefa');
espera(!(await intento('select public.ventas_anular_pago_liquidacion($1,$2,$3)', [E, liquidacion, 'pago equivocado'])).error, 'sin Finanzas se anula el pago de una comisión');
await modulos();
await como('jefa');
igual(await saldoCaja(), antesDePagar, 'y el dinero vuelve a la caja');

// ---------- Cada rol, sobre las mismas operaciones ----------
await modulos({ facturacion: false });
await como('jefa');
const C = await valor('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({ codigo: 'C', nombre: 'Producto C', tipo: 'producto_terminado', unit_id: unidad,
  category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: '7', precio_venta_ars: '', activo: 'true' })]);
await valor('select public.erp_set_finished_product_price($1,$2,$3)', [E, C, 100]);
await valor(`select public.post_stock_operation($1,$2,$3,null,'ingreso',1000,'carga inicial',$4,null,null)`, [E, C, D, randomUUID()]);
const PEDIR = 'select public.ventas_crear_pedido($1,$2::jsonb,$3)';
const datosPedido = (extra = {}) => [E, J({ cliente_id: cliente, lineas: [{ item_id: C, cantidad: 2, precio_esperado: 100 }], ...extra }), randomUUID()];
const idPedido = (r) => r?.pedido_id ?? r?.id ?? r;
const pedido = idPedido(await valor(PEDIR, datosPedido()));
const v4 = await vender([[C, 2]]);
const linea4 = await interno(() => valor('select linea from public.ventas_lineas where venta_id=$1', [v4]));
const recibo4 = (await valor(RECIBO, [E, J({ cliente_id: cliente, medios: [{ medio_pago: 'efectivo', importe: 50, cuenta_id: caja }], aplicaciones: [{ venta_id: v4, importe: 50 }], a_favor: 0 }), randomUUID()])).recibo_id;
const ENTREGAR = 'select public.ventas_entregar_pedido($1,$2,$3::jsonb,$4)';
const VENDER_SIN_MARCA = VENDER.replace(',$11', '');
const venta = () => [E, cliente, 'nota', J([{ item_id: C, warehouse_id: D, quantity: 1, expected_unit_price: 100 }]), randomUUID(), null, 'pendiente', null, null, null];
const MATRIZ = [
  ['vender', VENDER_SIN_MARCA, venta, 'vendedor gerente administracion'],
  ['tomar un pedido', PEDIR, () => datosPedido(), 'vendedor gerente administracion'],
  ['entregar un pedido de otra persona', ENTREGAR, () => [E, pedido, J({ lineas: [{ linea: 1, cantidad: 1, deposito_id: D }] }), randomUUID()], 'despacho gerente administracion'],
  ['cobrar', RECIBO, () => [E, J({ cliente_id: cliente, medios: [{ medio_pago: 'otro', importe: 10 }], aplicaciones: [{ venta_id: v4, importe: 10 }], a_favor: 0 }), randomUUID()], 'administracion'],
  ['anular un cobro', ANULAR, () => [E, recibo4, 'motivo de prueba'], 'administracion'],
  ['recibir una devolución', 'select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)', () => [E, v4, 'devolucion', 'motivo de prueba', J([{ line_no: linea4, quantity: 1, restock: true }]), randomUUID()], 'gerente administracion'],
  ['cancelar un pedido', 'select public.ventas_cancelar_pedido($1,$2,$3)', () => [E, pedido, 'motivo de prueba'], 'gerente administracion'],
  ['cambiar un precio', 'select public.erp_set_finished_product_price($1,$2,$3)', () => [E, C, 150], 'gerente'],
  ['ver la ganancia', 'select count(*) from public.erp_admin_sales_profit_detail($1,$2,$2)', () => [E, hoy], ''],
  ['ver lo que se debe pagar en comisiones de todos', SIN, () => [E, '', 0, 25], 'administracion'],
  ['ver la cuenta de un cliente', 'select public.ventas_cuenta_cliente($1,$2,null,null,0)', () => [E, cliente], 'vendedor gerente administracion consulta'],
  ['ver el pedido de otra persona', 'select public.ventas_detalle_pedido($1,$2)', () => [E, pedido], 'gerente administracion consulta'],
];
const ROLES = PERSONAS.filter((n) => !['jefa', 'otro'].includes(n));
for (const [accion, sql, p, permitidos] of MATRIZ) {
  const pueden = [];
  for (const quien of ['jefa', ...ROLES]) {
    await como(quien);
    await db.exec('begin');
    const r = await intento(sql, p());
    await db.exec('rollback');
    if (!r.error) pueden.push(quien);
    else espera(/^42501|inexistente/.test(r.error), `${accion} · ${quien}: falló por otra cosa (${r.error})`);
  }
  igual(pueden.sort(), ['jefa', ...permitidos.split(' ').filter(Boolean)].sort(), `quién puede ${accion}`);
}
for (const quien of ROLES) {
  await como(quien);
  const ve = ['gerente', 'administracion', 'consulta'].includes(quien);
  igual((await filas('select id from public.ventas where id=$1', [v4])).length, ve ? 1 : 0, `${quien}: leer una venta ajena`);
  igual((await filas('select precio_unitario from public.ventas_lineas where venta_id=$1', [v4])).length, ve ? 1 : 0, `${quien}: leer sus precios`);
  await falla('select costo_unitario_estimado from public.ventas_lineas limit 1', [], `${quien}: leer costos`);
}

// ---------- Cada combinación de módulos: vender, entregar, cobrar, devolver y anular ----------
const saldo = () => interno(async () => Number(await valor('select coalesce(sum(cantidad),0) from public.stock_saldos where empresa_id=$1 and item_id=$2', [E, C])));
const deuda = () => interno(async () => Number(await valor('select deuda from private.ventas_deuda($1,$2)', [E, cliente])));
for (let n = 0; n < 16; n += 1) {
  const m = { stock: Boolean(n & 1), produccion: Boolean(n & 2), finanzas: Boolean(n & 4), facturacion: Boolean(n & 8) };
  const cual = `con ${Object.keys(m).filter((k) => m[k]).join(', ') || 'solo Ventas'}`;
  await modulos(m);
  await como('jefa');
  const [stockAntes, deudaAntes] = [await saldo(), await deuda()];
  const marca = m.facturacion ? 'presupuesto' : null;
  try {
    const p = venta();
    const directa = m.facturacion ? [VENDER, [...p, marca]] : [VENDER_SIN_MARCA, p];
    const id = await valor(...directa);
    igual(await valor(...directa), id, `${cual}: reintentar no vende dos veces`);
    igual((await intento(VENDER, [...venta(), m.facturacion ? null : 'presupuesto'])).error !== undefined, true, `${cual}: la marca se pide solo con Facturación`);
    const ped = idPedido(await valor(PEDIR, datosPedido(marca ? { marca } : {})));
    const entrega = [E, ped, J({ lineas: [{ linea: 1, cantidad: 2, ...(m.stock ? { deposito_id: D } : {}) }] }), randomUUID()];
    const hecha = await valor(ENTREGAR, entrega);
    igual((await valor(ENTREGAR, entrega)).venta_id, hecha.venta_id, `${cual}: reintentar no entrega dos veces`);
    igual(stockAntes - await saldo(), m.stock ? 3 : 0, `${cual}: stock que salió`);
    igual(await deuda() - deudaAntes, 300, `${cual}: deuda`);
    const conCaja = { cliente_id: cliente, medios: [{ medio_pago: 'efectivo', importe: 300, ...(m.finanzas ? { cuenta_id: caja } : {}) }],
      aplicaciones: [{ venta_id: id, importe: 100 }, { venta_id: hecha.venta_id, importe: 200 }], a_favor: 0 };
    if (!m.finanzas) await falla(RECIBO, [E, J({ ...conCaja, medios: [{ medio_pago: 'efectivo', importe: 300, cuenta_id: caja }] }), randomUUID()], `${cual}: sin Finanzas no hay caja`);
    const cobrado = [E, J(conCaja), randomUUID()];
    const r = await valor(RECIBO, cobrado);
    igual((await valor(RECIBO, cobrado)).recibo_id, r.recibo_id, `${cual}: reintentar no cobra dos veces`);
    igual(await deuda() - deudaAntes, 0, `${cual}: cobrado`);
    await valor(ANULAR, [E, r.recibo_id, 'motivo de prueba']);
    for (const [v, cantidad] of [[id, 1], [hecha.venta_id, 2]]) {
      const linea = await interno(() => valor('select linea from public.ventas_lineas where venta_id=$1', [v]));
      const anulacion = [E, v, 'anulacion', 'motivo de prueba', J([{ line_no: linea, quantity: cantidad, restock: m.stock, ...(v === id ? {} : { reorder: false }) }]), randomUUID()];
      const a = await valor('select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)', anulacion);
      igual(await valor('select public.adjust_sale($1,$2,$3,$4,$5::jsonb,$6)', anulacion), a, `${cual}: reintentar no anula dos veces`);
    }
    igual([await saldo(), await deuda()], [stockAntes, deudaAntes], `${cual}: anulado todo, stock y deuda como al principio`);
    const fabricar = await intento('select public.ventas_fabricar_faltante($1,$2,null,$3,null,$4)', [E, pedido, D, randomUUID()]);
    espera(m.produccion ? !fabricar.error?.startsWith('42501') : fabricar.error?.startsWith('42501'), `${cual}: fabricar solo con Producción (${fabricar.error})`);
  } catch (e) { fallas.push(`${cual}: ${e.code} ${e.message}`); }
}
await interno(() => db.query(`update public.empresas set modulos=$2 where id=$1`, [E, J({ ...TODOS, ventas: false })]));
await como('jefa');
await falla(PEDIR, datosPedido(), 'sin el módulo Ventas no hay pedidos');
igual(await filas('select id from public.ventas'), [], 'sin el módulo Ventas no se leen ventas');
espera(!(await intento(`select public.post_stock_operation($1,$2,$3,null,'ingreso',1,'carga',$4,null,null)`, [E, C, D, randomUUID()])).error, 'y Stock sigue igual');

// ---------- Deshacer y volver a aplicar ----------
await dueno();
await db.exec(readFileSync(ruta(`cambios/deshacer/${CAMBIO}`), 'utf8'));
await db.exec(readFileSync(ruta(`cambios/${CAMBIO}`), 'utf8'));
igual((await filas(readFileSync(ruta(`cambios/comprobaciones/${CAMBIO}`), 'utf8'))).filter((c) => !c.correcto), [], 'deshacer y volver a aplicar');

console.log(`${ok} comprobaciones bien, ${fallas.length} con fallas`);
for (const f of fallas) console.log(`- ${f}`);
process.exit(fallas.length ? 1 : 0);
