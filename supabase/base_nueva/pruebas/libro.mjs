// Libro IVA y estadísticas (029), en la base local: sumar contra los comprobantes al centavo, un año de ventas,
// comparación con el período anterior, permisos, otra empresa, sin costos y deshacer.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { empresaParaFacturar } from './apoyo_facturacion.mjs';

const CAMBIO = '029_ventas_libro_iva_y_estadisticas.sql';
const leer = (ruta) => readFileSync(fileURLToPath(new URL(`../cambios/${ruta}`, import.meta.url)), 'utf8');
const J = JSON.stringify;
let ok = 0;
const fallas = [];
const espera = (condicion, texto) => { if (condicion) ok += 1; else fallas.push(texto); };
const igual = (real, esperado, texto) => espera(J(real) === J(esperado), `${texto}: dio ${J(real)}, se esperaba ${J(esperado)}`);
const centavos = (n) => Math.round(Number(n) * 100);
const sumar = (lista, campo) => lista.reduce((total, fila) => total + centavos(fila[campo]), 0);

// CUIT inventado con su dígito verificador correcto.
const cuit = (base) => {
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  for (let n = base; ; n += 1) {
    const texto = String(n);
    const digito = (11 - ([...texto].reduce((s, x, i) => s + x * pesos[i], 0) % 11)) % 11;
    if (digito < 10) return texto + digito;
  }
};

const base = await empresaParaFacturar({ cuit: cuit(3079000001) });
const { db, E, usuarios, persona, dueno, rpc, producto, cliente, vender, datosFiscales, crear, ver } = base;
await datosFiscales();
await dueno(`update public.empresas set modulos = modulos || '{"reportes":true}' where id=$1`, [E]);
const A = await producto('P-A', 100, 21);
const B = await producto('P-B', 33.33, 10.5);
const inscripto = await cliente('Cliente Inscripto', 'responsable_inscripto', 'cuit', cuit(3079000002));
const final = await cliente('Consumidor', 'consumidor_final');

const hoy = (await dueno(`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text as d`))[0].d;
const inicioMes = `${hoy.slice(0, 8)}01`;
let numero = 0;
const autorizar = async (id) => {
  const c = await ver(id);
  numero = Number((await dueno(`select coalesce(max(numero),0)+1 as n from public.facturacion_comprobantes
    where empresa_id=$1 and punto_venta=$2 and codigo_arca=$3 and estado in ('enviado','autorizado')`, [E, c.punto_venta, c.codigo_arca]))[0].n);
  await rpc('facturacion_iniciar_envio', { p_empresa: E, p_comprobante: id, p_numero: numero });
  await rpc('facturacion_registrar_respuesta', { p_empresa: E, p_comprobante: id,
    p_respuesta: { resultado: 'autorizado', numero, cae: String(70000000000000 + c.codigo_arca * 100000 + numero), cae_vence: '2027-12-31' } });
};
const facturar = async (datos) => { const id = await crear({ clase: 'factura', ...datos }); await autorizar(id); return id; };

const v1 = (await vender(inscripto, [[A, 3, 100], [B, 7, 33.33]])).sale_id ?? null;
const v2 = (await vender(final, [[A, 1, 100]])).sale_id ?? null;
const ids = async () => (await dueno('select id from public.ventas where empresa_id=$1 order by numero', [E])).map((f) => f.id);
const [s1, s2] = v1 && v2 ? [v1, v2] : await ids();
const f1 = await facturar({ venta_id: s1 });
await facturar({ venta_id: s2 });
const nota = await crear({ clase: 'nota_credito', comprobante_id: f1, motivo: 'devolución de prueba', lineas: [{ linea: 1, cantidad: 1 }] });
await autorizar(nota);
const pendienteVenta = await vender(final, [[A, 2, 100]]);
await crear({ clase: 'factura', venta_id: pendienteVenta.sale_id ?? (await ids()).at(-1) });

const libro = (quien = 'jefa', desde = inicioMes, hasta = hoy) =>
  persona('select public.facturacion_libro_iva($1,$2,$3)', [E, desde, hasta], quien);
const estadisticas = (quien = 'jefa', desde = inicioMes, hasta = hoy) =>
  persona('select public.ventas_estadisticas($1,$2,$3)', [E, desde, hasta], quien);

// ---------- Libro IVA contra los comprobantes ----------
const l = await libro();
igual([l.filas.length, l.sin_resolver, l.entorno], [3, 1, 'prueba'], 'solo lo autorizado, y avisa lo que falta resolver');
const directo = (await dueno(`select sum(case when clase='nota_credito' then -total else total end) as total,
    sum(case when clase='nota_credito' then -total_impuesto else total_impuesto end) as iva,
    sum(case when clase='nota_credito' then -neto_gravado else neto_gravado end) as neto
  from public.facturacion_comprobantes where empresa_id=$1 and estado='autorizado'`, [E]))[0];
igual([centavos(l.totales.total), centavos(l.totales.total_impuesto), centavos(l.totales.neto_gravado)],
  [centavos(directo.total), centavos(directo.iva), centavos(directo.neto)], 'totales iguales a los comprobantes');
igual([sumar(l.filas, 'total'), sumar(l.filas, 'total_impuesto')], [centavos(l.totales.total), centavos(l.totales.total_impuesto)], 'las filas suman el total');
igual([sumar(l.alicuotas, 'impuesto'), sumar(l.alicuotas, 'base')], [centavos(l.totales.total_impuesto), centavos(l.totales.neto_gravado)], 'las alícuotas suman el total');
espera(l.filas.some((f) => f.clase === 'nota_credito' && Number(f.total) < 0), 'la nota de crédito resta');
igual(l.alicuotas.map((a) => Number(a.porcentaje)), [10.5, 21], 'dos alícuotas');
igual((await libro('consulta')).filas.length, 3, 'quien ve Facturación y todas las ventas ve el libro');

// ---------- Estadísticas ----------
const e = await estadisticas();
const vendido = (await dueno(`select sum(v.total - coalesce((select sum(a.credito_total) from public.ventas_ajustes a where a.venta_id=v.id),0)) as neto
  from public.ventas v where v.empresa_id=$1`, [E]))[0];
igual(centavos(e.total.neto), centavos(vendido.neto), 'vendido igual a las ventas menos devoluciones');
for (const grupo of ['por_cliente', 'por_vendedor', 'por_marca']) igual(sumar(e[grupo], 'neto'), centavos(e.total.neto), `${grupo} suma el total`);
for (const grupo of ['por_producto', 'por_lista']) igual(sumar(e[grupo], 'neto') + centavos(e.sin_producto), centavos(e.total.neto), `${grupo} suma el total`);
espera(!/costo/i.test(J(e)) && !/costo/i.test(J(l)), 'no viajan costos');
espera(e.por_marca.every((m) => m.clave !== 'sin_marca'), 'todas las ventas tienen situación');

// Un año de ventas viejas, puestas directo en la base, para medir y comparar.
await db.exec('reset role; alter table public.ventas disable trigger all;');
await dueno(`insert into public.ventas(empresa_id,numero,solicitud_id,solicitud_datos,cliente_id,cliente_nombre,cliente_identificacion_fiscal,nota,total,autor_id,creado_en,marca)
  select $1, 1000 + g, gen_random_uuid(), '{}'::jsonb, $2, 'Cliente Inscripto', '', 'simulada', 10, $3,
    now() - make_interval(days => (g % 360) + 40), case when g % 2 = 0 then 'presupuesto' else 'con_factura' end
  from generate_series(1, 6000) g`, [E, inscripto, usuarios.jefa]);
await db.exec('alter table public.ventas enable trigger all;');
const haceUnAno = (await dueno(`select ($1::date - 360)::text as d`, [hoy]))[0].d;
const reloj = Date.now();
const anual = await estadisticas('jefa', haceUnAno, hoy);
const tardo = Date.now() - reloj;
espera(tardo < 8000, `un año con 6.000 ventas tardó ${tardo} ms`);
const esperado = (await dueno(`select sum(v.total - coalesce((select sum(a.credito_total) from public.ventas_ajustes a where a.venta_id=v.id),0)) as neto
  from public.ventas v where v.empresa_id=$1 and (v.creado_en at time zone 'America/Argentina/Buenos_Aires')::date >= $2`, [E, haceUnAno]))[0];
igual(centavos(anual.total.neto), centavos(esperado.neto), 'el año suma lo mismo que la base');
espera(Number(anual.total.antes) > 0, 'compara con el período anterior');
igual(e.antes_hasta < inicioMes, true, 'el período anterior termina antes del elegido');
const marzo = await estadisticas('jefa', '2026-03-01', '2026-03-31');
igual([marzo.antes_desde, marzo.antes_hasta], ['2026-02-01', '2026-02-28'], 'mes completo contra mes anterior completo');
const quincena = await estadisticas('jefa', '2026-05-01', '2026-05-15');
igual([quincena.antes_desde, quincena.antes_hasta], ['2026-04-01', '2026-04-15'], 'mismos días del mes anterior');
const tramo = await estadisticas('jefa', '2026-05-10', '2026-05-19');
igual([tramo.antes_desde, tramo.antes_hasta], ['2026-04-30', '2026-05-09'], 'otro tramo: la misma cantidad de días antes');

// ---------- Permisos ----------
const rol = await persona('select public.create_company_role($1,$2,$3,$4::jsonb)', [E, 'Vende', 'vende',
  J(['inicio', 'reportes', 'ventas_pedidos'].map((resource) => ({ resource, action: 'ver' })))]);
await dueno('insert into public.empresas_usuarios(empresa_id,usuario_id,rol_id) values ($1,$2,$3)', [E, usuarios.ajena, rol]);
const propias = await estadisticas('ajena');
igual([propias.solo_propias, Number(propias.total.neto), propias.por_cliente.length], [true, 0, 0], 'quien no ve las ventas de todos solo suma las suyas');
const falla = async (hacer, texto) => { try { await hacer(); fallas.push(`${texto}: se permitió`); } catch (error) {
  espera(error.code === '42501' || /período|permission/i.test(error.message), `${texto}: ${error.code} ${error.message}`); } };
await falla(() => libro('ajena'), 'libro sin permiso de Facturación');
await falla(() => estadisticas('consulta'), 'estadísticas sin permiso de Reportes');
await falla(() => libro('jefa', '2020-01-01', hoy), 'más de un año');
await falla(() => estadisticas('jefa', hoy, '2020-01-01'), 'fechas al revés');
usuarios.duena = randomUUID();
await db.query('insert into auth.users(id,email) values ($1,$2)', [usuarios.duena, 'duena@ejemplo.test']);
const otra = await persona("select public.create_company('Empresa ajena')", [], 'duena');
await falla(() => persona('select public.facturacion_libro_iva($1,$2,$3)', [otra, inicioMes, hoy], 'jefa'), 'libro de otra empresa');
await falla(() => persona('select public.ventas_estadisticas($1,$2,$3)', [otra, inicioMes, hoy], 'jefa'), 'estadísticas de otra empresa');
await dueno(`update public.empresas set modulos = modulos || '{"facturacion":false}' where id=$1`, [E]);
await falla(() => libro(), 'sin el módulo Facturación no hay libro');
const sinMarca = await estadisticas();
igual([sinMarca.usa_marca, sinMarca.por_marca], [false, []], 'sin Facturación no hay marcas');

// ---------- Comprobaciones y deshacer ----------
await db.exec('reset role');
const controles = (await db.query(leer(`comprobaciones/${CAMBIO}`))).rows;
espera(controles.length === 3 && controles.every((c) => c.correcto === true), `comprobación 029: ${J(controles)}`);
await db.exec(leer(`deshacer/${CAMBIO}`));
const quedan = (await db.query(`select count(*)::int as n from pg_proc where proname in ('facturacion_libro_iva','ventas_estadisticas')`)).rows[0].n;
igual(quedan, 0, 'deshacer quita las dos');
await db.exec(leer(CAMBIO));

console.log(`Libro IVA y estadísticas: ${ok} comprobaciones bien, ${fallas.length} fallas (año con 6.000 ventas: ${tardo} ms).`);
for (const f of fallas) console.log(' -', f);
process.exitCode = fallas.length ? 1 : 0;
