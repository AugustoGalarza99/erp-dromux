// Empresa lista para facturar en la base local, y el puente que usa la conexión con ARCA para hablar con esa base.
import { randomUUID } from 'node:crypto';
import { crearBase } from './base.mjs';

const J = JSON.stringify;

export async function empresaParaFacturar({ cuit, condicion = 'responsable_inscripto', punto = 3 }) {
  const db = await crearBase({ mostrar: false });
  const usuarios = Object.fromEntries(['jefa', 'consulta', 'ajena'].map((n) => [n, randomUUID()]));
  for (const [nombre, id] of Object.entries(usuarios)) await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${nombre}@ejemplo.test`]);

  // Una sola conexión: cada consulta espera su turno, y entre consulta y consulta los pedidos se mezclan.
  let turno = Promise.resolve();
  const con = (rol, usuario, sql, p = []) => {
    const mia = turno.then(async () => {
      await db.exec(`reset role; set request.jwt.claim.sub = '${usuario ?? ''}'; ${rol ? `set role ${rol};` : ''}`);
      try { return (await db.query(sql, p)).rows; } finally { await db.exec('reset role'); }
    });
    turno = mia.catch(() => {});
    return mia;
  };
  const uno = (filas) => Object.values(filas[0] ?? {})[0];
  const persona = async (sql, p, quien = 'jefa') => uno(await con('authenticated', usuarios[quien], sql, p));
  const dueno = (sql, p) => con(null, null, sql, p);
  const rpc = async (funcion, datos, usuario) => {
    const claves = Object.keys(datos);
    const valores = Object.values(datos).map((v) => (v !== null && typeof v === 'object' ? J(v) : v));
    return uno(await con(usuario ? 'authenticated' : 'service_role', usuario,
      `select to_jsonb(public.${funcion}(${claves.map((c, i) => `${c} => $${i + 1}`).join(', ')}))`, valores)) ?? null;
  };

  const E = await persona("select public.create_company('Empresa A')");
  await dueno(`update public.empresas set modulos = modulos || '{"stock":true,"ventas":true,"finanzas":true,"facturacion":true}' where id=$1`, [E]);
  const rol = await persona('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, 'Consulta', 'consulta', J([{ resource: 'inicio', action: 'ver' }, { resource: 'facturacion', action: 'ver' }, { resource: 'ventas_de_todos', action: 'ver' }])]);
  await dueno('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios.consulta, rol]);
  const unidad = await persona(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud) values ($1,'un','Unidad','un','cantidad') returning id`, [E]);
  const deposito = await persona(`insert into public.stock_depositos(empresa_id,codigo,nombre) values ($1,'central','Central') returning id`, [E]);
  const producto = async (codigo, precio, iva) => {
    const id = await persona('select public.save_item_with_cost($1,null,$2::jsonb,null,false)', [E, J({ codigo, nombre: `Producto ${codigo}`, tipo: 'producto_terminado', unit_id: unidad,
      category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'true', costo_referencia_ars: '', precio_venta_ars: '', activo: 'true' })]);
    await persona('select public.erp_set_finished_product_price($1,$2,$3)', [E, id, precio]);
    await dueno(`insert into public.ventas_items_config(empresa_id,item_id,impuesto_porcentaje) values ($1,$2,$3)
      on conflict (empresa_id,item_id) do update set impuesto_porcentaje=$3`, [E, id, iva]);
    return id;
  };
  const cliente = (nombre, condicionIva, tipo, documento) => persona('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J({ nombre, condicion_iva: condicionIva,
    ...(tipo && { documento_tipo: tipo, identificacion_fiscal: documento }) })]);
  const vender = (clienteId, lineas) => persona('select public.post_sale_with_payment($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11)', [E, clienteId, 'prueba',
    J(lineas.map(([item, cantidad, precio]) => ({ item_id: item, warehouse_id: deposito, quantity: cantidad, expected_unit_price: precio }))), randomUUID(), null, 'pendiente', null, null, null, 'con_factura']);
  const datosFiscales = async () => {
    await persona('select public.facturacion_guardar_opciones($1,$2::jsonb)', [E, J({ condicion_iva: condicion, ingresos_brutos: '901-1', inicio_actividades: '2020-01-01' })]);
    await persona('select public.facturacion_guardar_punto_venta($1,null,$2::jsonb)', [E, J({ numero: punto, nombre: 'Central', predeterminado: true })]);
    await dueno(`insert into public.empresas_perfil(empresa_id,razon_social,identificacion_fiscal,direccion) values ($1,'Empresa A',$2,'Calle 1')
      on conflict (empresa_id) do update set razon_social='Empresa A', identificacion_fiscal=$2, direccion='Calle 1'`, [E, cuit]);
  };
  const crear = async (datos) => {
    const r = await persona('select public.facturacion_revisar($1,$2::jsonb)', [E, J(datos)]);
    return persona('select public.facturacion_crear($1,$2::jsonb,$3)', [E, J({ ...datos, total_esperado: r.total, suma_a_cuenta_esperada: r.suma_a_cuenta }), randomUUID()]);
  };
  const ver = async (id) => (await dueno('select * from public.facturacion_comprobantes where id=$1', [id]))[0];
  // Como si hubieran pasado 11 minutos desde los intentos.
  const pasarTiempo = () => dueno(`update public.facturacion_comprobantes set intento_en = intento_en - interval '11 minutes',
    intento_previo_en = intento_previo_en - interval '11 minutes' where estado = 'enviado'`);
  return { db, E, usuarios, persona, dueno, rpc, producto, cliente, vender, datosFiscales, crear, ver, pasarTiempo };
}
