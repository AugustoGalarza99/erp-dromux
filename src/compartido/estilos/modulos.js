/*
 * Hojas de los módulos, en el orden en que se aplican. Se importan antes que las globales.
 * Las pantallas se cargan bajo demanda; tener acá sus estilos evita que cambie la cascada.
 * Una hoja nueva de un módulo se agrega a esta lista.
 */
import '../../modulos/ajustes/compartido/settings.css';
import '../componentes/actionDialog.css';
import '../componentes/moduleShell.css';
import '../../modulos/compras/compartido/purchasesModule.css';
import '../../modulos/compras/cuentas-proveedores/supplierAccounts.css';
import '../../modulos/produccion/compartido/production.css';
import '../../modulos/produccion/envases/packaging.css';
import '../../modulos/produccion/envasado/envasado.css';
import '../../modulos/produccion/estadistica/productionStats.css';
import '../../modulos/inicio/dashboard.css';
import '../../modulos/ayuda/help.css';
import '../../modulos/inicio/avisos/operations.css';
import '../../modulos/ajustes/catalogos/catalogs.css';
import '../componentes/cleanup.css';
import '../../modulos/stock/items/importacion/itemImport.css';
import '../../modulos/stock/compartido/stock.css';
import '../../modulos/stock/items/items.css';
import '../../modulos/compras/compartido/suppliers.css';
import '../../modulos/compras/compartido/purchases.css';
import '../../modulos/stock/remitos/deliveryNotes.css';
import '../../modulos/produccion/ordenes-fabricacion/finishJob.css';
import '../../modulos/produccion/ordenes-fabricacion/stages.css';
import '../../modulos/produccion/disponibilidad/availability.css';
import '../../modulos/produccion/reposicion/replenishment.css';
import '../../modulos/ventas/compartido/salesModule.css';
import '../../modulos/ventas/compartido/sales.css';
import '../../modulos/finanzas/cuentas-por-cobrar/receivables.css';
import '../../modulos/finanzas/compartido/financeExtra.css';
import '../../modulos/reportes/reports.css';
import '../../modulos/ajustes/perfil/profile.css';
import '../../modulos/ayuda/updates.css';
import '../componentes/versionMonitor.css';
