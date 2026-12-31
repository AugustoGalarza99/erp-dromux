/*
 * Plantillas de rol: solo precargan casillas que el administrador revisa y puede cambiar.
 * Lenguaje neutro (sirve a cualquier rubro). Los recursos que no existan en el catálogo se ignoran.
 */
const all = ['ver', 'crear', 'editar'];

export const ROLE_TEMPLATES = [
  {
    id: 'consulta',
    label: 'Solo consulta',
    help: 'Puede ver las pantallas principales. No crea ni modifica nada ni ve costos.',
    build: (catalog) => catalog
      .filter((entry) => !entry.is_group && !entry.admin_only && entry.module !== 'sensible')
      .map((entry) => ({ resource: entry.resource, actions: ['ver'] })),
  },
  {
    id: 'operario',
    label: 'Operario de planta',
    help: 'Inicia, entrega y devuelve materiales, termina órdenes y carga controles desde la orden. No crea ni cancela órdenes, no mueve stock por fuera de una orden y no ve costos. Puede pedir materiales.',
    build: () => [
      { resource: 'inicio', actions: ['ver'] },
      { resource: 'produccion_resumen', actions: ['ver'] },
      { resource: 'produccion_ordenes', actions: ['ver', 'editar'] },
      { resource: 'produccion_disponibilidad', actions: ['ver'] },
      { resource: 'items', actions: ['ver'] },
      { resource: 'stock_saldos', actions: ['ver'] },
      { resource: 'compras_pedidos', actions: ['ver', 'crear'] },
    ],
  },
  {
    id: 'compras',
    label: 'Encargado de compras',
    help: 'Lleva los pedidos del equipo, las órdenes de compra, los proveedores y sus cuentas. Ve costos de materiales.',
    build: () => [
      { resource: 'inicio', actions: ['ver'] },
      { resource: 'compras_resumen', actions: ['ver'] },
      { resource: 'compras_pedidos', actions: ['ver', 'crear', 'editar', 'gestionar'] },
      { resource: 'compras_ordenes', actions: all },
      { resource: 'compras_proveedores', actions: all },
      { resource: 'compras_cuentas', actions: ['ver'] },
      { resource: 'items', actions: ['ver'] },
      { resource: 'stock_saldos', actions: ['ver', 'crear'] },
      { resource: 'costos_materiales', actions: ['ver'] },
    ],
  },
  {
    id: 'ventas',
    label: 'Vendedor',
    help: 'Cotiza, vende, entrega y hace sus remitos. Ve solo lo suyo y lo que le deben sus clientes. No cobra, no anula, no cambia precios ni ve costos o cajas.',
    build: () => [
      { resource: 'inicio', actions: ['ver'] },
      { resource: 'ventas_pedidos', actions: all },
      { resource: 'ventas_entregas', actions: ['ver', 'crear'] },
      { resource: 'ventas_cobranzas', actions: ['ver'] },
      { resource: 'ventas_clientes', actions: all },
      { resource: 'ventas_precios', actions: ['ver'] },
      { resource: 'ventas_comisiones', actions: ['ver'] },
      { resource: 'items', actions: ['ver'] },
      { resource: 'stock_saldos', actions: ['ver'] },
    ],
  },
  {
    id: 'gerente_ventas',
    label: 'Gerente de ventas',
    help: 'Lo mismo que el vendedor, para las ventas de todos. Además anula ventas, recibe devoluciones, cambia precios y autoriza descuentos y límites. No cobra ni ve costos o cajas.',
    build: () => [
      { resource: 'inicio', actions: ['ver'] },
      { resource: 'ventas_pedidos', actions: [...all, 'gestionar'] },
      { resource: 'ventas_de_todos', actions: ['ver'] },
      { resource: 'ventas_autorizaciones', actions: ['ver', 'gestionar'] },
      { resource: 'ventas_productos_sueltos', actions: ['ver'] },
      { resource: 'ventas_entregas', actions: ['ver', 'crear'] },
      { resource: 'ventas_cobranzas', actions: ['ver'] },
      { resource: 'ventas_clientes', actions: all },
      { resource: 'ventas_precios', actions: ['ver', 'editar'] },
      { resource: 'ventas_comisiones', actions: ['ver'] },
      { resource: 'items', actions: ['ver'] },
      { resource: 'stock_saldos', actions: ['ver'] },
    ],
  },
  {
    id: 'administracion',
    label: 'Administración',
    help: 'Cobra, anula, maneja caja y bancos, y ve las ventas de todos. No ve costos ni cambia precios.',
    build: () => [
      { resource: 'inicio', actions: ['ver'] },
      { resource: 'ventas_pedidos', actions: [...all, 'gestionar'] },
      { resource: 'ventas_de_todos', actions: ['ver'] },
      { resource: 'ventas_entregas', actions: ['ver', 'crear', 'gestionar'] },
      { resource: 'ventas_cobranzas', actions: ['ver', 'crear', 'gestionar'] },
      { resource: 'ventas_clientes', actions: all },
      { resource: 'ventas_precios', actions: ['ver'] },
      { resource: 'finanzas', actions: all },
      { resource: 'ventas_comisiones', actions: ['ver', 'gestionar'] },
      { resource: 'items', actions: ['ver'] },
      { resource: 'stock_saldos', actions: ['ver'] },
      { resource: 'reportes', actions: ['ver'] },
    ],
  },
  {
    id: 'supervisor',
    label: 'Supervisor de producción',
    help: 'Todas las pantallas de Producción y Stock, incluida la cancelación de órdenes; sin costos ni compras.',
    build: (catalog) => catalog
      .filter((entry) => ['produccion', 'stock'].includes(entry.module) && !entry.is_group)
      .map((entry) => ({
        resource: entry.resource,
        // «Gestionar» en órdenes es cancelar: el supervisor lo tiene.
        actions: entry.actions.filter((a) => a !== 'eliminar'
          && (a !== 'gestionar' || entry.resource === 'produccion_ordenes')),
      }))
      .concat([{ resource: 'inicio', actions: ['ver'] }]),
  },
];

/* Convierte una plantilla en la lista plana {resource, action} válida para el catálogo. */
export function applyTemplate(template, catalog) {
  const byResource = new Map(catalog.map((entry) => [entry.resource, entry]));
  return template.build(catalog).flatMap(({ resource, actions }) => {
    const entry = byResource.get(resource);
    if (!entry || entry.is_group || entry.admin_only) return [];
    return actions.filter((action) => entry.actions.includes(action)).map((action) => ({ resource, action }));
  });
}
