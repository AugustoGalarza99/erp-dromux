/*
 * Único lugar que arma los pendientes de Inicio y de los resúmenes (guía visual, sección 2).
 * Cada función devuelve un pendiente o `null`; no consulta datos ni decide permisos.
 * Pendiente: { clave, nivel: 'urgente' | 'atencion', icono, titulo, detalle, accion, a }
 */
import {
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  Clock3,
  Coins,
  HandCoins,
  PackageCheck,
  PackageMinus,
  Tags,
  TrendingDown,
} from 'lucide-react';
import { seFabrica } from '../../modulos/produccion/reposicion/replenishment';
import { contar } from '../utilidades/plural';

const ORDEN_NIVEL = { urgente: 0, atencion: 1 };

export const ordenar = (lista) => lista
  .filter(Boolean)
  .sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel]);

const nombres = (filas) => {
  const primeros = filas.slice(0, 3).map((fila) => fila.item_name).join(', ');
  return filas.length > 3 ? `${primeros}…` : primeros;
};

const porDias = (a, b) => Number(a.days_left ?? 9999) - Number(b.days_left ?? 9999);

export function atrasadas(cuantas) {
  if (!(cuantas > 0)) return null;
  return {
    clave: 'atrasadas',
    nivel: 'urgente',
    icono: CalendarClock,
    titulo: contar(cuantas, 'orden de fabricación atrasada', 'órdenes de fabricación atrasadas'),
    detalle: 'Dales prioridad o avisá a quien las espera.',
    accion: 'Ver órdenes',
    a: '/production/orders?atrasadas=1',
  };
}

/* Una sola línea para todo lo que se está por acabar. */
export function faltantes(pronostico) {
  const filas = (pronostico ?? [])
    .filter((fila) => fila.alert_level === 'critical' || fila.alert_level === 'warning')
    .sort(porDias);
  if (!filas.length) return null;
  const urgentes = filas.filter((fila) => fila.alert_level === 'critical');
  const fabricar = filas.filter(seFabrica).length;
  const partes = [
    urgentes.length && urgentes.length < filas.length
      ? contar(urgentes.length, 'urgente', 'urgentes') : null,
    fabricar ? `${fabricar} para fabricar` : null,
  ].filter(Boolean);
  const lista = nombres(urgentes.length ? urgentes : filas);
  return {
    clave: 'faltantes',
    nivel: urgentes.length ? 'urgente' : 'atencion',
    icono: PackageMinus,
    titulo: contar(filas.length, 'material se está por acabar', 'materiales se están por acabar'),
    detalle: partes.length ? `${partes.join(' · ')}: ${lista}` : lista,
    accion: 'Ver faltantes',
    a: '/production/replenishment',
  };
}

/* Compras ve solo lo que se compra, con cantidad sugerida. */
export function porComprar(pronostico) {
  const filas = (pronostico ?? []).filter((fila) => fila.alert_level !== 'ok'
    && !seFabrica(fila) && Number(fila.suggested_quantity) > 0);
  if (!filas.length) return null;
  const urgentes = filas.filter((fila) => fila.alert_level === 'critical').length;
  const sinProveedor = filas.filter((fila) => !fila.supplier_id).length;
  const partes = [
    urgentes && urgentes < filas.length ? contar(urgentes, 'urgente', 'urgentes') : null,
    sinProveedor ? `${sinProveedor} sin proveedor asignado` : null,
  ].filter(Boolean);
  return {
    clave: 'comprar',
    nivel: urgentes ? 'urgente' : 'atencion',
    icono: PackageMinus,
    titulo: contar(filas.length, 'material para comprar', 'materiales para comprar'),
    detalle: partes.join(' · ') || 'Con cantidad sugerida según lo que se viene usando.',
    accion: 'Ver faltantes',
    a: '/production/replenishment',
  };
}

export function pedidosDelEquipo(cuantos, urgentes) {
  if (!(cuantos > 0)) return null;
  return {
    clave: 'pedidos',
    nivel: urgentes > 0 ? 'urgente' : 'atencion',
    icono: ClipboardList,
    titulo: contar(cuantos, 'pedido del equipo sin responder', 'pedidos del equipo sin responder'),
    detalle: urgentes > 0
      ? `${contar(urgentes, 'urgente', 'urgentes')}. Convertilos en compra o rechazalos con un motivo.`
      : 'Convertilos en compra o rechazalos con un motivo.',
    accion: 'Responder',
    a: '/purchases/requests',
  };
}

export function porRecibir(cuantas) {
  if (!(cuantas > 0)) return null;
  return {
    clave: 'recibir',
    nivel: 'atencion',
    icono: PackageCheck,
    titulo: contar(cuantas, 'compra esperando mercadería', 'compras esperando mercadería'),
    detalle: 'Confirmá lo que llegó y reclamá lo que se demora.',
    accion: 'Ver compras',
    a: '/purchases/orders',
  };
}

/* Ventas entregadas cuyo mes para facturar se termina. */
export function facturarAntesDeFinDeMes(cuantas, limite, hayMas = false) {
  if (!(cuantas > 0)) return null;
  return {
    clave: 'facturar',
    nivel: 'urgente',
    icono: CalendarClock,
    // Inicio mira la primera página: si vinieron todas urgentes y hay más, se avisa «o más».
    titulo: hayMas
      ? `${cuantas} o más ventas por facturar antes de fin de mes`
      : contar(cuantas, 'venta por facturar antes de fin de mes', 'ventas por facturar antes de fin de mes'),
    detalle: `La factura se emite hasta el último día del mes de la entrega (${limite}).`,
    accion: 'Facturar',
    a: '/facturacion',
  };
}

export function comprasDemoradas(cuantas) {
  if (!(cuantas > 0)) return null;
  return {
    clave: 'demoradas',
    nivel: 'atencion',
    icono: Clock3,
    titulo: contar(cuantas, 'compra con más de 14 días sin llegar completa',
      'compras con más de 14 días sin llegar completas'),
    detalle: 'Reclamá la entrega o cancelá lo que ya no necesitás.',
    accion: 'Ver compras',
    a: '/purchases/orders?status=por_recibir&demoradas=1',
  };
}

export function pagosEnBorrador(cuantos) {
  if (!(cuantos > 0)) return null;
  return {
    clave: 'borradores',
    nivel: 'atencion',
    icono: HandCoins,
    titulo: contar(cuantos, 'pago a proveedor sin confirmar', 'pagos a proveedores sin confirmar'),
    detalle: 'Confirmalo cuando esté hecho para que se descuente de Caja y bancos.',
    accion: 'Ver pagos',
    a: '/purchases/accounts?vista=pagos',
  };
}

export function preciosPorRevisar({ sinLista, hayListas, sinPrecio, margenBajo, costoCambiado }) {
  return ordenar([
    sinLista && {
      clave: 'lista',
      nivel: 'atencion',
      icono: Tags,
      titulo: hayListas ? 'No hay una lista de precios predeterminada' : 'Todavía no creaste una lista de precios',
      detalle: 'Creá una (por ejemplo Mayorista o Minorista) y marcala como predeterminada.',
      accion: 'Ver precios',
      a: '/sales/lista-precios',
    },
    margenBajo > 0 && {
      clave: 'margen',
      nivel: 'urgente',
      icono: TrendingDown,
      titulo: contar(margenBajo, 'producto con margen por debajo del mínimo', 'productos con margen por debajo del mínimo'),
      detalle: 'Revisá el precio o el costo antes de seguir vendiendo a ese valor.',
      accion: 'Revisar',
      a: '/sales/lista-precios?filter=low_margin',
    },
    sinPrecio > 0 && {
      clave: 'sin-precio',
      nivel: 'atencion',
      icono: Coins,
      titulo: contar(sinPrecio, 'producto sin precio', 'productos sin precio'),
      detalle: 'Sin precio en la lista predeterminada no se puede vender.',
      accion: 'Cargar precios',
      a: '/sales/lista-precios?filter=missing',
    },
    costoCambiado > 0 && {
      clave: 'costo',
      nivel: 'atencion',
      icono: AlertTriangle,
      titulo: contar(costoCambiado, 'producto cuyo costo cambió', 'productos cuyo costo cambió'),
      detalle: 'Cambió desde que fijaste el precio.',
      accion: 'Revisar',
      a: '/sales/lista-precios?filter=cost_changed',
    },
  ]);
}
