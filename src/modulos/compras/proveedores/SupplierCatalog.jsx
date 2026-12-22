import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Pencil, Plus, ShoppingCart, Star, TrendingUp, X } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Paginas from '../../../compartido/componentes/Paginas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, porcentaje } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { findPurchaseItems, listSupplierCatalog } from '../compartido/purchases';
import { typeNames } from '../compartido/supplierUi';

/* Precios cargados: de un proveedor, o de un material comparando proveedores. */
function SupplierQuoteRows({ rows, comparison = false, onAction, onPreferred }) {
  const { can } = useAuth();
  const navigate = useNavigate();

  return (
    <ul className="cmp-filas">
      {rows.map((quote) => {
        const supplier = { id: quote.supplier_id, name: quote.supplier_name, active: quote.supplier_active };
        const editable = can('compras_proveedores', 'editar') && quote.supplier_active && quote.item_active;
        const name = comparison ? quote.supplier_name : quote.item_name;
        const buyable = can('compras_proveedores', 'crear') && quote.supplier_active && quote.item_active
          && quote.unit_cost_ars != null;

        return (
          <li key={`${quote.supplier_id}:${quote.item_id}`} className="cmp-precio">
            <div>
              <strong>{name}</strong>
              <small className="cmp-sub">
                {quote.item_code} · {comparison ? quote.item_name : typeNames[quote.item_type]}
                {quote.supplier_sku ? ` · código del proveedor ${quote.supplier_sku}` : ''}
                {!quote.supplier_active ? ' · Proveedor inactivo' : ''}
                {!quote.item_active ? ' · Inactivo' : ''}
              </small>
              <span className="cmp-insignias">
                {quote.preferred && <Insignia estado="bien">Proveedor principal</Insignia>}
                {quote.is_best_price && <Insignia>Menor costo</Insignia>}
              </span>
            </div>
            <div className="cmp-precio-valor">
              <strong>{quote.unit_cost_ars == null ? 'Falta cotización del dólar' : dinero(quote.unit_cost_ars)}</strong>
              <small className="cmp-sub">por {quote.unit_symbol}</small>
              {(quote.currency_code === 'USD' || Number(quote.adjustment_percent) !== 0) && (
                <small className="cmp-sub">
                  Base {dinero(quote.unit_price, { moneda: quote.currency_code })}
                  {Number(quote.adjustment_percent) !== 0 ? ` · ajuste ${porcentaje(quote.adjustment_percent)}` : ''}
                  {quote.currency_code === 'USD'
                    ? ` · dólar ${quote.exchange_rate_type} ${quote.exchange_rate == null ? 'sin cotización vigente' : dinero(quote.exchange_rate)}`
                    : ''}
                </small>
              )}
            </div>
            <MasAcciones etiqueta="Opciones" grupos={[
              [
                editable && { nombre: 'Editar precio', icono: <Pencil size={16} />, onClick: () => onAction('quote', supplier, quote) },
                editable && { nombre: 'Ajustar %', icono: <TrendingUp size={16} />, onClick: () => onAction('adjust', supplier, quote) },
                editable && !quote.preferred && {
                  nombre: 'Elegir como principal', icono: <Star size={16} />, onClick: () => onPreferred(quote),
                  apagada: quote.unit_cost_ars == null ? 'Falta la cotización del dólar' : undefined,
                },
              ],
              [
                !comparison && { nombre: 'Comparar proveedores', icono: <ArrowLeftRight size={16} />, onClick: () => onAction('compare', supplier, quote) },
                buyable && { nombre: 'Comprar', icono: <ShoppingCart size={16} />,
                  onClick: () => navigate(`/purchases/orders?supplier=${quote.supplier_id}&item=${quote.item_id}`) },
              ],
              [can('compras_proveedores', 'editar') && {
                nombre: 'Quitar relación', icono: <X size={16} />, destructiva: true, onClick: () => onAction('remove', supplier, quote),
                apagada: quote.preferred ? 'Elegí antes otro proveedor principal' : undefined,
              }],
            ]} />
          </li>
        );
      })}
    </ul>
  );
}

export function SupplierCatalog({ supplier, onAction, onPreferred }) {
  const { activeCompanyId, user, can } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const term = useDebouncedValue(search);
  const query = useQuery({
    queryKey: ['supplier-catalog', user?.id, activeCompanyId, supplier.id, null, term, page],
    queryFn: () => listSupplierCatalog(activeCompanyId, supplier.id, null, term, page),
    enabled: Boolean(activeCompanyId),
  });
  const rows = query.data ?? [];

  return (
    <section className="cmp-bloque">
      <div className="cmp-cabeza">
        <div>
          <h3>Lo que te vende</h3>
          <p className="dx-nota">Precios por unidad de stock, sin impuestos ni flete.</p>
        </div>
        {supplier.active && can('compras_proveedores', 'editar') && (
          <div className="cmp-botones">
            <Boton onClick={() => onAction('adjust', supplier)}>
              <TrendingUp size={16} aria-hidden="true" /> Ajustar todos los precios
            </Boton>
            <Boton onClick={() => onAction('quote', supplier)}>
              <Plus size={16} aria-hidden="true" /> Agregar material
            </Boton>
          </div>
        )}
      </div>
      <Filtros texto={search} etiqueta="Buscar por nombre o código" onBuscar={(value) => { setSearch(value); setPage(0); }} />
      {query.isPending && <p className="dx-nota">Buscando precios…</p>}
      {query.error && <p className="cmp-error" role="alert">{friendlyError(query.error)}</p>}
      {!query.isPending && !query.error && !rows.length && (
        <p className="dx-nota">
          {search ? 'No hay materiales con ese texto.' : 'Todavía no cargaste lo que te vende. Usá «Agregar material».'}
        </p>
      )}
      <SupplierQuoteRows rows={rows} onAction={onAction} onPreferred={onPreferred} />
      <Paginas pagina={page} total={rows[0]?.total_count ?? 0} onCambiar={setPage} nombre={['precio', 'precios']} />
    </section>
  );
}

export function SupplierComparison({ selected, onSelected, onAction, onPreferred }) {
  const { activeCompanyId, user } = useAuth();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const term = useDebouncedValue(search);
  const materials = useQuery({
    queryKey: ['purchase-items', user?.id, activeCompanyId, term, null],
    queryFn: () => findPurchaseItems(activeCompanyId, term),
    enabled: Boolean(activeCompanyId),
  });
  const query = useQuery({
    queryKey: ['supplier-catalog', user?.id, activeCompanyId, null, selected?.id, '', page],
    queryFn: () => listSupplierCatalog(activeCompanyId, null, selected.id, '', page),
    enabled: Boolean(activeCompanyId && selected),
  });
  const choices = [selected, ...(materials.data ?? [])].filter((entry, index, all) => entry
    && all.findIndex((option) => option?.id === entry.id) === index);
  const rows = query.data ?? [];

  return (
    <section className="dx-tarjeta cmp-bloque">
      <p className="dx-nota">
        Elegí un material y compará proveedores por costo en pesos. El menor costo no incluye flete, impuestos ni condiciones.
      </p>
      <div className="cmp-pares">
        <div className="dx-campo">
          <label htmlFor="comparar-buscar">Buscar material</label>
          <input id="comparar-buscar" value={search} maxLength={100} placeholder="Nombre o código"
            onChange={(event) => setSearch(event.target.value)} />
        </div>
        <div className="dx-campo">
          <label htmlFor="comparar-elegir">Material a comparar</label>
          <select id="comparar-elegir" value={selected?.id ?? ''} onChange={(event) => {
            onSelected(choices.find((item) => item.id === event.target.value) ?? null);
            setPage(0);
          }}>
            <option value="">Seleccionar</option>
            {choices.map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
          </select>
        </div>
      </div>
      {materials.error && <p role="alert" className="cmp-error">{friendlyError(materials.error)}</p>}
      {selected && query.isPending && <p className="dx-nota">Buscando proveedores…</p>}
      {query.error && <p role="alert" className="cmp-error">{friendlyError(query.error)}</p>}
      {selected && !query.isPending && !query.error && !rows.length
        && <p className="dx-nota">Todavía no tiene proveedores asociados.</p>}
      <SupplierQuoteRows rows={rows} comparison onAction={onAction} onPreferred={onPreferred} />
      {selected && <Paginas pagina={page} total={rows[0]?.total_count ?? 0} onCambiar={setPage} nombre={['precio', 'precios']} />}
    </section>
  );
}
