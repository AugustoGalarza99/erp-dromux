/*
 * Pantallas que se descargan recién cuando se usan. `precargar` adelanta la descarga al pasar
 * por una entrada del menú, para que el cambio de pantalla se sienta inmediato.
 */
import { lazy } from 'react';

const cargadores = new Map();

function pantalla(ruta, cargar) {
  if (ruta) cargadores.set(ruta, cargar);
  return lazy(cargar);
}

export function precargar(direccion) {
  const cargar = cargadores.get(direccion.split('?')[0]);
  // Si falla (sin conexión), el error se muestra recién al entrar a la pantalla.
  if (cargar) cargar().catch(() => {});
}

export const ProfilePage = pantalla('/mi-perfil', () => import('../modulos/ajustes/perfil/ProfilePage'));
export const UsersPage = pantalla('/settings/users', () => import('../modulos/ajustes/usuarios/UsersPage'));
export const RolesPage = pantalla('/settings/roles', () => import('../modulos/ajustes/roles/RolesPage'));
export const CatalogPage = pantalla('/settings/lists', () => import('../modulos/ajustes/catalogos/CatalogPage'));
export const ArchivesPage = pantalla('/archivados', () => import('../modulos/ajustes/archivados/ArchivesPage'));
export const ProductionDocumentSettings = pantalla('/settings/production-documents',
  () => import('../modulos/ajustes/documentos-produccion/ProductionDocumentSettings'));

export const StockOverview = pantalla('/inventory', () => import('../modulos/stock/resumen/StockOverview'));
export const ItemsPage = pantalla('/inventory/items', () => import('../modulos/stock/items/ItemsPage'));
export const ItemEditor = pantalla('/inventory/items/new', () => import('../modulos/stock/items/ItemEditor'));
export const StockPage = pantalla('/inventory/stock', () => import('../modulos/stock/existencias/StockPage'));
export const MovementsPage = pantalla('/inventory/movements', () => import('../modulos/stock/movimientos/MovementsPage'));
export const DeliveryNotesPage = pantalla('/inventory/delivery-notes',
  () => import('../modulos/stock/remitos/DeliveryNotesPage'));

export const ProductionOverview = pantalla('/production', () => import('../modulos/produccion/resumen/ProductionOverview'));
export const ProductionOrdersPage = pantalla('/production/orders',
  () => import('../modulos/produccion/ordenes-fabricacion/ProductionOrdersPage'));
export const FormulasPage = pantalla('/production/formulas', () => import('../modulos/produccion/formulas/FormulasPage'));
export const ProductionPlanningPage = pantalla('/production/planning',
  () => import('../modulos/produccion/planificacion/ProductionPlanningPage'));
export const ManufacturingAvailabilityPage = pantalla(null,
  () => import('../modulos/produccion/disponibilidad/ManufacturingAvailabilityPage'));
export const ReplenishmentPage = pantalla('/production/replenishment',
  () => import('../modulos/produccion/reposicion/ReplenishmentPage'));
export const PackagingPage = pantalla(null, () => import('../modulos/produccion/envases/PackagingPage'));
export const EnvasadoPage = pantalla('/production/envasado', () => import('../modulos/produccion/envasado/EnvasadoPage'));
export const ProductionStatsPage = pantalla('/reports/production',
  () => import('../modulos/produccion/estadistica/ProductionStatsPage'));

export const PurchasesOverview = pantalla('/purchases', () => import('../modulos/compras/resumen/PurchasesOverview'));
export const PurchaseRequestsPage = pantalla('/purchases/requests',
  () => import('../modulos/compras/pedidos-internos/PurchaseRequestsPage'));
export const PurchaseOrdersPage = pantalla('/purchases/orders',
  () => import('../modulos/compras/ordenes-compra/PurchaseOrdersPage'));
export const SuppliersPage = pantalla('/purchases/suppliers', () => import('../modulos/compras/proveedores/SuppliersPage'));
export const SupplierAccountsPage = pantalla('/purchases/accounts',
  () => import('../modulos/compras/cuentas-proveedores/SupplierAccountsPage'));

export const SalesOverview = pantalla('/sales', () => import('../modulos/ventas/resumen/SalesOverview'));
export const PedidosPage = pantalla('/sales/pedidos', () => import('../modulos/ventas/pedidos/PedidosPage'));
export const QuotesPage = pantalla('/sales/pedidos', () => import('../modulos/ventas/presupuestos/QuotesPage'));
export const EntregasPage = pantalla('/sales/pedidos', () => import('../modulos/ventas/entregas/EntregasPage'));
export const CustomersPage = pantalla('/sales/customers', () => import('../modulos/ventas/clientes/CustomersPage'));
export const PriceListsPage = pantalla('/sales/lista-precios',
  () => import('../modulos/ventas/listas-precios/PriceListsPage'));
export const CobranzasPage = pantalla('/sales/cobranzas', () => import('../modulos/ventas/cobranzas/CobranzasPage'));
export const VendedoresPage = pantalla('/sales/vendedores',
  () => import('../modulos/ventas/vendedores/VendedoresPage'));
export const MostradorPage = pantalla('/sales/orders', () => import('../modulos/ventas/mostrador/MostradorPage'));
export const SalesOrdersPage = pantalla('/sales/orders', () => import('../modulos/ventas/registrar-venta/SalesOrdersPage'));

export const PorFacturarPage = pantalla('/facturacion',
  () => import('../modulos/facturacion/por-facturar/PorFacturarPage'));
export const ComprobantesPage = pantalla('/facturacion/comprobantes',
  () => import('../modulos/facturacion/comprobantes/ComprobantesPage'));
export const LibroIvaPage = pantalla('/facturacion/libro-iva',
  () => import('../modulos/facturacion/libro-iva/LibroIvaPage'));
export const VentasReportPage = pantalla('/reports/sales',
  () => import('../modulos/reportes/VentasReportPage'));
export const PuntosVentaPage = pantalla('/facturacion/puntos-de-venta',
  () => import('../modulos/facturacion/puntos-de-venta/PuntosVentaPage'));

export const TreasuryPage = pantalla('/finance/treasury', () => import('../modulos/finanzas/tesoreria/TreasuryPage'));
export const CostsPage = pantalla('/finance/costs', () => import('../modulos/finanzas/rentabilidad/CostsPage'));

export const ReportsPage = pantalla('/reports', () => import('../modulos/reportes/ReportsPage'));
export const GuidePage = pantalla('/ayuda', () => import('../modulos/ayuda/GuidePage'));
export const UpdatesPage = pantalla('/actualizaciones', () => import('../modulos/ayuda/UpdatesPage'));
