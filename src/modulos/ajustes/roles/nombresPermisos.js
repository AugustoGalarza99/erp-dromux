/*
 * Nombres de la guía visual para los permisos. El catálogo sigue viniendo de la base: acá solo se
 * traduce lo que se lee. Un recurso que no esté en la lista muestra el nombre de la base.
 */
const NOMBRES = {
  inicio: ['Inicio', 'Lo que hay que resolver hoy.'],
  inventario: ['Stock › Resumen', 'Qué falta y qué se movió hoy.'],
  items: ['Stock › Materiales y productos', 'Fichas, altas e importación desde Excel.'],
  stock_saldos: ['Stock › Stock actual', 'Cuánto hay en cada depósito y entradas o salidas a mano.'],
  stock_movimientos: ['Stock › Movimientos', 'El historial de cada entrada y salida.'],
  stock_remitos: ['Stock › Remitos', 'Entregas de mercadería con su comprobante.'],
  produccion_resumen: ['Producción › Resumen', 'Cómo viene la fábrica hoy.'],
  produccion_ordenes: ['Producción › Órdenes', 'Crear, iniciar, entregar materiales, devolver y terminar órdenes. Gestionar: cancelar órdenes.'],
  produccion_formulas: ['Producción › Fórmulas', 'Qué materiales lleva cada producto.'],
  produccion_planificacion: ['Producción › Planificar: planes', 'Preparar lo que se va a fabricar.'],
  produccion_disponibilidad: ['Producción › Planificar: ¿alcanza el stock?', 'Comprobar si alcanza para fabricar.'],
  produccion_reposicion: ['Producción › Faltantes', 'Qué se está por acabar y si conviene comprarlo o fabricarlo.'],
  produccion_envasado: ['Producción › Envasado', 'Repartir lo fabricado en sus presentaciones.'],
  produccion_estadistica: ['Reportes › Producción', 'Cuánto se fabricó por mes o por semana.'],
  produccion_documentos: ['Ajustes › Documentos', 'Logo, códigos y controles de los PDF.'],
  ventas: ['Ventas (todas las pantallas)', 'Resumen, cotizaciones, pedidos, ventas, entregas, cobros, clientes y precios.'],
  ventas_pedidos: ['Ventas › Pedidos, cotizaciones y ventas', 'Cotizar y registrar ventas; descuenta el stock de lo vendido. Gestionar: anular y recibir devoluciones.'],
  ventas_de_todos: ['Ventas › Ver las ventas de todos', 'Sin esto, cada persona ve y maneja solo las ventas, pedidos y cotizaciones que registró.'],
  ventas_productos_sueltos: ['Ventas › Vender productos sin cargar', 'Escribir un producto que no está en la lista y ponerle el precio, al cotizar o vender. No descuenta stock ni tiene costo.'],
  ventas_autorizaciones: ['Ventas › Autorizaciones', 'Pedidos que esperan un visto bueno. Gestionar: aprobar descuentos, límites, plazos y listas, y fijar las condiciones de cada cliente.'],
  ventas_entregas: ['Ventas › Entregas', 'Entregar pedidos y hacer remitos de lo vendido. Gestionar: anular remitos y corregir quién recibió.'],
  ventas_cobranzas: ['Ventas › Cobranzas', 'Quién debe y cuánto; registrar cobros. Gestionar: anular cobros y devolver dinero.'],
  ventas_clientes: ['Ventas › Clientes', 'Los datos de cada cliente.'],
  ventas_precios: ['Ventas › Precios', 'Ver las listas. Editar: cambiar precios; para trabajar con márgenes necesita además ver costos de producción.'],
  ventas_comisiones: ['Ventas › Vendedores (comisiones)', 'Ver: la comisión propia y la del equipo. Editar: porcentajes, vendedores y gerentes. Gestionar: ver las de todos, liquidar y pagar.'],
  facturacion: ['Facturación', 'Facturar lo vendido y ver el Libro IVA. Editar: datos fiscales y puntos de venta. Gestionar: notas de crédito y de débito.'],
  compras_resumen: ['Compras › Resumen', 'Qué se espera recibir y qué hay que responder.'],
  compras_pedidos: ['Compras › Pedidos del equipo', 'Pedir lo que falta. Gestionar: rechazar y convertir pedidos de otros.'],
  compras_ordenes: ['Compras › Órdenes de compra', 'Órdenes a proveedores y recepción de mercadería.'],
  compras_proveedores: ['Compras › Proveedores', 'Quién vende cada material y a qué precio.'],
  compras_cuentas: ['Compras › Deudas y pagos', 'Lo que se le debe a cada proveedor y lo pagado.'],
  finanzas: ['Finanzas (todas las pantallas)', 'Caja y bancos, y rentabilidad.'],
  reportes: ['Reportes', 'Por período y ventas, con descarga a Excel.'],
  categorias: ['Categorías', 'Categorías de materiales y productos.'],
};

export function conNombres(catalogo) {
  return catalogo.map((entrada) => {
    const nuevo = NOMBRES[entrada.resource];
    return nuevo ? { ...entrada, label: nuevo[0], help: nuevo[1] } : entrada;
  });
}
