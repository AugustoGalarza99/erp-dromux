import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Filtros from '../../../compartido/componentes/Filtros';
import Paginas from '../../../compartido/componentes/Paginas';
import Tabla from '../../../compartido/componentes/Tabla';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { listSalesProfitDetail } from '../../../compartido/servicios/costing';
import { dinero, fecha, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';

const costo = (value) => dinero(value, { vacio: 'Sin costo' });

const COLUMNAS = [
  { clave: 'venta', titulo: 'Venta y cliente', render: (row) => (
    <span>
      Venta Nº {row.sale_number}
      <small className="dx-sub">{row.customer_name} · {fecha(row.sold_at)}</small>
      {row.cancelled && (
        <small className="dx-sub dx-error">
          {Number(row.known_cost) > 0 ? 'Anulada · mercadería no reingresada: el costo queda como pérdida' : 'Anulada'}
        </small>
      )}
    </span>
  ) },
  { clave: 'product_summary', titulo: 'Productos' },
  { clave: 'net_revenue', titulo: 'Vendido neto', numero: true, render: (row) => costo(row.net_revenue) },
  { clave: 'known_cost', titulo: 'Costo', numero: true, render: (row) => (
    row.missing_lines > 0
      ? <span title="Costo parcial: faltan productos sin costo">{costo(row.known_cost)}*</span>
      : costo(row.known_cost)
  ) },
  { clave: 'gross_profit', titulo: 'Ganancia bruta', numero: true, render: (row) => (
    <span className={Number(row.gross_profit) < 0 ? 'dx-cifra urgente' : undefined}>
      {row.gross_profit == null ? 'Sin calcular' : dinero(row.gross_profit)}
    </span>
  ) },
];

export default function SalesProfitTable() {
  const { activeCompanyId, user } = useAuth();
  const [from, setFrom] = useState(() => `${hoy().slice(0, 7)}-01`);
  const [to, setTo] = useState(hoy);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const term = useDebouncedValue(search);
  const valid = !!from && !!to && to >= from
    && (new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) <= 366 * 86400000;
  const query = useQuery({
    queryKey: ['sales-profit-detail', user?.id, activeCompanyId, from, to, term, page],
    queryFn: () => listSalesProfitDetail(activeCompanyId, from, to, term, page),
    enabled: Boolean(activeCompanyId && valid),
  });
  useEffect(() => setPage(0), [activeCompanyId, from, to, term]);
  const rows = query.data ?? [];
  const total = Number(rows[0]?.total_rows ?? 0);
  const pageRevenue = rows.reduce((sum, row) => sum + Number(row.net_revenue), 0);
  const pageCost = rows.reduce((sum, row) => sum + Number(row.known_cost ?? 0), 0);
  const missing = rows.reduce((sum, row) => sum + Number(row.missing_lines), 0);

  return (
    <Tarjeta aria-label="Ganancia por venta">
      <div className="dx-pares">
        <label className="fin-fecha">Desde<input type="date" value={from} max={to || undefined}
          onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="fin-fecha">Hasta<input type="date" value={to} min={from || undefined}
          onChange={(event) => setTo(event.target.value)} /></label>
      </div>
      <Filtros texto={search} onBuscar={setSearch} etiqueta="Cliente, número o producto" />
      {!valid && <p role="alert" className="dx-error">Elegí un período válido de hasta un año.</p>}
      {query.isPending && valid && <p className="dx-nota">Buscando ventas…</p>}
      {query.error && <p role="alert" className="dx-error">{friendlyError(query.error)}</p>}
      {query.data && !rows.length && <Vacio titulo="No hay ventas en este período" />}
      {!!rows.length && (
        <>
          <p className="dx-nota">
            En esta página: vendido <strong>{dinero(pageRevenue)}</strong> · costo identificado <strong>{dinero(pageCost)}</strong>
            {missing > 0 && ` · ${contar(missing, 'producto sin costo', 'productos sin costo')}`}
          </p>
          <Tabla columnas={COLUMNAS} filas={rows} clave="sale_id" porPagina={25} />
          <Paginas pagina={page} total={total} onCambiar={setPage} nombre={['venta', 'ventas']} />
          {missing > 0 && (
            <p className="dx-nota">* Costo parcial: la ganancia de esa venta queda sin calcular hasta revisar su costo.</p>
          )}
        </>
      )}
      <p className="dx-nota">
        Cada venta conserva el precio y el costo vigentes al confirmarla. Ganancia bruta = vendido neto − costo de lo
        no devuelto al stock. No incluye impuestos, comisiones ni gastos indirectos. Con lotes de costos distintos, el
        costo guardado puede no coincidir con el del lote entregado.
      </p>
    </Tarjeta>
  );
}
