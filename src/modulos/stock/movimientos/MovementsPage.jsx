import { friendlyError } from '../../../compartido/utilidades/notifications';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Paginas from '../../../compartido/componentes/Paginas';
import Tabla from '../../../compartido/componentes/Tabla';
import Vacio from '../../../compartido/componentes/Vacio';
import StockShell from '../compartido/StockShell';
import { dateEs, lotLabel, dateTimeEs } from '../../../compartido/utilidades/display';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import {
  findStockItems,
  findStockWarehouses,
  listStockMovements,
} from '../compartido/stock';
import { formatQuantity } from '../compartido/stockNumber';
import { findSalesByIds } from '../../ventas/compartido/sales';
import { readableMovementNote, saleIdFromNote } from './movementLabels';
import { contar } from '../../../compartido/utilidades/plural';

const labels = {
  ingreso: 'Entrada',
  egreso: 'Salida',
  transferencia_salida: 'Transferencia (sale)',
  transferencia_entrada: 'Transferencia (entra)',
};

export default function MovementsPage() {
  const { user, activeCompanyId, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '');
  const [page, setPage] = useState(0);
  const [itemId, setItemId] = useState(params.get('item') ?? '');
  const [warehouseId, setWarehouseId] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState(isDate(params.get('from')) ? params.get('from') : '');
  const [to, setTo] = useState(isDate(params.get('to')) ? params.get('to') : '');
  const [selectedItem, setSelectedItem] = useState(null);
  const [selectedWarehouse, setSelectedWarehouse] = useState(null);
  // Si llegamos desde un ítem, el código precarga la lista de opciones del selector.
  const [itemSearch, setItemSearch] = useState(params.get('code') ?? '');
  const [warehouseSearch, setWarehouseSearch] = useState('');
  const itemTerm = useDebouncedValue(itemSearch);
  const warehouseTerm = useDebouncedValue(warehouseSearch);
  const hasFilters = Boolean(itemId || warehouseId || kind || from || to);

  useEffect(() => {
    if (params.toString()) setParams({}, { replace: true });
  }, []);

  const isFirstCompany = useRef(true);
  useEffect(() => {
    if (isFirstCompany.current) {
      isFirstCompany.current = false;
      return;
    }
    clearFilters();
  }, [activeCompanyId]);

  function clearFilters() {
    setPage(0);
    setItemId('');
    setWarehouseId('');
    setKind('');
    setFrom('');
    setTo('');
    setItemSearch('');
    setWarehouseSearch('');
    setSelectedItem(null);
    setSelectedWarehouse(null);
  }

  function setRange(days) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    setFrom(iso(start));
    setTo(iso(end));
    setPage(0);
  }

  const query = useQuery({
    queryKey: ['stock-movements', user?.id, activeCompanyId, page, itemId, warehouseId, kind, from, to],
    queryFn: () => listStockMovements(activeCompanyId, {
      page, itemId, warehouseId, kind, from, to,
    }),
    enabled: Boolean(activeCompanyId),
    staleTime: 15_000,
  });

  const itemsQuery = useQuery({
    queryKey: ['stock-options', user?.id, activeCompanyId, 'items', itemTerm],
    queryFn: () => findStockItems(activeCompanyId, itemTerm),
    enabled: Boolean(activeCompanyId),
  });

  const warehousesQuery = useQuery({
    queryKey: ['stock-options', user?.id, activeCompanyId, 'warehouses', warehouseTerm],
    queryFn: () => findStockWarehouses(activeCompanyId, warehouseTerm),
    enabled: Boolean(activeCompanyId),
  });

  const rows = query.data?.rows ?? [];
  const saleIds = [...new Set(rows.map((row) => saleIdFromNote(row.note)).filter(Boolean))];
  const linkedSales = useQuery({
    queryKey: ['movement-sale-labels', user?.id, activeCompanyId, saleIds.join(',')],
    queryFn: () => findSalesByIds(activeCompanyId, saleIds),
    enabled: Boolean(activeCompanyId && saleIds.length && can('ventas_pedidos', 'ver')),
  });
  const saleNames = Object.fromEntries((linkedSales.data ?? []).map((sale) => [sale.id, sale]));
  const count = query.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / 25));
  const itemOptions = selectedItem
    && !(itemsQuery.data ?? []).some((item) => item.id === selectedItem.id)
    ? [selectedItem, ...(itemsQuery.data ?? [])] : (itemsQuery.data ?? []);
  const warehouseOptions = selectedWarehouse
    && !(warehousesQuery.data ?? []).some((entry) => entry.id === selectedWarehouse.id)
    ? [selectedWarehouse, ...(warehousesQuery.data ?? [])]
    : (warehousesQuery.data ?? []);

  const rangos = [
    { valor: 0, nombre: 'Hoy' },
    { valor: 7, nombre: 'Últimos 7 días' },
    { valor: 30, nombre: 'Últimos 30 días' },
  ];
  const fallo = query.error || itemsQuery.error || warehousesQuery.error;

  return (
    <StockShell>
      <section className="dx-tarjeta" aria-label="Historial de movimientos">
        <div className="stk-acciones">
          <Filtros opciones={rangos} onFiltrar={setRange} />
          {hasFilters && <Boton variante="texto" onClick={clearFilters}>Limpiar filtros</Boton>}
        </div>
        <details className="stk-plegado" open={hasFilters || undefined}>
          <summary>Filtrar por material, depósito, tipo o fechas</summary>
          <div>
            <div className="stk-filtros">
              <div className="stk-doble">
                <Campo
                  etiqueta="Buscar material o producto"
                  type="search"
                  value={itemSearch}
                  onChange={(event) => setItemSearch(event.target.value)}
                  placeholder="Nombre, código o código de barras"
                />
                <Campo
                  etiqueta="Material o producto"
                  como="select"
                  value={itemId}
                  onChange={(event) => {
                    setItemId(event.target.value);
                    setSelectedItem((itemsQuery.data ?? []).find(
                      (item) => item.id === event.target.value,
                    ) ?? null);
                    setPage(0);
                  }}
                >
                  <option value="">Todos</option>
                  {itemOptions.map((item) => (
                    <option value={item.id} key={item.id}>{item.code} · {item.name}</option>
                  ))}
                </Campo>
              </div>
              <div className="stk-doble">
                <Campo
                  etiqueta="Buscar depósito"
                  type="search"
                  value={warehouseSearch}
                  onChange={(event) => setWarehouseSearch(event.target.value)}
                  placeholder="Nombre o código"
                />
                <Campo
                  etiqueta="Depósito"
                  como="select"
                  value={warehouseId}
                  onChange={(event) => {
                    setWarehouseId(event.target.value);
                    setSelectedWarehouse((warehousesQuery.data ?? []).find(
                      (entry) => entry.id === event.target.value,
                    ) ?? null);
                    setPage(0);
                  }}
                >
                  <option value="">Todos</option>
                  {warehouseOptions.map((warehouse) => (
                    <option value={warehouse.id} key={warehouse.id}>{warehouse.name}</option>
                  ))}
                </Campo>
              </div>
              <Campo
                etiqueta="Tipo de movimiento"
                como="select"
                value={kind}
                onChange={(event) => { setKind(event.target.value); setPage(0); }}
              >
                <option value="">Todos</option>
                {Object.entries(labels).map(([key, label]) => (
                  <option value={key} key={key}>{label}</option>
                ))}
              </Campo>
              <div className="stk-doble">
                <Campo
                  etiqueta="Desde"
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(event) => { setFrom(event.target.value); setPage(0); }}
                />
                <Campo
                  etiqueta="Hasta"
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(event) => { setTo(event.target.value); setPage(0); }}
                />
              </div>
            </div>
          </div>
        </details>

        {fallo && (
          <AvisoError
            titulo="No se pudieron cargar los movimientos"
            texto={friendlyError(fallo)}
            onReintentar={query.refetch}
          />
        )}
        {query.isPending && <Esqueleto />}
        {query.isSuccess && (
          <Tabla
            filas={rows}
            porPagina={25}
            vacio={(
              <Vacio
                titulo={hasFilters ? 'Ningún movimiento con estos filtros' : 'Todavía no hay movimientos'}
                texto={hasFilters ? 'Probá con otras fechas o limpiá los filtros.' : 'Cada entrada, salida y transferencia queda anotada acá.'}
              />
            )}
            columnas={[
              {
                clave: 'material',
                titulo: 'Material o producto',
                render: (row) => (can('items', 'ver')
                  ? <Link className="stk-enlace" to={`/inventory/items/${row.item_id}`}>{row.item_code}</Link>
                  : row.item_code),
              },
              { clave: 'tipo', titulo: 'Tipo', render: (row) => labels[row.kind] },
              { clave: 'fecha', titulo: 'Fecha', render: (row) => dateTimeEs(row.created_at) },
              { clave: 'warehouse_code', titulo: 'Depósito' },
              {
                clave: 'nota',
                titulo: 'Motivo',
                render: (row) => (
                  <span className="stk-motivo">
                    {readableMovementNote(row.note, saleNames)}
                    {row.lot_code && (
                      <>
                        <br />
                        Lote {lotLabel(row.lot_code)}
                        {row.lot_expires_on ? ` · vence ${dateEs(row.lot_expires_on)}` : ''}
                      </>
                    )}
                  </span>
                ),
              },
              {
                clave: 'cantidad',
                titulo: 'Cantidad',
                numero: true,
                render: (row) => {
                  const suma = !String(row.delta).startsWith('-');
                  return (
                    <strong className={suma ? 'stk-suma' : 'stk-resta'}>
                      {suma ? '+' : '−'}{formatQuantity(String(row.delta).replace('-', ''))} {row.unit_symbol}
                    </strong>
                  );
                },
              },
              {
                clave: 'saldo',
                titulo: 'Saldo después',
                numero: true,
                render: (row) => `${formatQuantity(row.balance_after)} ${row.unit_symbol}`,
              },
            ]}
          />
        )}
        <Paginas pagina={page} total={count} onCambiar={setPage} nombre={['movimiento', 'movimientos']} />
      </section>
    </StockShell>
  );
}
