import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDownToLine } from 'lucide-react';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { dateEs, lotLabel } from '../../../compartido/utilidades/display';
import { contar } from '../../../compartido/utilidades/plural';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Tabla from '../../../compartido/componentes/Tabla';
import Vacio from '../../../compartido/componentes/Vacio';
import FamiliasPresentacion from '../../produccion/envasado/FamiliasPresentacion';
import {
  listStock,
  listStockBalances,
  listStockLotBreakdown,
} from '../compartido/stock';
import { formatQuantity, isAtOrBelow } from '../compartido/stockNumber';
import StockShell from '../compartido/StockShell';
import PostStockOperation from './PostStockOperation';

const TIPOS = ['ingreso', 'egreso', 'transferencia'];

const enMinimo = (row) => !row.infinite_stock && !isAtOrBelow(row.minimum_stock, '0')
  && isAtOrBelow(row.total_quantity, row.minimum_stock);

const total = (row) => (row.infinite_stock
  ? '∞' : `${formatQuantity(row.total_quantity)} ${row.unit_symbol}`);

export default function StockPage() {
  const { activeCompanyId, user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const [page, setPage] = useState(0);
  const [inputSearch, setInputSearch] = useState(search);
  const term = useDebouncedValue(inputSearch).trim();
  const [selected, setSelected] = useState(null);
  const [operacion, setOperacion] = useState(null);
  const puedeMover = can('stock', 'crear');

  // La dirección recuerda la búsqueda y el material abierto.
  const cambiarDireccion = (cambios) => {
    setParams((actuales) => {
      const siguiente = new URLSearchParams(actuales);
      Object.entries(cambios).forEach(([clave, valor]) => {
        if (valor) siguiente.set(clave, valor); else siguiente.delete(clave);
      });
      return siguiente;
    }, { replace: true });
  };

  useEffect(() => {
    setPage(0);
    setSelected(null);
  }, [activeCompanyId]);

  useEffect(() => {
    if (term === search) return;
    setPage(0);
    setSelected(null);
    cambiarDireccion({ q: term, ver: '' });
  }, [term]);

  // ?operacion=ingreso abre el alta directamente (atajos de Inicio, Resumen y la ficha).
  const pedida = params.get('operacion');
  useEffect(() => {
    if (!pedida || !puedeMover) return;
    if (TIPOS.includes(pedida)) setOperacion(pedida);
    cambiarDireccion({ operacion: '' });
  }, [pedida, puedeMover]);

  const stockQuery = useQuery({
    queryKey: ['stock-summary', user?.id, activeCompanyId, page, search],
    queryFn: () => listStock(activeCompanyId, page, search),
    enabled: Boolean(activeCompanyId),
    staleTime: 15_000,
  });
  const rows = stockQuery.data?.rows ?? [];
  const count = stockQuery.data?.count ?? 0;
  // El detalle muestra los datos más nuevos si la fila sigue en la página.
  const actual = selected && (rows.find((row) => row.item_id === selected.item_id) ?? selected);

  // Se abre lo que dice ?ver=; si se llegó buscando y hay un solo resultado, ese.
  const ver = params.get('ver');
  useEffect(() => {
    if (selected || !rows.length) return;
    const pedido = rows.find((row) => row.item_id === ver)
      ?? (search && rows.length === 1 ? rows[0] : null);
    if (pedido) setSelected(pedido);
  }, [stockQuery.data]);

  const balanceQuery = useQuery({
    queryKey: ['stock-balances', user?.id, activeCompanyId, selected?.item_id],
    queryFn: () => listStockBalances(activeCompanyId, selected.item_id),
    enabled: Boolean(activeCompanyId && selected?.item_id),
    staleTime: 15_000,
  });
  const lotQuery = useQuery({
    queryKey: ['stock-lot-breakdown', user?.id, activeCompanyId, selected?.item_id],
    queryFn: () => listStockLotBreakdown(activeCompanyId, selected.item_id),
    enabled: Boolean(activeCompanyId && selected?.item_id && selected.track_lots),
    staleTime: 15_000,
  });
  const balances = balanceQuery.data ?? [];
  const lots = lotQuery.data ?? [];

  function abrir(row) {
    setSelected(row);
    cambiarDireccion({ ver: row?.item_id ?? '' });
  }

  const lista = (
    <>
      <Filtros etiqueta="Buscar por nombre o código" texto={inputSearch} onBuscar={setInputSearch} />
      {stockQuery.error && (
        <AvisoError
          titulo="No se pudo cargar el stock"
          texto={friendlyError(stockQuery.error)}
          onReintentar={stockQuery.refetch}
        />
      )}
      {stockQuery.isPending && <Esqueleto />}
      {!stockQuery.isPending && !stockQuery.error && !rows.length && (
        <Vacio
          titulo={search ? 'Nada coincide con la búsqueda' : 'Todavía no hay materiales'}
          texto={search ? 'Probá con otro nombre o código.' : 'Se cargan en Materiales y productos.'}
        >
          {!search && can('items', 'crear') && (
            <Link className="dx-boton" to="/inventory/items/new">Cargar el primero</Link>
          )}
        </Vacio>
      )}
      <ul>
        {rows.map((row) => (
          <li key={row.item_id}>
            <Fila
              onClick={() => abrir(row)}
              seleccionada={actual?.item_id === row.item_id}
              titulo={row.item_name}
              detalle={`${row.item_code} · ${row.infinite_stock
                ? 'stock infinito'
                : `mínimo ${formatQuantity(row.minimum_stock)} ${row.unit_symbol}`}`}
              fin={(
                <span className="stk-fin">
                  <span className="dx-cifra">{total(row)}</span>
                  {enMinimo(row) && <Insignia estado="urgente">En mínimo</Insignia>}
                </span>
              )}
            />
          </li>
        ))}
      </ul>
      <Paginas pagina={page} total={count} onCambiar={setPage} nombre={['resultado', 'resultados']} />
    </>
  );

  const detalle = !actual ? (
    <Vacio titulo="Elegí un material o producto" texto="Vas a ver cuánto hay en cada depósito y en cada lote." />
  ) : (
    <div className="stk-detalle">
      <div className="stk-titulo">
        <h2>
          {actual.item_name}
          <small>{actual.item_code}</small>
        </h2>
        {actual.infinite_stock
          ? <Insignia>Stock infinito</Insignia>
          : enMinimo(actual) && <Insignia estado="urgente">En mínimo</Insignia>}
      </div>
      <Datos
        datos={[
          { nombre: 'Hay', valor: total(actual), urgente: enMinimo(actual) },
          !actual.infinite_stock && {
            nombre: 'Mínimo',
            valor: `${formatQuantity(actual.minimum_stock)} ${actual.unit_symbol}`,
          },
          !actual.infinite_stock && { nombre: 'Depósitos', valor: actual.warehouse_count },
        ].filter(Boolean)}
      />
      <div className="stk-acciones">
        {can('stock_movimientos', 'ver') && (
          <Link
            className="dx-boton"
            to={`/inventory/movements?item=${actual.item_id}&code=${encodeURIComponent(actual.item_code)}`}
          >
            Ver movimientos
          </Link>
        )}
        {can('items', 'ver') && (
          <Link className="dx-boton" to={`/inventory/items/${actual.item_id}`}>Ver ficha</Link>
        )}
      </div>
      {balanceQuery.error && (
        <AvisoError
          titulo="No se pudieron cargar los depósitos"
          texto={friendlyError(balanceQuery.error)}
          onReintentar={balanceQuery.refetch}
        />
      )}
      {!actual.infinite_stock && balanceQuery.isPending && <Esqueleto bloques={[false]} />}
      {!actual.infinite_stock && balanceQuery.isSuccess && (
        <Tabla
          key={`depositos-${actual.item_id}`}
          clave="warehouse_id"
          filas={balances}
          vacio={<Vacio titulo="Sin existencias" texto="Se cargan con una entrada de stock." />}
          columnas={[
            { clave: 'deposito', titulo: 'Depósito', render: (fila) => fila.warehouse?.name ?? 'Depósito' },
            {
              clave: 'quantity',
              titulo: 'Cantidad',
              numero: true,
              render: (fila) => `${formatQuantity(fila.quantity)} ${actual.unit_symbol}`,
            },
          ]}
        />
      )}
      {actual.track_lots && (
        <>
          <h3>{lots.length ? `Por lote (${contar(lots.length, 'lote', 'lotes')})` : 'Por lote'}</h3>
          {lotQuery.error && (
            <AvisoError
              titulo="No se pudieron cargar los lotes"
              texto={friendlyError(lotQuery.error)}
              onReintentar={lotQuery.refetch}
            />
          )}
          {lotQuery.isPending && <Esqueleto bloques={[false]} />}
          {lotQuery.isSuccess && (
            <Tabla
              key={`lotes-${actual.item_id}`}
              clave="clave"
              filas={lots.map((lot) => ({ ...lot, clave: `${lot.warehouse_id}-${lot.lot_code}` }))}
              vacio={<p className="dx-nota">Todavía no hay lotes con existencias.</p>}
              columnas={[
                { clave: 'lote', titulo: 'Lote', render: (lot) => lotLabel(lot.lot_code) },
                { clave: 'warehouse_name', titulo: 'Depósito' },
                { clave: 'vence', titulo: 'Vence', render: (lot) => (lot.expires_on ? dateEs(lot.expires_on) : '—') },
                {
                  clave: 'quantity',
                  titulo: 'Cantidad',
                  numero: true,
                  render: (lot) => `${formatQuantity(lot.quantity)} ${actual.unit_symbol}`,
                },
              ]}
            />
          )}
        </>
      )}
    </div>
  );

  return (
    <StockShell
      actions={puedeMover && (
        <Boton variante="principal" onClick={() => setOperacion('ingreso')}>
          <ArrowDownToLine size={17} aria-hidden="true" /> Entrada o salida
        </Boton>
      )}
    >
      <ListaDetalle
        etiqueta="Materiales y productos"
        lista={lista}
        detalle={detalle}
        abierto={Boolean(actual)}
        onVolver={() => abrir(null)}
      />
      <FamiliasPresentacion />
      {puedeMover && (
        <PostStockOperation
          abierto={Boolean(operacion)}
          tipo={operacion}
          onCerrar={() => setOperacion(null)}
          initialItem={actual}
        />
      )}
    </StockShell>
  );
}
