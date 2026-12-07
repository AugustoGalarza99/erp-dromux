// Procesos internos de una fórmula (016), en la base local.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crearBase } from './base.mjs';

const db = await crearBase({ mostrar: false });
const [jefa, lector, ajena] = [randomUUID(), randomUUID(), randomUUID()];
await db.query(`insert into auth.users(id,email) values ($1,'jefa@ejemplo.test'),($2,'lector@ejemplo.test'),
  ($3,'ajena@ejemplo.test')`, [jefa, lector, ajena]);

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
const unidad = await valor(`insert into public.stock_unidades(empresa_id,codigo,nombre,simbolo,magnitud)
  values ($1,'kg','Kilo','kg','masa') returning id`, [empresa]);
await como(ajena);
const otra = await valor("select public.create_company('Empresa B')");
await como(jefa);

const item = (codigo, tipo) => bien(
  'select public.save_item_with_cost($1,null,$2::jsonb,null,false)',
  [empresa, J({ codigo, nombre: `Ítem ${codigo}`, tipo, unit_id: unidad, category_id: null, codigo_barras: '', descripcion: '', stock_minimo: '0', seguir_lotes: 'false', stock_infinito: 'false', costo_referencia_ars: tipo === 'materia_prima' ? '10' : '', precio_venta_ars: '', activo: 'true', ...{} })],
  `ítem ${codigo}`);
const GUARDAR = 'select public.produccion_guardar_formula_procesos($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)';
const guardar = (producto, { base = 100, usa = true, lineas = [], procesos = [], emp = empresa } = {}) =>
  [emp, producto, base, false, 1, usa, J(lineas), J(procesos)];
const proceso = (nombre, lineas, instrucciones = '') => ({
  nombre, instrucciones, lineas: lineas.map(([componente_id, cantidad]) => ({ componente_id, cantidad })),
});
const totales = async (producto) => {
  await dueno();
  const lista = await filas(`select componente_id, cantidad::numeric c from public.produccion_formulas_lineas
    where empresa_id=$1 and producto_id=$2`, [empresa, producto]);
  await como(jefa);
  return new Map(lista.map((l) => [l.componente_id, Number(l.c)]));
};

const agua = await item('AGUA', 'materia_prima');
const a = await item('MPA', 'materia_prima');
const b = await item('MPB', 'materia_prima');
const producto = await item('PT', 'producto_terminado');

/* ---------- Con procesos: el total es la suma, el mismo material puede repetirse ---------- */
await bien(GUARDAR, guardar(producto, {
  procesos: [proceso('Dispersión', [[agua, 97.985], [a, 2]], 'Dispersar primero'), proceso('Reducción', [[agua, 53.196], [b, 1.5]])],
}), 'guardar con 2 procesos');
let t = await totales(producto);
espera(t.size === 3 && Math.abs(t.get(agua) - 151.181) < 1e-9 && t.get(a) === 2 && t.get(b) === 1.5, 'total por componente = suma de procesos');
espera(await valor('select usa_procesos from public.produccion_formulas where empresa_id=$1 and producto_id=$2', [empresa, producto]) === true, 'marca usa_procesos');
const lista = await filas(`select p.orden, p.nombre, count(l.*)::int n from public.produccion_formulas_procesos p
  left join public.produccion_formulas_procesos_lineas l on l.proceso_id = p.id
  where p.empresa_id=$1 and p.producto_id=$2 group by 1,2 order by 1`, [empresa, producto]);
espera(lista.length === 2 && lista[0].nombre === 'Dispersión' && lista[0].n === 2 && lista[1].orden === 2, 'procesos en orden con sus líneas');

/* ---------- Volver a guardar reemplaza, sin duplicar ---------- */
await bien(GUARDAR, guardar(producto, { procesos: [proceso('Único', [[a, 3]]), proceso('Segundo', [[agua, 1]])] }), 'guardar de nuevo');
espera(await valor('select count(*)::int from public.produccion_formulas_procesos where empresa_id=$1 and producto_id=$2', [empresa, producto]) === 2, 'no se duplican procesos');
espera(await valor('select count(*)::int from public.produccion_formulas_procesos_lineas where empresa_id=$1', [empresa]) === 2, 'no quedan líneas viejas');
t = await totales(producto);
espera(t.size === 2 && t.get(a) === 3 && t.get(agua) === 1, 'totales actualizados');

/* ---------- Validaciones ---------- */
const p1 = proceso('P1', [[a, 1]]);
await falla(GUARDAR, guardar(producto, { procesos: [p1, proceso('p1', [[b, 1]])] }), 'nombre repetido', 'repitas el nombre');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('X', [[a, 1], [a, 2]])] }), 'componente repetido en un proceso', 'mismo proceso');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('X', [[a, -1]])] }), 'cantidad negativa', 'inválida');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('X', [[a, 1.1234567]])] }), 'más de 6 decimales', 'inválida');
await falla(GUARDAR, guardar(producto, { procesos: [proceso(' ', [[a, 1]])] }), 'nombre vacío', 'nombre');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('X', [])] }), 'proceso sin componentes', 'componentes');
await falla(GUARDAR, guardar(producto, { procesos: [] }), 'sin procesos', 'procesos');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('X', [[producto, 1]])] }), 'el producto dentro de sí mismo');
await falla(GUARDAR, guardar(producto, { procesos: Array.from({ length: 21 }, (_, n) => proceso(`P${n}`, [[a, 1]])) }), 'más de 20 procesos', 'procesos');
espera(await valor('select count(*)::int from public.produccion_formulas_procesos where empresa_id=$1 and producto_id=$2', [empresa, producto]) === 2, 'un error no deja cambios a medias');

/* ---------- Escala: 5 procesos de 100 componentes ---------- */
const muchos = [];
for (let n = 0; n < 100; n += 1) muchos.push(await item(`M${n}`, 'materia_prima'));
const grande = await item('PG', 'producto_terminado');
const inicio = Date.now();
await bien(GUARDAR, guardar(grande, {
  procesos: Array.from({ length: 5 }, (_, p) => proceso(`Proceso ${p + 1}`, muchos.map((m, n) => [m, n + 1]))),
}), '5 procesos x 100 componentes');
const tiempo = Date.now() - inicio;
t = await totales(grande);
espera(t.size === 100 && t.get(muchos[9]) === 50, 'total de 500 líneas = 100 componentes sumados');

/* ---------- Sin procesos: igual que antes; destildar borra el detalle ---------- */
await bien(GUARDAR, guardar(producto, { usa: false, lineas: [{ component_id: a, quantity: 4 }] }), 'guardar sin procesos');
espera(await valor('select count(*)::int from public.produccion_formulas_procesos where empresa_id=$1 and producto_id=$2', [empresa, producto]) === 0, 'sin procesos no quedan procesos');
espera(await valor('select usa_procesos from public.produccion_formulas where empresa_id=$1 and producto_id=$2', [empresa, producto]) === false, 'desmarca usa_procesos');
t = await totales(producto);
espera(t.size === 1 && t.get(a) === 4, 'líneas simples guardadas');

/* ---------- Permisos y aislamiento ---------- */
await bien(GUARDAR, guardar(producto, { procesos: [proceso('P', [[a, 1]])] }), 'volver a procesos');
const rolLectura = await bien('select public.create_company_role($1,$2,$3,$4::jsonb)',
  [empresa, 'lectura2', 'lectura2', J([{ resource: 'inicio', action: 'ver' }, { resource: 'produccion_formulas', action: 'ver' }])], 'rol de lectura');
await dueno();
await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [empresa, lector, rolLectura]);
await como(lector);
await falla(GUARDAR, guardar(producto, { procesos: [proceso('Z', [[a, 1]])] }), 'quien solo ve no edita', '42501');
const vistos = (await filas('select 1 from public.produccion_formulas_procesos where empresa_id=$1', [empresa])).length; espera(vistos === 6, 'quien ve, lee los procesos (ve ' + vistos + ')'); espera((await filas('select 1 from public.produccion_formulas where empresa_id=$1', [empresa])).length === 2, 'quien ve, lee las fórmulas');
await falla('insert into public.produccion_formulas_procesos(empresa_id,producto_id,orden,nombre) values ($1,$2,9,\'directo\')', [empresa, producto], 'sin escritura directa', 'permission');
await como(ajena);
espera((await filas('select 1 from public.produccion_formulas_procesos')).length === 0, 'otra empresa no ve procesos');
espera((await filas('select 1 from public.produccion_formulas_procesos_lineas')).length === 0, 'otra empresa no ve líneas de procesos');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('Z', [[a, 1]])] }), 'otra empresa no edita', '42501');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('Z', [[a, 1]])], emp: otra }), 'producto de otra empresa');
await db.exec('reset role; set request.jwt.claim.sub = \'\'; set role anon;');
await falla(GUARDAR, guardar(producto, { procesos: [proceso('Z', [[a, 1]])] }), 'sin sesión no se ejecuta', 'permission');
await dueno();

/* ---------- Comprobaciones y deshacer ---------- */
const control = await filas(leerCambio('comprobaciones/016_produccion_formulas_procesos.sql'));
espera(control.length === 6 && control.every((r) => r.correcto === true),
  `comprobación 016: ${control.filter((r) => r.correcto !== true).map((r) => r.control).join(', ')}`);
await db.exec(leerCambio('deshacer/016_produccion_formulas_procesos.sql'));
espera(await valor(`select count(*)::int from information_schema.tables where table_name like 'produccion_formulas_procesos%'`) === 0, 'deshacer quita las tablas');
espera(await valor('select count(*)::int from public.produccion_formulas_lineas where empresa_id=$1', [empresa]) > 0, 'deshacer conserva las líneas totales');
await db.exec(leerCambio('016_produccion_formulas_procesos.sql'));
espera(await valor(`select count(*)::int from information_schema.tables where table_name like 'produccion_formulas_procesos%'`) === 2, 'se puede volver a aplicar');

console.log(`5 procesos x 100 componentes: ${tiempo} ms (base local)`);
console.log(`comprobaciones correctas ${ok}, con falla ${fallas.length}`);
console.log(fallas.join('\n'));
await db.close();
process.exit(fallas.length ? 1 : 0);
