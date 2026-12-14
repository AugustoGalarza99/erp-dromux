// Envasado con stock por presentación (017), en la base local.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const db = await crearBase({ mostrar: false });
const [jefa, ajena] = [randomUUID(), randomUUID()];
await db.query(`insert into auth.users(id,email) values ($1,'jefa@ejemplo.test'),($2,'ajena@ejemplo.test')`, [jefa, ajena]);

let ok = 0;
const fallas = [];
const J = JSON.stringify;
const como = (usuario) => db.exec(`reset role; set request.jwt.claim.sub = '${usuario}'; set role authenticated;`);
const dueno = () => db.exec('reset role');
const filas = async (sql, p = []) => (await db.query(sql, p)).rows;
const valor = async (sql, p = []) => Object.values((await filas(sql, p))[0] ?? {})[0];
const espera = (condicion, texto) => {
  if (condicion) ok += 1;
  else fallas.push(texto);
};
async function bien(sql, p, texto) {
  try {
    const resultado = await valor(sql, p);
    ok += 1;
    return resultado;
  } catch (error) {
    fallas.push(`${texto}: ${error.message}`);
    return null;
  }
}
async function falla(sql, p, texto, patron) {
  try {
    await valor(sql, p);
    fallas.push(`${texto}: se permitió`);
  } catch (error) {
    if (patron && !`${error.code} ${error.message}`.includes(patron)) fallas.push(`${texto}: ${error.code} ${error.message}`);
    else ok += 1;
  }
}
const leerCambio = (ruta) => readFileSync(fileURLToPath(new URL(`../cambios/${ruta}`, import.meta.url)), 'utf8');

await como(jefa);
const empresa = await valor("select public.create_company('Empresa A')");
const unidad = async (codigo, simbolo, magnitud) => valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,$2,$2,$3,$4) returning id`, [empresa, codigo, simbolo, magnitud]);
const litro = await unidad('lt', 'L', 'volumen');
const un = await unidad('un', 'un', 'cantidad');
const deposito = await valor(`insert into public.stock_depositos(empresa_id,codigo,nombre)
  values ($1,'central','Central') returning id`, [empresa]);

const item = (codigo, tipo, unidadId, costo = '10') => bien(
  'select public.save_item_with_cost($1,null,$2::jsonb,null,false)',
  [empresa, J({ codigo, nombre: `Ítem ${codigo}`, tipo, unit_id: unidadId, category_id: null, codigo_barras: '',
    descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false',
    costo_referencia_ars: costo, precio_venta_ars: '', activo: 'true' })],
  `ítem ${codigo}`);
const mover = (id, tipo, cantidad) => bien(
  'select public.post_stock_operation($1,$2,$3,null,$4,$5,$6,$7,null,null)',
  [empresa, id, deposito, tipo, cantidad, 'Carga de prueba', randomUUID()], `movimiento ${tipo}`);
const saldo = async (id) => {
  await dueno();
  const n = Number(await valor('select coalesce(sum(cantidad),0) from public.stock_saldos where item_id=$1', [id]) ?? 0);
  await como(jefa);
  return n;
};

const granel = await item('GR', 'semielaborado', litro);
const envase = await item('ENV20', 'insumo', un, '100');
const tipo = (nombre, capacidad) => bien('select public.save_production_packaging_type($1,null,$2,$3,$4,true)',
  [empresa, nombre, capacidad, litro], `tipo ${nombre}`);
const t20 = await tipo('Envase 20', 20);
const t10 = await tipo('Envase 10', 10);
const t1 = await tipo('Envase 1', 1);

await bien('select public.produccion_asignar_envase_vacio($1,$2,$3)', [empresa, t20, envase], 'asignar envase vacío');
const CREAR = 'select public.produccion_crear_presentaciones($1,$2,$3::uuid[])';
espera(await bien(CREAR, [empresa, granel, [t20, t10, t1]], 'crear presentaciones') === 3, 'crea 3 presentaciones');
espera(await valor(CREAR, [empresa, granel, [t20, t10, t1]]) === 0, 'crear de nuevo no duplica');

const de = async () => valor('select public.produccion_presentaciones_de($1,$2)', [empresa, granel]);
const presentaciones = (await de()).presentaciones;
const [p20, p10, p1] = presentaciones;
espera(p20.contenido == 20 && p20.codigo === 'GR-20' && p1.contenido == 1, 'orden y códigos de las presentaciones');

await mover(granel, 'ingreso', 400);
await mover(envase, 'ingreso', 50);

const ENVASAR = 'select public.produccion_envasar($1,$2,null,$3,$3,null,$4::jsonb,$5,$6,$7)';
const lineas = J([{ presentacion_id: p20.id, unidades: '15' }, { presentacion_id: p10.id, unidades: '7' },
  { presentacion_id: p1.id, unidades: '2' }]);
const solicitud = randomUUID();
const args = [empresa, granel, deposito, lineas, 3, 'Envasado de prueba', solicitud];
const envasado = await bien(ENVASAR, args, 'envasar 15/7/2 con merma');
espera(await saldo(granel) === 400 - 372 - 3, 'descuenta granel y merma');
espera(await saldo(p20.producto_id) === 15 && await saldo(p10.producto_id) === 7 && await saldo(p1.producto_id) === 2, 'ingresa unidades por presentación');
espera(await saldo(envase) === 35, 'descuenta envases vacíos');
espera(await valor(ENVASAR, args) === envasado && await saldo(p20.producto_id) === 15, 'reintento no duplica');
await falla(ENVASAR, [empresa, granel, deposito, lineas, 0, 'Envasado de prueba', solicitud], 'misma solicitud, otros datos', 'otros datos');
await falla(ENVASAR, [empresa, granel, deposito, J([{ presentacion_id: p20.id, unidades: '5' }]), 0, 'Sin granel', randomUUID()], 'sin granel suficiente');
espera(await saldo(envase) === 35, 'el envasado fallido no deja movimientos');
await falla(ENVASAR, [empresa, granel, deposito, J([{ presentacion_id: p20.id, unidades: '1.5' }]), 0, 'Decimal', randomUUID()], 'unidades decimales', 'enteras');

const familias = await valor('select public.stock_familias_presentacion($1,$2,0)', [empresa, '']);
espera(familias.total === 1 && Number(familias.filas[0].envasado) === 372 && Number(familias.filas[0].granel) === 25, 'vista por familia');
const historial = await valor('select public.produccion_envasados_pagina($1,null,0)', [empresa]);
espera(historial.total === 1 && historial.filas[0].detalle.includes('15 × '), 'historial');
await dueno();
const costo = Number(await valor(`select costo_unitario from public.produccion_envasados_lineas where envasado_id=$1 and item_id=$2`, [envasado, p20.producto_id]));
await como(jefa);
espera(Math.abs(costo - (10 * 20 * (1 + 3 / 372) + 100)) < 0.01, `costo por presentación con merma y envase (${costo})`);
await falla('select 1 from public.produccion_envasados', [], 'lectura directa', '42501');

const ANULAR = 'select public.produccion_anular_envasado($1,$2,$3)';
await mover(p20.producto_id, 'egreso', 1);
await falla(ANULAR, [empresa, envasado, 'prueba de anulación'], 'anular con unidades usadas', 'Ya se usaron');
espera(await saldo(p10.producto_id) === 7, 'anulación fallida no mueve nada');
await mover(p20.producto_id, 'ingreso', 1);
await bien(ANULAR, [empresa, envasado, 'prueba de anulación'], 'anular');
espera(await saldo(granel) === 400 && await saldo(envase) === 50 && await saldo(p20.producto_id) === 0, 'la anulación restituye todo');
await bien(ANULAR, [empresa, envasado, 'prueba de anulación'], 'anular dos veces');
espera(await saldo(granel) === 400, 'segunda anulación no mueve stock');

await falla('select public.save_production_packaging_type($1,$2,$3,$4,$5,true)', [empresa, t20, 'Envase 20', 25, litro], 'cambiar capacidad usada', 'ya tiene presentaciones');

await como(ajena);
await valor("select public.create_company('Empresa B')");
await falla('select public.produccion_presentaciones_de($1,$2)', [empresa, granel], 'otra empresa no ve', '42501');
await falla(ENVASAR, [...args.slice(0, 6), randomUUID()], 'otra empresa no envasa', '42501');

await dueno();
const controles = await filas(leerCambio('comprobaciones/017_produccion_envasado_por_presentacion.sql'));
espera(controles.length === 4 && controles.every((c) => c.ok), `comprobaciones: ${J(controles.filter((c) => !c.ok))}`);
await falla(leerCambio('deshacer/017_produccion_envasado_por_presentacion.sql').replace('begin;', '').replace('commit;', ''), [], 'deshacer con envasados', '');

console.log(`${ok} de ${ok + fallas.length} comprobaciones`);
for (const falla of fallas) console.log('  FALLA', falla);
process.exit(fallas.length ? 1 : 0);
