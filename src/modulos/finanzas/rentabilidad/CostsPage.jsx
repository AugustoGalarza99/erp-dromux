import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Contenido from '../../../compartido/componentes/Contenido';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Tabla from '../../../compartido/componentes/Tabla';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import Vacio from '../../../compartido/componentes/Vacio';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { getSalesProfitSummary, listProductCosts } from '../../../compartido/servicios/costing';
import { dinero, porcentaje } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import PrecioProducto from './PrecioProducto';
import SalesProfitTable from './SalesProfitTable';

export default function CostsPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const client = useQueryClient();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const allowed = Boolean(activeCompanyId && role === 'administrador' && can('finanzas', 'ver'));
  const veVentas = can('ventas_pedidos', 'ver');
  // Los enlaces anteriores llegan con #ventas.
  const vista = veVentas && (params.get('vista') === 'ventas' || hash === '#ventas') ? 'ventas' : 'productos';
  const query = useQuery({
    queryKey: ['product-costs', user?.id, activeCompanyId, term],
    queryFn: () => listProductCosts(activeCompanyId, term),
    enabled: allowed && can('items', 'ver'),
  });
  const profitQuery = useQuery({
    queryKey: ['sales-profit', user?.id, activeCompanyId],
    queryFn: () => getSalesProfitSummary(activeCompanyId),
    enabled: allowed && veVentas,
  });

  async function refreshPrices() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['product-costs'] }),
      client.invalidateQueries({ queryKey: ['public-price-list'] }),
      client.invalidateQueries({ queryKey: ['sales-products'] }),
    ]);
  }

  if (!allowed) return <Contenido><p role="alert">Necesitás el rol administrador para ver costos.</p></Contenido>;

  const columnas = [
    { clave: 'name', titulo: 'Producto', render: (row) => (
      <span>{row.name}<small className="dx-sub">{row.code} · {row.unit_symbol}</small></span>
    ) },
    { clave: 'cost', titulo: 'Costo', numero: true, render: (row) => dinero(row.cost, { vacio: 'Pendiente' }) },
    { clave: 'price', titulo: 'Precio final', numero: true, render: (row) => (
      row.item_type === 'producto_terminado' && can('ventas_precios', 'editar') ? (
        <PrecioProducto key={`${row.item_id}:${row.price}`} row={row} companyId={activeCompanyId} onSaved={refreshPrices} />
      ) : dinero(row.price, { vacio: 'Pendiente' })
    ) },
    { clave: 'margin', titulo: 'Margen bruto', numero: true, render: (row) => (
      <span className={Number(row.margin) < 0 ? 'dx-cifra urgente' : undefined}>{dinero(row.margin, { vacio: 'Pendiente' })}</span>
    ) },
    { clave: 'margin_percent', titulo: 'Margen %', numero: true, render: (row) => porcentaje(row.margin_percent) },
    { clave: 'status', titulo: 'Estado', render: (row) => <Insignia>{row.status}</Insignia> },
  ];
  const resumen = profitQuery.data;

  return (
    <Contenido>
      {profitQuery.error && (
        <AvisoError titulo="Faltan los totales de ventas" texto={friendlyError(profitQuery.error)}
          onReintentar={() => profitQuery.refetch()} />
      )}
      {resumen && (
        <>
          <Datos datos={[
            { nombre: 'Ganancia bruta identificada', valor: dinero(resumen.estimated_profit) },
            { nombre: 'Ventas registradas', valor: dinero(resumen.sales_total) },
            { nombre: 'Ventas con costo completo', valor: dinero(resumen.covered_revenue) },
          ]} />
          <p className="dx-nota">
            Acumulado histórico. Costo de lo cubierto: {dinero(resumen.covered_cost)} ·{' '}
            {contar(resumen.missing_lines, 'producto sin costo excluido', 'productos sin costo excluidos')}.
          </p>
        </>
      )}
      {veVentas && (
        <Vistas
          etiqueta="Vistas de Rentabilidad"
          opciones={[{ valor: 'productos', nombre: 'Por producto' }, { valor: 'ventas', nombre: 'Por venta' }]}
          valor={vista}
          onCambiar={(valor) => setParams(valor === 'ventas' ? { vista: valor } : {}, { replace: true })}
        />
      )}
      {vista === 'ventas' ? <SalesProfitTable /> : (
        <Tarjeta aria-label="Costo y margen por producto">
          <Filtros texto={search} onBuscar={setSearch} etiqueta="Nombre o código del producto" />
          {can('produccion_formulas', 'ver') && <p><Link to="/production/formulas">Ver fórmulas</Link></p>}
          {query.error && <p role="alert" className="dx-error">{friendlyError(query.error)}</p>}
          {query.isPending && <Esqueleto bloques={[true]} />}
          {!query.isPending && !query.error && (
            <Tabla columnas={columnas} filas={query.data ?? []} clave="item_id" porPagina={50}
              vacio={<Vacio titulo="No hay productos para esta búsqueda" />} />
          )}
          <p className="dx-nota">
            Margen bruto = precio de venta menos costo estimado por unidad. No incluye impuestos, comisiones,
            flete ni gastos indirectos.
          </p>
        </Tarjeta>
      )}
    </Contenido>
  );
}
