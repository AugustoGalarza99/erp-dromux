/*
 * Mapa único de pantallas: de acá salen el menú, las pestañas, el buscador, las rutas, los candados
 * y la ayuda. Los permisos son solo de presentación; el servidor decide.
 *
 * Pantalla: { ruta, nombre, frase, icono, recursos, soloAdmin, libre, vistas, palabras, ayuda }
 *  - recursos: basta con el permiso de lectura de uno.
 *  - libre: la ruta no tiene candado (igual que antes); los recursos solo deciden si se muestra.
 *  - vistas: subvistas de la pantalla, cada una con su permiso (?vista=id). `accion` es optativa: si falta, alcanza con ver.
 *  - palabras: incluye los nombres anteriores para que el buscador los siga encontrando.
 */
import {
  BarChart3,
  Boxes,
  Factory,
  ReceiptText,
  LayoutDashboard,
  Settings2,
  ShoppingBag,
  ShoppingCart,
  Wallet,
} from 'lucide-react';

export const modulos = [
  {
    id: 'inicio',
    nombre: 'Inicio',
    icono: LayoutDashboard,
    atajo: 'i',
    pantallas: [
      {
        ruta: '/',
        nombre: 'Inicio',
        recursos: ['inicio'],
        libre: true,
        palabras: 'tablero resumen panel',
        ayuda: [
          'Empezá por lo que pide una decisión hoy.',
          'Tocá un número o una fila para ir a la pantalla que lo resuelve.',
          'Para llegar a cualquier pantalla usá el buscador (Ctrl K).',
        ],
      },
    ],
  },
  {
    id: 'stock',
    nombre: 'Stock',
    icono: Boxes,
    atajo: 's',
    guia: 'stock',
    palabras: 'inventario depósito existencias',
    pantallas: [
      {
        ruta: '/inventory',
        nombre: 'Resumen',
        frase: 'Qué falta y qué se movió hoy.',
        recursos: ['inventario', 'items'],
        libre: true,
        palabras: 'resumen de stock panel general',
        ayuda: [
          'Mirá primero lo que está por debajo del mínimo.',
          'Los movimientos de hoy muestran qué entró y qué salió.',
          'Para cargar o descontar cantidades entrá en Stock actual.',
        ],
      },
      {
        ruta: '/inventory/stock',
        nombre: 'Stock actual',
        frase: 'Cuánto hay de cada cosa y en qué depósito.',
        recursos: ['stock_saldos'],
        palabras: 'stock por depósito existencias saldo',
        ayuda: [
          'Buscá por nombre o código y elegí una fila para ver el detalle por depósito.',
          'Las entradas, salidas y transferencias se registran acá.',
          'Cada cambio queda en Movimientos.',
        ],
      },
      {
        ruta: '/inventory/items',
        nombre: 'Materiales y productos',
        frase: 'El catálogo: todo lo que comprás, fabricás y vendés.',
        recursos: ['items'],
        palabras: 'todos los ítems items materias primas productos materiales artículos insumos terminados catálogo',
        ayuda: [
          'Antes de cargar, creá los depósitos, unidades y categorías en Ajustes › Listas básicas.',
          'El alta no carga existencias: se registran como una entrada en Stock actual.',
          'Para muchas altas juntas usá la importación desde Excel.',
        ],
      },
      {
        ruta: '/inventory/movements',
        nombre: 'Movimientos',
        frase: 'El historial de cada entrada y salida.',
        recursos: ['stock_movimientos'],
        palabras: 'historial entradas salidas',
        ayuda: [
          'Filtrá por material, fecha o tipo de movimiento.',
          'Un movimiento no se borra: si hubo un error, se corrige con otro.',
        ],
      },
      {
        ruta: '/inventory/delivery-notes',
        nombre: 'Remitos',
        frase: 'Entregas de mercadería con su comprobante.',
        recursos: ['stock_remitos'],
        palabras: 'remitos de entrega remito comprobante',
        ayuda: [
          'Creá el remito con quién recibe y qué se entrega.',
          'El remito descuenta el stock y se puede descargar en PDF.',
          'Si hubo un error, anulalo: queda registrado.',
        ],
      },
    ],
  },
  {
    id: 'produccion',
    nombre: 'Producción',
    icono: Factory,
    atajo: 'p',
    guia: 'producción',
    palabras: 'fabricación fábrica',
    pantallas: [
      {
        ruta: '/production',
        nombre: 'Resumen',
        frase: 'Cómo viene la fábrica hoy.',
        recursos: ['produccion_resumen'],
        palabras: 'resumen de producción panel general',
        ayuda: [
          'Mirá las órdenes atrasadas y las próximas entregas.',
          'Si falta algún material, seguí el enlace a Faltantes.',
        ],
      },
      {
        ruta: '/production/orders',
        nombre: 'Órdenes',
        frase: 'Cada trabajo de fabricación: en qué paso está y qué sigue.',
        recursos: ['produccion_ordenes'],
        palabras: 'órdenes de fabricación orden producción fabricar',
        ayuda: [
          'Creá la orden: elegí el producto y la cantidad. Todavía no se descuenta stock.',
          'Entregá los materiales. En ese momento se descuentan del depósito.',
          'Al terminar, indicá cuánto se obtuvo de verdad y el motivo si hay diferencia.',
          'Desde la orden podés descargar la hoja de fabricación.',
        ],
      },
      {
        ruta: '/production/planning',
        nombre: 'Planificar',
        frase: 'Prepará qué vas a fabricar y comprobá si alcanza el stock.',
        recursos: ['produccion_planificacion', 'produccion_disponibilidad'],
        palabras: 'planificación plan',
        vistas: [
          { id: 'plan', nombre: 'Plan', recurso: 'produccion_planificacion', palabras: 'planificación plan' },
          {
            id: 'alcanza',
            nombre: '¿Alcanza el stock?',
            recurso: 'produccion_disponibilidad',
            palabras: '¿alcanza el stock para fabricar? disponibilidad faltantes tengo stock',
          },
        ],
        ayuda: [
          'En Plan anotá cantidades y fechas. Planificar no descuenta stock.',
          'En «¿Alcanza el stock?» probá una cantidad antes de crear la orden.',
          'Lo que falte aparece en Faltantes.',
        ],
      },
      {
        ruta: '/production/replenishment',
        nombre: 'Faltantes',
        frase: 'Qué se está por acabar y si conviene comprarlo o fabricarlo.',
        recursos: ['produccion_reposicion'],
        palabras: 'pronóstico y reposición reponer comprar',
        ayuda: [
          'Revisá primero lo urgente.',
          'Usá el botón de cada fila para comprarlo o fabricarlo.',
        ],
      },
      {
        ruta: '/production/formulas',
        nombre: 'Fórmulas',
        frase: 'Qué materiales lleva cada producto y en qué cantidad.',
        recursos: ['produccion_formulas'],
        palabras: 'receta',
        ayuda: [
          'Elegí el producto y agregá sus materiales con la cantidad.',
          'Si el trabajo tiene etapas o procesos, cargalos en la misma fórmula.',
          'Al guardar se crea una versión nueva; las órdenes viejas no cambian.',
        ],
      },
      {
        ruta: '/production/envasado',
        nombre: 'Envasado',
        frase: 'Repartí lo fabricado en sus presentaciones.',
        recursos: ['produccion_envasado'],
        palabras: 'envases y presentaciones envasado',
        vistas: [
          { id: 'envasar', nombre: 'Envasar', recurso: 'produccion_envasado', palabras: 'envasar granel repartir unidades' },
          {
            id: 'presentaciones',
            nombre: 'Presentaciones',
            recurso: 'produccion_envasado',
            palabras: 'envases y presentaciones envase embalaje',
          },
        ],
        ayuda: [
          'Primero definí las presentaciones con su capacidad.',
          'Elegí el producto a granel y cuántas unidades salen de cada presentación.',
          'Si la presentación tiene un envase vacío asignado, también se descuenta.',
        ],
      },
    ],
  },
  {
    id: 'ventas',
    nombre: 'Ventas',
    icono: ShoppingBag,
    atajo: 'v',
    guia: 'ventas',
    palabras: 'vender comercial',
    pantallas: [
      {
        ruta: '/sales',
        nombre: 'Resumen',
        frase: 'Cómo vienen las ventas del mes.',
        recursos: ['ventas_pedidos'],
        palabras: 'resumen de ventas panel general',
        ayuda: [
          'Mirá cuánto se vendió en los últimos 30 días y qué precios hay que revisar.',
          'Registrá ventas nuevas en la pestaña Ventas.',
        ],
      },
      {
        ruta: '/sales/pedidos',
        nombre: 'Pedidos',
        frase: 'De la cotización a la entrega: qué pidió cada cliente y qué falta.',
        recursos: ['ventas_pedidos', 'ventas_entregas'],
        palabras: 'pedidos cotizaciones cotización cotizar presupuesto pdf entregas entregar remito devolución',
        vistas: [
          { id: 'pedidos', nombre: 'Pedidos', recurso: 'ventas_pedidos', palabras: 'pedido autorizar fabricar lo que falta' },
          { id: 'cotizaciones', nombre: 'Cotizaciones', recurso: 'ventas_pedidos', palabras: 'cotización cotizar presupuesto pdf' },
          { id: 'entregas', nombre: 'Entregas', recurso: 'ventas_entregas', palabras: 'entregar remito despacho quién recibió' },
        ],
        ayuda: [
          'Armá la cotización y enviá el PDF. No aparta mercadería.',
          'Cuando el cliente acepta, pasala a pedido: no hay que volver a cargar nada.',
          'El pedido aparta la mercadería que hay y muestra qué falta.',
          'En Entregas se saca la mercadería, todo o por partes, y queda hecho el remito.',
          'Para devolver o anular una entrega, abrí el pedido y usá «Devolver o anular».',
          'Un pedido no se edita: se cancela con el motivo y se hace otro.',
        ],
      },
      {
        ruta: '/sales/orders',
        nombre: 'Ventas',
        frase: 'Registrá una venta y consultá las anteriores.',
        recursos: ['ventas_pedidos'],
        palabras: 'registrar venta nueva venta',
        vistas: [
          { id: 'ventas', nombre: 'Ventas', recurso: 'ventas_pedidos', palabras: 'historial de ventas' },
          { id: 'mostrador', nombre: 'Mostrador', recurso: 'ventas_pedidos', accion: 'crear', palabras: 'caja venta rápida código de barras consumidor final ticket vuelto' },
        ],
        ayuda: [
          'En Mostrador vendés y cobrás en una sola pantalla: leé el código o escribí el producto y tocá Enter.',
          'Sin cliente cargado se cobra todo en el momento. Escribí con cuánto te pagan y te dice el vuelto.',
          'Con «Nueva venta», elegí cliente y productos; si llevás stock, también el depósito.',
          'Al confirmar se descuenta el stock.',
          'Si ya cobraste, cargalo en la venta: no lo registres dos veces.',
        ],
      },
      {
        ruta: '/sales/cobranzas',
        nombre: 'Cobranzas',
        frase: 'Quién te debe, qué está vencido y sus recibos.',
        recursos: ['ventas_cobranzas'],
        palabras: 'cuentas por cobrar cobros a clientes deudores recibo resumen de cuenta saldo a favor seña cheque',
        ayuda: [
          'Arriba de la lista está quien tiene algo vencido.',
          'Elegí el cliente y usá «Registrar cobro»: un recibo puede tener varios medios de pago y pagar varias ventas.',
          'Lo que sobra queda a favor del cliente o como seña de un pedido.',
          'Para volver a imprimir o anular un recibo, tocalo en Movimientos.',
          'En «Más acciones» está el resumen de cuenta en PDF para enviarle.',
        ],
      },
      {
        ruta: '/sales/customers',
        nombre: 'Clientes',
        frase: 'Quién te compra, con sus datos, precios y contactos.',
        recursos: ['ventas_clientes'],
        palabras: 'cliente',
        ayuda: [
          'Cargá cada cliente una sola vez y reutilizalo en sus ventas y cotizaciones.',
          'Para cargar muchos usá «Importar desde Excel»: no duplica los que ya están.',
          'Las listas, el plazo, el anticipo y el límite los cambia quien autoriza condiciones especiales.',
          'Si un cliente tiene ventas no se elimina: se desactiva.',
        ],
      },
      {
        ruta: '/sales/lista-precios',
        nombre: 'Precios',
        frase: 'Cuánto cobrás cada producto en cada lista.',
        recursos: ['ventas_precios'],
        palabras: 'listas de precios margen costo mayorista minorista descuento iva importar',
        ayuda: [
          'Elegí una lista y cargá el precio de cada producto.',
          'Para cargar muchos precios usá la importación desde Excel.',
        ],
      },
      {
        ruta: '/sales/vendedores',
        nombre: 'Vendedores',
        frase: 'Cuánta comisión le toca a cada uno y qué falta pagar.',
        recursos: ['ventas_comisiones'],
        palabras: 'comisiones comisión vendedor gerente participación liquidar liquidación porcentajes equipo',
        ayuda: [
          'Primero, en Configuración: prendé las comisiones, marcá quién cobra y cargá los porcentajes.',
          'En Comisiones ves cuánto tiene cada persona por liquidar y de qué ventas sale.',
          'Usá «Liquidar» a fin de mes; después registrá el pago y descargá el PDF en Liquidaciones.',
          'Para cambiar quién vendió, abrí la venta en Ventas › Ventas y desplegá «Comisión».',
        ],
      },
    ],
  },
  {
    id: 'facturacion',
    nombre: 'Facturación',
    icono: ReceiptText,
    atajo: 'u',
    guia: 'facturacion',
    palabras: 'factura arca afip cae',
    pantallas: [
      {
        ruta: '/facturacion',
        nombre: 'Por facturar',
        frase: 'Lo vendido que todavía no tiene factura.',
        recursos: ['facturacion'],
        palabras: 'facturar pendiente presupuesto nota de crédito',
        ayuda: [
          'Arriba está lo que hay que facturar antes de que termine el mes.',
          'Tocá «Facturar», revisá el total y emití. ARCA contesta en el momento.',
          'Podés facturar una parte: abrí «cambiar cantidades».',
        ],
      },
      {
        ruta: '/facturacion/comprobantes',
        nombre: 'Comprobantes',
        frase: 'Tus facturas y notas, y en qué quedó cada una.',
        recursos: ['facturacion'],
        palabras: 'factura nota de crédito débito pdf cae qr',
        ayuda: [
          'Abrí un comprobante para descargarlo o enviarlo.',
          'Una factura no se borra: se corrige con una nota, desde «Más acciones».',
          'Si quedó esperando a ARCA, consultalo; no hagas otro.',
        ],
      },
      {
        ruta: '/facturacion/libro-iva',
        nombre: 'Libro IVA',
        frase: 'Lo facturado en un período, listo para el contador.',
        recursos: ['facturacion'],
        palabras: 'libro iva ventas contador exportar excel alícuota',
        ayuda: [
          'Elegí el período: arriba ves los totales y el IVA por alícuota.',
          'Solo entran los comprobantes autorizados. Las notas de crédito restan.',
          'Con «Descargar Excel» le mandás el archivo al contador.',
        ],
      },
      {
        ruta: '/facturacion/puntos-de-venta',
        nombre: 'Puntos de venta',
        frase: 'Desde dónde facturás y con qué datos.',
        recursos: ['facturacion'],
        palabras: 'datos fiscales cuit ingresos brutos condición de iva',
        ayuda: [
          'Completá los datos de la empresa y cargá el punto de venta que diste de alta en ARCA.',
        ],
      },
    ],
  },
  {
    id: 'compras',
    nombre: 'Compras',
    icono: ShoppingCart,
    atajo: 'c',
    guia: 'compras',
    palabras: 'proveedores comprar',
    pantallas: [
      {
        ruta: '/purchases',
        nombre: 'Resumen',
        frase: 'Qué esperás recibir y qué hay que responder.',
        recursos: ['compras_resumen'],
        palabras: 'resumen de compras panel general',
        ayuda: [
          'Mirá lo que está por llegar y los pedidos sin responder.',
          'Crear una orden no agrega stock; recibirla sí.',
        ],
      },
      {
        ruta: '/purchases/requests',
        nombre: 'Pedidos del equipo',
        frase: 'Lo que tu gente pide que se compre.',
        recursos: ['compras_pedidos'],
        palabras: 'pedidos internos solicitud pedir necesito falta material',
        ayuda: [
          'Cargá lo que necesitás y para cuándo.',
          'Compras lo convierte en una orden o lo rechaza con un motivo.',
        ],
      },
      {
        ruta: '/purchases/orders',
        nombre: 'Órdenes de compra',
        frase: 'Lo que le pediste a cada proveedor y lo que ya llegó.',
        recursos: ['compras_ordenes'],
        palabras: 'orden de compra recepción recibir pedido',
        ayuda: [
          'Elegí el proveedor y agregá lo que vas a comprar.',
          'Revisá la orden, creala y descargala en PDF.',
          'Cuando llegue la mercadería usá «Recibir mercadería»: ahí recién aumenta el stock.',
        ],
      },
      {
        ruta: '/purchases/suppliers',
        nombre: 'Proveedores',
        frase: 'Quién te vende cada material y a qué precio.',
        recursos: ['compras_proveedores'],
        palabras: 'proveedor cotización precios',
        ayuda: [
          'Cargá cada proveedor con sus datos de contacto.',
          'Anotá los precios de lo que te entrega para comparar.',
        ],
      },
      {
        ruta: '/purchases/accounts',
        nombre: 'Deudas y pagos',
        frase: 'Lo que le debés a cada proveedor y lo que ya pagaste.',
        recursos: ['compras_cuentas'],
        palabras: 'compras y cuentas deuda pagos proveedor estadísticas',
        ayuda: [
          'Elegí un proveedor para ver sus compras y su saldo.',
          'Registrá el pago acá para que se descuente de Caja y bancos.',
        ],
      },
    ],
  },
  {
    id: 'finanzas',
    nombre: 'Finanzas',
    icono: Wallet,
    atajo: 'f',
    guia: 'finanzas',
    palabras: 'dinero caja',
    pantallas: [
      {
        ruta: '/finance/treasury',
        nombre: 'Caja y bancos',
        frase: 'Cuánta plata hay en cada cuenta y cómo se movió.',
        recursos: ['finanzas'],
        palabras: 'tesorería bancos saldos',
        ayuda: [
          'Cada tarjeta es una cuenta con su saldo.',
          'Registrá ingresos y egresos que no vengan de una venta o una compra.',
        ],
      },
      {
        ruta: '/finance/costs',
        nombre: 'Rentabilidad',
        frase: 'Cuánto ganás con cada producto y cada venta.',
        recursos: ['finanzas'],
        soloAdmin: true,
        palabras: 'rentabilidad y precios margen ganancia costos',
        ayuda: [
          'Compará precio, costo y margen.',
          'La ganancia mostrada es bruta y usa el costo guardado al vender.',
        ],
      },
    ],
  },
  {
    id: 'reportes',
    nombre: 'Reportes',
    icono: BarChart3,
    atajo: 'r',
    guia: 'reportes',
    palabras: 'informes estadísticas',
    pantallas: [
      {
        ruta: '/reports',
        nombre: 'Por período',
        frase: 'Ventas, compras y producción entre dos fechas.',
        recursos: ['reportes'],
        palabras: 'resumen por período reportes',
        ayuda: [
          'Elegí un rango de hasta un año.',
          'Cada área muestra solo los datos que tu rol puede ver.',
        ],
      },
      {
        ruta: '/reports/sales',
        nombre: 'Ventas',
        frase: 'Cuánto se vendió, a quién y qué, comparado con antes.',
        recursos: ['reportes'],
        palabras: 'estadísticas de ventas por cliente vendedor producto lista exportar excel',
        ayuda: [
          'Elegí el período. Se compara con el período anterior.',
          'Cambiá entre clientes, vendedores, productos y listas.',
          'Los importes no llevan IVA y ya descuentan devoluciones.',
        ],
      },
      {
        ruta: '/reports/production',
        nombre: 'Producción',
        frase: 'Cuánto se fabricó por mes o por semana.',
        recursos: ['produccion_estadistica'],
        palabras: 'estadística de producción producido mes semana cuánto se produjo',
        ayuda: [
          'Elegí el período y cómo agrupar.',
          'Cuenta las órdenes terminadas con la cantidad realmente obtenida.',
        ],
      },
    ],
  },
  {
    id: 'ajustes',
    nombre: 'Ajustes',
    icono: Settings2,
    atajo: 'a',
    guia: 'ajustes',
    palabras: 'configuración',
    pantallas: [
      {
        ruta: '/settings/users',
        nombre: 'Usuarios',
        frase: 'Quién entra al sistema y con qué rol.',
        recursos: ['usuarios'],
        soloAdmin: true,
        palabras: 'equipo personas',
        ayuda: ['Dale a cada persona solo el rol que necesita para su trabajo.'],
      },
      {
        ruta: '/settings/roles',
        nombre: 'Roles y permisos',
        frase: 'Qué puede ver y hacer cada rol.',
        recursos: ['roles'],
        soloAdmin: true,
        palabras: 'accesos',
        ayuda: [
          'Elegí un rol y marcá sus pantallas y acciones.',
          'Con «Ver cómo lo ve este rol» comprobás sus pantallas y botones.',
        ],
      },
      {
        ruta: '/settings/lists',
        nombre: 'Listas básicas',
        frase: 'Depósitos, unidades y categorías que usa todo el sistema.',
        recursos: ['depositos', 'unidades', 'categorias'],
        palabras: 'depósitos unidades categorías',
        vistas: [
          { id: 'depositos', nombre: 'Depósitos', recurso: 'depositos', palabras: 'depósito almacén' },
          { id: 'unidades', nombre: 'Unidades', recurso: 'unidades', palabras: 'unidades de medida' },
          { id: 'categorias', nombre: 'Categorías', recurso: 'categorias', palabras: 'categoría familia' },
        ],
        ayuda: [
          'Creá los depósitos y las unidades antes de cargar materiales.',
          'Lo que ya se usó no se borra: se desactiva.',
        ],
      },
      {
        ruta: '/settings/production-documents',
        nombre: 'Documentos',
        frase: 'Cómo se ven tus PDF: logo, códigos y controles.',
        recursos: ['produccion_documentos'],
        palabras: 'documentos de producción pdf hoja logo',
        ayuda: ['Subí el logo y definí los campos que querés en la hoja. La vista previa muestra el resultado.'],
      },
      {
        ruta: '/archivados',
        nombre: 'Archivados',
        frase: 'Lo que se retiró de las listas. Recuperarlo conserva sus datos.',
        recursos: ['ajustes'],
        libre: true,
        palabras: 'historial recuperar restaurar',
        ayuda: ['Elegí el tipo de registro, buscalo y recuperalo.'],
      },
    ],
  },
];

/* Pantallas sueltas: se abren desde el menú de la cuenta, sin pestañas. */
export const sueltas = [
  {
    ruta: '/mi-perfil',
    nombre: 'Mi perfil',
    frase: 'Tus datos y el acceso a tu cuenta.',
    palabras: 'contraseña cuenta',
  },
  {
    ruta: '/ayuda',
    nombre: 'Guía de uso',
    frase: 'Buscá una tarea o seguí los pasos de cada módulo.',
    palabras: 'ayuda tutorial pasos',
  },
  {
    ruta: '/actualizaciones',
    nombre: 'Actualizaciones',
    frase: 'Qué cambió en el sistema.',
    palabras: 'novedades versión',
  },
];

/* Direcciones anteriores que hoy son una vista o una pestaña de otra pantalla. */
export const redirecciones = [
  { desde: '/production/availability', a: '/production/planning?vista=alcanza' },
  { desde: '/production/packaging', a: '/production/envasado?vista=presentaciones' },
  { desde: '/production/stats', a: '/reports/production' },
  { desde: '/settings/units', a: '/settings/lists?vista=unidades' },
  { desde: '/settings/categories', a: '/settings/lists?vista=categorias' },
  { desde: '/settings/warehouses', a: '/settings/lists?vista=depositos' },
  { desde: '/sales/prices', a: '/sales/lista-precios' },
  { desde: '/finance/receivables', a: '/sales/cobranzas' },
  { desde: '/sales/quotes', a: '/sales/pedidos?vista=cotizaciones' },
];

export const pantallaDe = (ruta) => modulos.flatMap((modulo) => modulo.pantallas)
  .find((pantalla) => pantalla.ruta === ruta);

/* ¿El rol puede abrirla? */
export function permitida(pantalla, { can, role }) {
  if (pantalla.soloAdmin && role !== 'administrador') return false;
  return pantalla.recursos.some((recurso) => can(recurso, 'ver'));
}

/* true si la empresa no contrató ningún módulo que la habilite. */
export function fueraDelPlan(recursos, planIncluye) {
  return !recursos.some((recurso) => planIncluye(recurso));
}

/* Devuelve { modulo, pantalla } para una dirección; modulo es null en las pantallas sueltas. */
export function ubicar(direccion) {
  const ruta = direccion.startsWith('/inventory/items/') ? '/inventory/items' : direccion;
  for (const modulo of modulos) {
    const pantalla = modulo.pantallas.find((entrada) => entrada.ruta === ruta);
    if (pantalla) return { modulo, pantalla };
  }
  const suelta = sueltas.find((entrada) => entrada.ruta === ruta);
  return suelta ? { modulo: null, pantalla: suelta } : null;
}

/* Lista plana para el buscador. Lo que el rol no puede abrir se lista igual, bloqueado y al final. */
export function entradasBusqueda({ can, role, planIncluye }) {
  const entradas = [];
  for (const modulo of modulos) {
    const primera = modulo.pantallas.find((pantalla) => permitida(pantalla, { can, role }));
    const comunes = { modulo: modulo.id, icono: modulo.icono };
    for (const pantalla of modulo.pantallas) {
      const unica = modulo.pantallas.length === 1;
      entradas.push({
        ...comunes,
        nombre: pantalla.nombre,
        ruta: pantalla.ruta,
        area: unica ? 'General' : modulo.nombre,
        bloqueada: !permitida(pantalla, { can, role }),
        fueraDelPlan: fueraDelPlan(pantalla.recursos, planIncluye),
        // El atajo "g + letra" abre la primera pantalla permitida del módulo.
        atajo: pantalla === (primera ?? modulo.pantallas[0]) ? modulo.atajo : undefined,
        palabras: `${modulo.nombre} ${modulo.palabras ?? ''} ${pantalla.palabras ?? ''}`,
      });
      for (const vista of pantalla.vistas ?? []) {
        entradas.push({
          ...comunes,
          nombre: vista.nombre,
          ruta: `${pantalla.ruta}?vista=${vista.id}`,
          area: `${modulo.nombre} · ${pantalla.nombre}`,
          bloqueada: !can(vista.recurso, vista.accion ?? 'ver'),
          fueraDelPlan: fueraDelPlan([vista.recurso], planIncluye),
          palabras: `${modulo.nombre} ${vista.palabras ?? ''}`,
        });
      }
    }
  }
  const items = entradas.find((entrada) => entrada.ruta === '/inventory/items');
  entradas.push(
    { ...items, nombre: 'Materias primas', ruta: '/inventory/items?type=materia_prima', palabras: 'stock insumos materiales' },
    { ...items, nombre: 'Productos', ruta: '/inventory/items?type=producto_terminado', palabras: 'stock terminados' },
  );
  for (const suelta of sueltas) {
    entradas.push({ nombre: suelta.nombre, ruta: suelta.ruta, modulo: 'ajustes', area: 'General', palabras: suelta.palabras });
  }
  // Lo permitido primero; se conserva el orden del menú dentro de cada grupo.
  return [...entradas.filter((entrada) => !entrada.bloqueada), ...entradas.filter((entrada) => entrada.bloqueada)];
}
