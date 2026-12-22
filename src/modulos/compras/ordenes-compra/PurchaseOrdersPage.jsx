import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { fecha } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import PurchasesShell from '../compartido/PurchasesShell';
import { ESTADOS_COMPRA, lineasRecibidas, limiteDemora } from '../compartido/estadosCompra';
import { listPurchaseOrdersPage } from '../compartido/purchases';
import CancelarCompra from './CancelarCompra';
import DetalleCompra from './DetalleCompra';
import HistorialRecepciones from './HistorialRecepciones';
import NuevaCompra from './NuevaCompra';
import ReceiveOrderPanel from './ReceiveOrderPanel';
import usePreparacionCompra from './usarPreparacionCompra';

const FILTROS = [
  { valor: '', nombre: 'Todas' },
  { valor: 'por_recibir', nombre: 'Por recibir' },
  { valor: 'abierta', nombre: 'Abiertas' },
  { valor: 'parcial', nombre: 'En parte' },
  { valor: 'recibida', nombre: 'Recibidas' },
  { valor: 'cancelada', nombre: 'Canceladas' },
];

/*
 * Órdenes de compra: lista a la izquierda y el detalle de una a la derecha. La dirección recuerda
 * el filtro (?status=, ?demoradas=1), la búsqueda (?order=) y la orden abierta (?id=).
 */
export default function PurchaseOrdersPage() {
  const { activeCompanyId, activeCompany, user, can } = useAuth();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = FILTROS.some((filtro) => filtro.valor === params.get('status')) ? params.get('status') : '';
  const demoradas = params.get('demoradas') === '1';
  const search = params.get('order') ?? '';
  const term = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const [receivingId, setReceivingId] = useState(null);
  const [historyOrder, setHistoryOrder] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const company = useRef(activeCompanyId);
  const mayBuy = can('compras_ordenes', 'crear');

  function cambiar(cambios, opciones) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [clave, valor] of Object.entries(cambios)) {
        if (valor) next.set(clave, valor);
        else next.delete(clave);
      }
      return next;
    }, opciones);
  }

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['purchase-orders', user?.id, activeCompanyId] }),
    queryClient.invalidateQueries({ queryKey: ['replenishment-forecast', user?.id, activeCompanyId] }),
    queryClient.invalidateQueries({ queryKey: ['operational-report'] }),
  ]);

  const compra = usePreparacionCompra({ params, setParams, refresh });

  // Solo al cambiar de empresa: al entrar, los filtros que trae la dirección se respetan.
  useEffect(() => {
    if (company.current === activeCompanyId) return;
    company.current = activeCompanyId;
    setPage(0);
    setReceivingId(null);
    setHistoryOrder(null);
    setCancelTarget(null);
    cambiar({ status: null, demoradas: null, order: null, id: null }, { replace: true });
  }, [activeCompanyId]);

  const ordersQuery = useQuery({
    queryKey: ['purchase-orders', user?.id, activeCompanyId, page, term, status, demoradas],
    queryFn: () => listPurchaseOrdersPage(activeCompanyId, page, term, status,
      { createdUntil: demoradas ? limiteDemora() : undefined }),
    enabled: Boolean(activeCompanyId),
  });
  const rows = ordersQuery.data?.rows ?? [];
  const total = ordersQuery.data?.count ?? 0;
  const pedida = rows.find((order) => order.id === params.get('id'));
  const elegida = pedida ?? rows[0];
  const receivingOrder = rows.find((order) => order.id === receivingId);
  const hasFilters = Boolean(search || status || demoradas);

  function filtrar(cambios) {
    setPage(0);
    cambiar({ ...cambios, id: null }, { replace: true });
  }

  async function downloadPdf(order) {
    try {
      const { downloadPurchaseOrderPdf } = await import('./orderPdf');
      downloadPurchaseOrderPdf(order, activeCompany?.name);
      notifySuccess(`PDF de la orden Nº ${order.number} descargado`);
    } catch (error) {
      notifyError(error);
    }
  }

  const nueva = mayBuy && (
    <Boton variante="principal" onClick={compra.abrir}>
      <Plus size={17} aria-hidden="true" /> Nueva orden de compra
    </Boton>
  );

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Número de orden o proveedor"
        onBuscar={(valor) => filtrar({ order: valor })}
        opciones={FILTROS}
        valor={status}
        onFiltrar={(valor) => filtrar({ status: valor, demoradas: null })}
      />
      {demoradas && (
        <p className="cmp-aviso">
          Solo las que llevan más de 14 días.{' '}
          <button type="button" className="cmp-enlace" onClick={() => filtrar({ demoradas: null })}>Ver todas</button>
        </p>
      )}
      {!rows.length && !ordersQuery.isPending && (
        <Vacio titulo={hasFilters ? 'No hay órdenes con esos filtros' : 'Sin órdenes'}>
          {hasFilters && (
            <Boton onClick={() => filtrar({ status: null, demoradas: null, order: null })}>Limpiar filtros</Boton>
          )}
        </Vacio>
      )}
      <ul className="cmp-lista">
        {rows.map((order) => {
          const { done, total: lineCount } = lineasRecibidas(order);
          const estado = ESTADOS_COMPRA[order.status] ?? { nombre: order.status };
          return (
            <li key={order.id}>
              <Fila
                seleccionada={order.id === elegida?.id}
                onClick={() => cambiar({ id: order.id })}
                titulo={`Nº ${order.number} · ${order.supplier_name}`}
                detalle={`${fecha(order.created_at)} · ${done} de ${contar(lineCount, 'línea', 'líneas')}`}
                fin={<Insignia estado={estado.insignia}>{estado.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={page} total={total} onCambiar={setPage} nombre={['orden', 'órdenes']} />
    </>
  );

  return (
    <PurchasesShell actions={nueva}>
      {ordersQuery.error && (
        <AvisoError titulo="No se pudieron cargar las órdenes" texto={friendlyError(ordersQuery.error)}
          onReintentar={() => ordersQuery.refetch()} />
      )}
      {ordersQuery.isPending && <Esqueleto />}
      {ordersQuery.data && !rows.length && !hasFilters && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay órdenes de compra"
            texto="Una orden de compra es lo que le pedís a un proveedor. La mercadería se suma al stock recién cuando la recibís.">
            {nueva}
          </Vacio>
        </div>
      )}
      {ordersQuery.data && (rows.length > 0 || hasFilters) && (
        <ListaDetalle
          etiqueta="Órdenes de compra"
          abierto={Boolean(pedida)}
          onVolver={() => cambiar({ id: null })}
          lista={lista}
          detalle={elegida ? (
            <DetalleCompra
              key={elegida.id}
              order={elegida}
              onRecibir={() => setReceivingId(elegida.id)}
              onRecepciones={() => setHistoryOrder(elegida)}
              onCancelar={() => setCancelTarget(elegida)}
              onPdf={() => downloadPdf(elegida)}
            />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá una orden por número o proveedor." />
          )}
        />
      )}

      {mayBuy && <NuevaCompra compra={compra} />}
      {receivingOrder && (
        <ReceiveOrderPanel key={receivingOrder.id} order={receivingOrder} onClose={() => setReceivingId(null)} />
      )}
      {historyOrder && <HistorialRecepciones order={historyOrder} onClose={() => setHistoryOrder(null)} />}
      <CancelarCompra order={cancelTarget} onClose={() => setCancelTarget(null)} onCancelled={refresh} />
    </PurchasesShell>
  );
}
