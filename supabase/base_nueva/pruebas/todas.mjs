// Corre todas las pruebas de la base, de a cuatro a la vez. Cada una usa su propia base en memoria.
// Uso: npm run base:probar            (todas)
//      npm run base:probar -- ventas  (solo las nombradas)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TODAS = ['cargar', 'revisar', 'flujo', 'cambios', 'etapas', 'niveles', 'procesos', 'envasado', 'recepcion',
  'carga', 'revision', 'importar', 'ventas', 'pedidos', 'entregas', 'clientes', 'cobranzas', 'facturacion', 'arca', 'comisiones', 'mostrador', 'libro', 'revision_ventas'];
const A_LA_VEZ = 4;
const pedidas = process.argv.slice(2);
const desconocidas = pedidas.filter((nombre) => !TODAS.includes(nombre));
if (desconocidas.length) {
  console.error(`No existe la prueba: ${desconocidas.join(', ')}`);
  process.exit(1);
}
const pendientes = [...(pedidas.length ? pedidas : TODAS)];
const conFallas = [];

function correr(nombre) {
  return new Promise((listo) => {
    const inicio = Date.now();
    const ruta = fileURLToPath(new URL(`${nombre}.mjs`, import.meta.url));
    const proceso = spawn(process.execPath, [ruta], { stdio: ['ignore', 'pipe', 'pipe'] });
    let salida = '';
    proceso.stdout.on('data', (parte) => { salida += parte; });
    proceso.stderr.on('data', (parte) => { salida += parte; });
    proceso.on('close', (codigo) => {
      if (codigo !== 0) conFallas.push(nombre);
      console.log(`\n== ${nombre}: ${codigo === 0 ? 'bien' : 'CON FALLAS'} (${Math.round((Date.now() - inicio) / 1000)} s)\n${salida.trim()}`);
      listo();
    });
  });
}

async function trabajador() {
  while (pendientes.length) await correr(pendientes.shift());
}

await Promise.all(Array.from({ length: A_LA_VEZ }, trabajador));
console.log(conFallas.length ? `\nCon fallas: ${conFallas.join(', ')}` : '\nTodas las pruebas pasaron.');
process.exitCode = conFallas.length ? 1 : 0;
