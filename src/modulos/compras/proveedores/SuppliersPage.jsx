import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import ConfirmDeleteDialog from '../../../compartido/componentes/ConfirmDeleteDialog';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { listExchangeOverview, setPreferredSupplier } from '../../../compartido/servicios/costing';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import PurchasesShell from '../compartido/PurchasesShell';
import { listSupplierDirectory, removeSupplierQuote, setSupplierActive } from '../compartido/purchases';
import { refreshSupplierData } from '../compartido/supplierUi';
import DetalleProveedor from './DetalleProveedor';
import { SupplierComparison } from './SupplierCatalog';
import { SupplierAdjustDialog, SupplierEditDialog, SupplierQuoteDialog } from './SupplierDialogs';
import SupplierExchangePanel from './SupplierExchangePanel';

const VISTAS = [
  { valor: 'directory', nombre: 'Proveedores' },
  { valor: 'comparison', nombre: 'Comparar precios' },
  { valor: 'currency', nombre: 'Cotizaciones del dólar' },
];

export default function SuppliersPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = VISTAS.some((vista) => vista.valor === params.get('vista')) ? params.get('vista') : 'directory';
  const company = useRef(activeCompanyId);
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const [action, setAction] = useState(null);
  const [comparisonItem, setComparisonItem] = useState(null);
  const [busy, setBusy] = useState(false);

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
  const setTab = (vista) => cambiar({ vista: vista === 'directory' ? null : vista });

  useEffect(() => {
    if (company.current === activeCompanyId) return;
    company.current = activeCompanyId;
    setAction(null); setComparisonItem(null); setSearch(''); setPage(0);
    cambiar({ vista: null, proveedor: null }, { replace: true });
  }, [activeCompanyId]);

  const directory = useQuery({
    queryKey: ['supplier-directory', user?.id, activeCompanyId, term, page],
    queryFn: () => listSupplierDirectory(activeCompanyId, term, page),
    enabled: Boolean(activeCompanyId && tab === 'directory'),
  });
  const overview = useQuery({
    queryKey: ['exchange-overview', user?.id, activeCompanyId],
    queryFn: () => listExchangeOverview(activeCompanyId),
    enabled: Boolean(activeCompanyId && (tab === 'currency' || action?.kind === 'quote')),
  });
  const rows = directory.data ?? [];
  const pedido = rows.find((supplier) => supplier.id === params.get('proveedor'));
  const elegido = pedido ?? rows[0];
  const refresh = () => refreshSupplierData(client);

  function openAction(kind, supplier, quote = null) {
    if (kind === 'compare') {
      setComparisonItem({ id: quote.item_id, name: quote.item_name,
        code: quote.item_code, unit_symbol: quote.unit_symbol });
      setTab('comparison');
      return;
    }
    setAction({ kind, supplier, quote });
  }
  async function run(operation, title) {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
      notifySuccess(title);
      await refresh();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }
  function preferred(quote) {
    return run(() => setPreferredSupplier(activeCompanyId, quote.item_id, quote.supplier_id),
      'Proveedor principal actualizado');
  }
  function remove() {
    if (!action?.quote) return;
    return run(async () => {
      await removeSupplierQuote(activeCompanyId, action.quote.supplier_id, action.quote.item_id);
      setAction(null);
    }, 'Se quitó de este proveedor');
  }

  const nuevo = can('compras_proveedores', 'crear') && (
    <Boton variante="principal" onClick={() => openAction('supplier', null)}>
      <Plus size={17} aria-hidden="true" /> Nuevo proveedor
    </Boton>
  );

  return (
    <PurchasesShell actions={nuevo}>
      <Vistas etiqueta="Vistas de proveedores" opciones={VISTAS} valor={tab} onCambiar={setTab} />

      {tab === 'directory' && (
        <>
          {directory.error && (
            <AvisoError titulo="No se pudieron cargar los proveedores" texto={friendlyError(directory.error)}
              onReintentar={() => directory.refetch()} />
          )}
          {directory.isPending && !search && <Esqueleto />}
          {directory.data && !rows.length && !search && page === 0 && (
            <div className="dx-tarjeta">
              <Vacio titulo="Todavía no hay proveedores" texto="Creá el primero y cargá lo que te vende, con su precio.">{nuevo}</Vacio>
            </div>
          )}
          {(rows.length > 0 || search || page > 0) && (
            <ListaDetalle
              etiqueta="Proveedores"
              abierto={Boolean(pedido)}
              onVolver={() => cambiar({ proveedor: null })}
              lista={(
                <>
                  <Filtros texto={search} etiqueta="Nombre, CUIT o lo que vende"
                    onBuscar={(value) => { setSearch(value); setPage(0); cambiar({ proveedor: null }, { replace: true }); }} />
                  {!rows.length && !directory.isPending && <Vacio titulo="No hay proveedores con esa búsqueda" />}
                  <ul className="cmp-lista">
                    {rows.map((supplier) => (
                      <li key={supplier.id}>
                        <Fila
                          seleccionada={supplier.id === elegido?.id}
                          onClick={() => cambiar({ proveedor: supplier.id })}
                          titulo={supplier.name}
                          detalle={`${contar(supplier.item_count, 'precio cargado', 'precios cargados')} · entrega en ${contar(supplier.lead_time_days, 'día', 'días')}`}
                          fin={!supplier.active && <Insignia estado="atencion">Inactivo</Insignia>}
                        />
                      </li>
                    ))}
                  </ul>
                  <Paginas pagina={page} total={rows[0]?.total_count ?? 0} nombre={['proveedor', 'proveedores']}
                    onCambiar={(value) => { setPage(value); cambiar({ proveedor: null }, { replace: true }); }} />
                </>
              )}
              detalle={elegido ? (
                <DetalleProveedor
                  key={elegido.id}
                  supplier={elegido}
                  busy={busy}
                  onAction={openAction}
                  onPreferred={preferred}
                  onActivate={(supplier) => run(() => setSupplierActive(activeCompanyId, supplier.id, true), 'Proveedor activado')}
                />
              ) : (
                <Vacio titulo="Sin resultados" texto="Probá con otro nombre." />
              )}
            />
          )}
        </>
      )}

      {tab === 'comparison' && <SupplierComparison selected={comparisonItem}
        onSelected={setComparisonItem} onAction={openAction} onPreferred={preferred} />}
      {tab === 'currency' && (
        <>
          {overview.isPending && <Esqueleto />}
          {overview.error && <p className="cmp-error" role="alert">{friendlyError(overview.error)}</p>}
          {!overview.isPending && !overview.error && <SupplierExchangePanel key={activeCompanyId} types={overview.data ?? []} />}
        </>
      )}

      {action?.kind === 'supplier' && <SupplierEditDialog key={action.supplier?.id ?? 'new'}
        supplier={action.supplier} onClose={() => setAction(null)} onSaved={refresh} />}
      {action?.kind === 'quote' && <SupplierQuoteDialog key={`${action.supplier.id}:${action.quote?.item_id ?? 'new'}`}
        supplier={action.supplier} quote={action.quote} exchangeTypes={overview.data ?? []}
        onClose={() => setAction(null)} onSaved={refresh} />}
      {action?.kind === 'adjust' && <SupplierAdjustDialog key={`${action.supplier.id}:${action.quote?.item_id ?? 'all'}`}
        supplier={action.supplier} quote={action.quote} onClose={() => setAction(null)} onSaved={refresh} />}
      <ConfirmDeleteDialog open={action?.kind === 'remove'} busy={busy}
        description={action?.quote ? `Se quitará ${action.quote.item_name} de ${action.supplier.name}. El material, el stock y las órdenes anteriores se conservan.` : ''}
        confirmLabel="Quitar relación" onCancel={() => setAction(null)} onConfirm={remove} />
      <ConfirmDeleteDialog open={action?.kind === 'deactivate'} busy={busy}
        title="¿Desactivar este proveedor?"
        description={`${action?.supplier?.name ?? ''} dejará de ofrecerse al crear órdenes de compra. Sus órdenes, cotizaciones y cuenta se conservan y podés volver a activarlo.`}
        confirmLabel="Desactivar" onCancel={() => setAction(null)}
        onConfirm={() => run(async () => {
          await setSupplierActive(activeCompanyId, action.supplier.id, false);
          setAction(null);
        }, 'Proveedor desactivado')} />
    </PurchasesShell>
  );
}
