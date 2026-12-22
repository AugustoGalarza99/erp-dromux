import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Factory, RefreshCw, ShoppingCart } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { getReplenishmentForecast, seFabrica } from './replenishment';
import { formatQuantity } from '../../stock/compartido/stockNumber';
import ProductionShell from '../compartido/ProductionShell';
import { contar } from '../../../compartido/utilidades/plural';

const quantity = (value) => formatQuantity(Number(value ?? 0).toFixed(6));
const levelRank = { critical: 0, warning: 1, ok: 2 };
const levelText = { critical: 'Urgente', warning: 'Planificar', ok: 'En nivel' };
const levelState = { critical: 'urgente', warning: 'atencion', ok: 'bien' };
const sugerido = (row) => Number(seFabrica(row) ? row.sugerido_fabricar : row.suggested_quantity);
const normalize = (text) => String(text ?? '').toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '');

export default function ReplenishmentPage() {
  const { activeCompanyId, user, can } = useAuth();
  const [level, setLevel] = useState('attention');
  const [action, setAction] = useState('');
  const [supplier, setSupplier] = useState('');
  const [search, setSearch] = useState('');
  const allowed = can('stock_saldos', 'ver') && can('produccion_reposicion', 'ver');
  const query = useQuery({
    queryKey: ['replenishment-forecast', user?.id, activeCompanyId],
    queryFn: () => getReplenishmentForecast(activeCompanyId),
    enabled: Boolean(activeCompanyId && allowed),
    staleTime: 60_000,
  });
  const rows = query.data ?? [];
  const hasProduced = rows.some(seFabrica);

  const counts = useMemo(() => ({
    critical: rows.filter((row) => row.alert_level === 'critical').length,
    warning: rows.filter((row) => row.alert_level === 'warning').length,
    ok: rows.filter((row) => row.alert_level === 'ok').length,
  }), [rows]);

  const suppliers = useMemo(() => [...new Map(rows
    .filter((row) => row.supplier_id)
    .map((row) => [row.supplier_id, row.supplier_name])).entries()]
    .sort((a, b) => String(a[1]).localeCompare(String(b[1]))), [rows]);

  const filtered = useMemo(() => {
    const words = normalize(search).split(/\s+/).filter(Boolean);
    return rows
      .filter((row) => (level === 'all'
        || (level === 'attention' ? row.alert_level !== 'ok' : row.alert_level === level))
        && (!action || seFabrica(row) === (action === 'fabricar'))
        && (!supplier || row.supplier_id === supplier)
        && words.every((word) => normalize(
          `${row.item_code} ${row.item_name} ${row.supplier_name ?? ''}`).includes(word)))
      .sort((a, b) => (levelRank[a.alert_level] ?? 3) - (levelRank[b.alert_level] ?? 3)
        // A igual urgencia, primero lo que ya tiene algo para comprar o fabricar.
        || Number(sugerido(b) > 0) - Number(sugerido(a) > 0)
        || Number(a.days_left ?? 99999) - Number(b.days_left ?? 99999)
        || String(a.item_name).localeCompare(String(b.item_name)));
  }, [rows, level, action, supplier, search]);

  const pager = usePagedList(filtered, { pageSize: 25, resetKey: `${level}|${action}|${supplier}|${search}` });
  const hasFilters = Boolean(search || supplier || action || level !== 'attention');
  const toBuy = filtered.filter((row) => Number(row.suggested_quantity) > 0).length;
  const toMake = filtered.filter((row) => Number(row.sugerido_fabricar) > 0).length;

  const segments = [
    ['attention', 'Requieren atención', counts.critical + counts.warning],
    ['critical', 'Urgentes', counts.critical],
    ['warning', 'A planificar', counts.warning],
    ['ok', 'En nivel adecuado', counts.ok],
    ['all', 'Todos', rows.length],
  ];

  return (
    <ProductionShell
      actions={(
        <div className="dx dx-pantalla-acciones">
          <Boton onClick={() => query.refetch()} disabled={!allowed} cargando={query.isFetching}>
            {!query.isFetching && <RefreshCw size={16} aria-hidden="true" />}
            {query.isFetching ? 'Actualizando…' : 'Actualizar'}
          </Boton>
        </div>
      )}
    >
    <section className="dx dx-resumen faltantes-pantalla">
      {!allowed && <AvisoError titulo="No podés ver los faltantes"
        texto="Necesitás permiso de lectura de producción, stock y compras." />}
      {allowed && query.isPending && <Esqueleto />}
      {allowed && query.isError && <AvisoError titulo="No se pudieron calcular los faltantes"
        texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />}
      {allowed && query.data && <>
        <div className="dx-tarjeta">
          <Filtros
            texto={search}
            onBuscar={setSearch}
            etiqueta="Buscar material o proveedor"
            opciones={segments.map(([valor, nombre, cantidad]) => ({ valor, nombre, cantidad }))}
            valor={level}
            onFiltrar={setLevel}
          />
          <div className="faltantes-filtros">
            {hasProduced && (
              <Campo etiqueta="Cómo se repone" como="select" value={action}
                onChange={(event) => setAction(event.target.value)}>
                <option value="">Comprar y fabricar</option>
                <option value="comprar">Se compra</option>
                <option value="fabricar">Se fabrica</option>
              </Campo>
            )}
            <Campo etiqueta="Proveedor" como="select" value={supplier}
              onChange={(event) => setSupplier(event.target.value)}>
              <option value="">Todos los proveedores</option>
              {suppliers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Campo>
            {hasFilters && (
              <Boton variante="texto"
                onClick={() => { setSearch(''); setSupplier(''); setAction(''); setLevel('attention'); }}>
                Limpiar filtros
              </Boton>
            )}
          </div>

          {!filtered.length && (
            <Vacio
              titulo={rows.length ? 'Nada con estos filtros' : 'Todavía no hay datos para estimar'}
              texto={rows.length
                ? 'Probá con otro estado o limpiá los filtros.'
                : 'Cargá el stock mínimo de tus materiales y registrá consumos.'}
            />
          )}

          {filtered.length > 0 && (
            <>
              <p className="dx-nota faltantes-resumen" role="status">
                {contar(filtered.length, 'material', 'materiales')}
                {toBuy ? ` · ${toBuy} para comprar` : ''}
                {toMake ? ` · ${toMake} para fabricar` : ''}
              </p>
              <div className="dx-tabla-marco">
                <table className="dx-tabla faltantes-tabla">
                  <thead>
                    <tr>
                      <th scope="col">Material</th>
                      <th scope="col">Estado</th>
                      <th scope="col" className="num">Libre</th>
                      <th scope="col" className="num">Alcanza para</th>
                      <th scope="col" className="num">Sugerido</th>
                      <th scope="col">{hasProduced ? 'Origen' : 'Proveedor'}</th>
                      <th scope="col"><span className="dx-solo-lector">Acción</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pager.visible.map((row) => {
                      const haveHistory = row.history_days >= 14;
                      const produced = seFabrica(row);
                      const suggested = Number(produced ? row.sugerido_fabricar : row.suggested_quantity);
                      const buy = !produced && suggested > 0;
                      const make = produced && suggested > 0;
                      const params = new URLSearchParams(produced
                        ? { new: '1', product: row.item_id, quantity: String(Number(row.cantidad_a_ordenar)) }
                        : { item: row.item_id, quantity: String(row.suggested_quantity) });
                      if (!produced && row.supplier_id) params.set('supplier', row.supplier_id);
                      return (
                        <tr key={row.item_id}>
                          <td data-titulo="Material">
                            <strong>{row.item_name}</strong>
                            <small>{row.item_code}</small>
                            <details>
                              <summary>Ver detalle</summary>
                              <dl>
                                <div><dt>Físico</dt><dd>{quantity(row.physical)} {row.unit_symbol}</dd></div>
                                <div><dt>Utilizable</dt><dd>{quantity(row.usable)} {row.unit_symbol}</dd></div>
                                <div><dt>Asignado a órdenes</dt><dd>{quantity(row.reserved)} {row.unit_symbol}</dd></div>
                                {produced && <div><dt>Todavía esperan las órdenes</dt><dd>{quantity(row.pendiente_ordenes)} {row.unit_symbol}</dd></div>}
                                {(!produced || Number(row.pending_purchase) > 0)
                                  && <div><dt>Compra pendiente</dt><dd>{quantity(row.pending_purchase)} {row.unit_symbol}</dd></div>}
                                <div><dt>Mínimo</dt><dd>{quantity(row.minimum_stock)} {row.unit_symbol}</dd></div>
                                <div><dt>Consumo diario</dt><dd>{haveHistory ? `${quantity(row.daily_use)} ${row.unit_symbol}` : 'Historial insuficiente'}</dd></div>
                              </dl>
                              {!buy && !produced && row.alert_level === 'critical' && !Number(row.minimum_stock) && !haveHistory && (
                                <p className="dx-nota">Definí un stock mínimo o registrá consumos para calcular cuánto reponer.</p>
                              )}
                            </details>
                          </td>
                          <td data-titulo="Estado">
                            <Insignia estado={levelState[row.alert_level]}>
                              {levelText[row.alert_level] ?? 'Sin dato'}
                            </Insignia>
                          </td>
                          <td className="num" data-titulo="Libre">{quantity(row.free)} {row.unit_symbol}</td>
                          <td className="num" data-titulo="Alcanza para">
                            {haveHistory && row.days_left != null ? `~${contar(row.days_left, 'día', 'días')}` : 'Sin estimar'}
                          </td>
                          <td className="num" data-titulo="Sugerido">
                            <span>
                              {buy || make ? <strong>{quantity(suggested)} {row.unit_symbol}</strong> : '—'}
                              {produced && Number(row.en_fabricacion) > 0 && (
                                <small>En fabricación: {quantity(row.en_fabricacion)} {row.unit_symbol}</small>
                              )}
                            </span>
                          </td>
                          <td data-titulo={hasProduced ? 'Origen' : 'Proveedor'}>
                            <span>
                              {produced ? 'Se fabrica' : row.supplier_name ?? 'Sin proveedor'}
                              {!produced && row.supplier_name && (
                                <small>Demora {contar(row.lead_time_days, 'día', 'días')}</small>
                              )}
                            </span>
                          </td>
                          <td className="faltantes-accion">
                            {buy && can('compras_ordenes', 'crear') && (
                              <Link className="dx-boton" to={`/purchases/orders?${params}`}
                                aria-label={`Comprar ${row.item_name}`}>
                                <ShoppingCart size={15} aria-hidden="true" /> Comprar
                              </Link>
                            )}
                            {make && can('produccion_ordenes', 'crear') && (
                              <Link className="dx-boton" to={`/production/orders?${params}`}
                                aria-label={`Fabricar ${row.item_name}`}>
                                <Factory size={15} aria-hidden="true" /> Fabricar
                              </Link>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ListPager pager={pager} noun={['material', 'materiales']} />
            </>
          )}
        </div>

        <details className="faltantes-metodo">
          <summary>Cómo se calcula esta estimación</summary>
          <p>Es orientativa: usa las salidas de los últimos 60 días, el stock utilizable libre y el
            mínimo configurado. El consumo diario aparece con al menos 14 días de historial. La
            sugerencia descuenta lo ya pedido y agrega siete días de margen al plazo del proveedor.
            Revisá fecha de entrega, precio y cantidad antes de emitir la compra.</p>
          {hasProduced && (
            <p>Los semielaborados con fórmula se fabrican: la sugerencia suma lo que las órdenes
              abiertas todavía esperan y descuenta lo libre, lo comprado y lo que está en fabricación.
              Sin pedidos, mínimo ni consumo, no se marcan como urgentes.</p>
          )}
        </details>
      </>}
    </section>
    </ProductionShell>
  );
}
