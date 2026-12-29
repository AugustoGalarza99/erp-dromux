// La pantalla de Clientes contra la base local: importar desde Excel sin duplicar y que cada rol vea lo suyo.
import { randomUUID } from 'node:crypto';
import { crearBase } from './base.mjs';
import { importarClientes, leerFilas, revisarFilas, COLUMNAS } from '../../../src/modulos/ventas/clientes/importacionClientes.js';

const db = await crearBase({ mostrar: false });
const usuarios = { jefa: randomUUID(), vendedor: randomUUID(), otro: randomUUID() };
for (const [nombre, id] of Object.entries(usuarios)) {
  await db.query('insert into auth.users(id,email) values ($1,$2)', [id, `${nombre}@ejemplo.test`]);
}
let ok = 0;
const fallas = [];
const J = JSON.stringify;
const igual = (real, esperado, texto) => { if (J(real) === J(esperado)) ok += 1; else fallas.push(`${texto}: dio ${J(real)}, se esperaba ${J(esperado)}`); };
const como = (quien) => db.exec(`reset role; set request.jwt.claim.sub = '${usuarios[quien]}'; set role authenticated;`);
const dueno = () => db.exec('reset role');
const valor = async (sql, p = []) => Object.values((await db.query(sql, p)).rows[0] ?? {})[0];

await como('jefa');
const E = await valor("select public.create_company('Empresa A')");
await dueno();
await db.query(`update public.empresas set modulos='{"stock":true,"ventas":true}' where id=$1`, [E]);
for (const quien of ['vendedor', 'otro']) {
  await como('jefa');
  const permisos = ['ventas_clientes ver crear editar', 'ventas_pedidos ver crear'].flatMap((t) => {
    const [resource, ...acciones] = t.split(' ');
    return acciones.map((action) => ({ resource, action }));
  });
  const rol = await valor('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, `Rol ${quien}`, `rol_${quien}`, J(permisos)]);
  await dueno();
  await db.query('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios[quien], rol]);
}

// La hoja como la entrega el lector de Excel: títulos en la primera fila.
const letras = COLUMNAS.map((_, i) => String.fromCharCode(65 + i));
const hoja = (filas) => [COLUMNAS, ...filas.map((f) => COLUMNAS.map((c) => f[c] ?? ''))].map((celdas, i) => ({
  number: i + 1, numericColumns: [], values: Object.fromEntries(celdas.map((v, n) => [letras[n], v])),
}));
const clientes = () => db.query(`select nombre, identificacion_fiscal, vendedor_id, plazo_dias from public.ventas_clientes where empresa_id='${E}' order by nombre`).then((r) => r.rows);
const contexto = async () => ({
  autoriza: false, tipos: [], listas: [], personas: [],
  existentes: (await db.query('select nombre as name, identificacion_fiscal as tax_id from public.ventas_clientes where empresa_id=$1', [E])).rows,
});
const guardar = (datos) => valor('select public.ventas_guardar_cliente($1,null,$2::jsonb)', [E, J(datos)]);
const importar = async (quien, filas) => {
  await como(quien);
  const revisadas = revisarFilas(leerFilas(hoja(filas)), await contexto());
  return { revisadas, resultado: await importarClientes(revisadas, guardar) };
};

const ARCHIVO = [
  { nombre: 'Comercio Uno', documento: '30-12345678-1', contacto: 'Ana', contacto_telefono: '555' },
  { nombre: 'Comercio Dos', tipo_documento: 'DNI', documento: '20123456', condicion_iva: 'Consumidor final' },
  { nombre: 'Sin Documento' },
  { nombre: 'sin  documento' },
  { nombre: 'Comercio Uno bis', documento: '30123456781' },
  { nombre: 'Documento mal', tipo_documento: 'CUIT', documento: '30-12345678-9' },
  { nombre: 'Con condiciones', plazo_dias: '30' },
];
const primera = await importar('vendedor', ARCHIVO);
igual(primera.revisadas.map((f) => f.estado), ['nuevo', 'nuevo', 'nuevo', 'repetido', 'repetido', 'error', 'error'], 'revisión de filas');
igual(primera.resultado, { creados: 3, repetidos: 0, fallas: [], cortado: false }, 'primera importación');
const segunda = await importar('vendedor', ARCHIVO);
igual(segunda.resultado.creados, 0, 'reintentar no duplica');
await dueno();
let todos = await clientes();
igual(todos.map((c) => c.identificacion_fiscal), ['20123456', '30123456781', ''], 'documento guardado sin guiones');
igual(todos.every((c) => c.vendedor_id === usuarios.vendedor), true, 'lo que carga un vendedor queda suyo');

// Otro vendedor no los ve; si repite un documento, el servidor lo frena.
await como('otro');
igual((await clientes()).length, 0, 'otro vendedor no ve clientes ajenos');
const ajeno = await importar('otro', [{ nombre: 'Intento', documento: '30123456781' }]);
igual(ajeno.resultado, { creados: 0, repetidos: 1, fallas: [], cortado: false }, 'documento de otro vendedor');
await como('jefa');
igual((await clientes()).length, 3, 'la administradora ve todos');

// Más de 200 filas: se crean todas una sola vez.
const muchas = Array.from({ length: 220 }, (_, i) => ({ nombre: `Cliente de prueba ${i + 1}` }));
igual((await importar('jefa', muchas)).resultado.creados, 220, '220 filas');
igual((await importar('jefa', muchas)).resultado.creados, 0, '220 filas repetidas');

// Si se corta la conexión, para y al repetir completa lo que faltaba.
await como('jefa');
let van = 0;
const revisadas = revisarFilas(leerFilas(hoja([{ nombre: 'Corte Uno' }, { nombre: 'Corte Dos' }, { nombre: 'Corte Tres' }])), await contexto());
const cortada = await importarClientes(revisadas, (datos) => {
  if (van++ === 1) throw new TypeError('Failed to fetch');
  return guardar(datos);
});
igual([cortada.creados, cortada.cortado], [1, true], 'corte a mitad');
igual((await importar('jefa', [{ nombre: 'Corte Uno' }, { nombre: 'Corte Dos' }, { nombre: 'Corte Tres' }])).resultado.creados, 2, 'completar sin duplicar');

console.log(`clientes: ${ok} bien, ${fallas.length} mal`);
fallas.forEach((f) => console.log(`  - ${f}`));
process.exit(fallas.length ? 1 : 0);
