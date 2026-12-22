import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import Campo from '../../../compartido/componentes/Campo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { searchActiveSuppliers } from './items';
import { listExchangeOverview } from '../../../compartido/servicios/costing';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { dinero } from '../../../compartido/utilidades/formato';

export const emptyPurchaseCost = {
  currency: 'ARS',
  usd: '',
  exchangeType: '',
  supplier: null,
};

export default function ItemCostFields({ form, cost, onCostChange, onPesosChange, context, unitSymbol }) {
  const { activeCompanyId, user, can } = useAuth();
  const [supplierSearch, setSupplierSearch] = useState('');
  const [exchangeSearch, setExchangeSearch] = useState('');
  const term = useDebouncedValue(supplierSearch);
  const canReadPurchases = can('costos_materiales', 'ver');
  const canAssociate = canReadPurchases && can('compras_proveedores', 'editar');
  const suppliers = useQuery({
    queryKey: ['item-supplier-options', user?.id, activeCompanyId, term],
    queryFn: () => searchActiveSuppliers(activeCompanyId, term),
    enabled: Boolean(activeCompanyId && canAssociate),
  });
  const exchange = useQuery({
    queryKey: ['exchange-overview', user?.id, activeCompanyId],
    queryFn: () => listExchangeOverview(activeCompanyId),
    enabled: Boolean(activeCompanyId && canReadPurchases),
  });
  const set = (key, value) => onCostChange({ ...cost, [key]: value });
  const supplierOptions = [cost.supplier, ...(suppliers.data ?? [])]
    .filter((entry, index, all) => entry && all.findIndex((other) => other?.id === entry.id) === index);
  const types = (exchange.data ?? []).filter((entry) => entry.active
    && (entry.id === cost.exchangeType || entry.name.toLowerCase().includes(exchangeSearch.toLowerCase().trim())));
  const rate = exchange.data?.find((entry) => entry.id === cost.exchangeType)?.current_rate;
  const primary = context.data;
  const locked = Boolean(primary && !cost.supplier);
  const preview = locked ? form.reference_unit_cost
    : cost.currency === 'USD'
      ? cost.usd !== '' && rate != null ? Number(cost.usd) * Number(rate) : null
      : form.reference_unit_cost !== '' ? form.reference_unit_cost : null;

  return (
    <div className="stk-form">
      <p className="dx-nota">
        Precio por {unitSymbol || 'unidad elegida'}, sin impuestos ni flete. Alimenta las fórmulas y los márgenes.
      </p>

      {primary && (
        <div className="stk-aviso">
          <strong>Proveedor principal: {primary.supplier_name}</strong>
          <p>El costo se actualiza desde su precio en Compras. Si agregás otro proveedor acá, se conserva el principal.</p>
          <Link className="stk-enlace" to="/purchases/suppliers">Ver y editar precios de proveedores</Link>
        </div>
      )}

      {canAssociate && (
        <div className="stk-pares">
          <Campo
            etiqueta="Buscar proveedor"
            type="search"
            maxLength={100}
            value={supplierSearch}
            placeholder="Filtrar por nombre"
            onChange={(event) => setSupplierSearch(event.target.value)}
          />
          <Campo
            etiqueta={primary ? 'Agregar otro proveedor (opcional)' : 'Proveedor (opcional)'}
            como="select"
            value={cost.supplier?.id ?? ''}
            ayuda="Se muestran hasta 30 coincidencias."
            onChange={(event) => set('supplier', supplierOptions.find(
              (entry) => entry.id === event.target.value,
            ) ?? null)}
          >
            <option value="">{suppliers.isFetching ? 'Buscando proveedores…' : 'Sin asociar proveedor'}</option>
            {supplierOptions.filter((entry) => entry.id !== primary?.supplier_id).map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.name}</option>
            ))}
          </Campo>
        </div>
      )}

      {suppliers.error && <p className="stk-error" role="alert">{friendlyError(suppliers.error)}</p>}
      {context.error && <p className="stk-error" role="alert">{friendlyError(context.error)}</p>}
      {!canAssociate && <p className="dx-nota">Podés guardar el costo. Para asociar un proveedor necesitás permiso de edición en Compras.</p>}

      <div className="stk-pares">
        <Campo
          etiqueta="Moneda del costo"
          como="select"
          value={cost.currency}
          disabled={locked}
          onChange={(event) => set('currency', event.target.value)}
        >
          <option value="ARS">Pesos argentinos</option>
          <option value="USD" disabled={!canReadPurchases && cost.currency !== 'USD'}>Dólares estadounidenses</option>
        </Campo>
        {cost.currency === 'ARS' ? (
          <Campo
            etiqueta={`Costo por unidad en pesos ${form.item_type === 'materia_prima' || cost.supplier ? '*' : '(opcional)'}`}
            type="number"
            min="0"
            max="999999999999.99"
            step="0.01"
            required={form.item_type === 'materia_prima' || Boolean(cost.supplier)}
            disabled={locked}
            value={form.reference_unit_cost}
            placeholder="Ej.: 1250.00"
            onChange={(event) => onPesosChange(event.target.value)}
          />
        ) : (
          <Campo
            etiqueta="Costo por unidad en dólares *"
            type="number"
            min="0"
            max="999999999999.99"
            step="0.01"
            required
            disabled={locked}
            value={cost.usd}
            placeholder="Ej.: 2.50"
            onChange={(event) => set('usd', event.target.value)}
          />
        )}
      </div>

      {cost.currency === 'USD' && !locked && (
        <div className="stk-pares">
          <Campo
            etiqueta="Buscar tipo de dólar"
            type="search"
            value={exchangeSearch}
            onChange={(event) => setExchangeSearch(event.target.value)}
            placeholder="Ej.: Oficial, MEP o Blue"
            maxLength={100}
          />
          <Campo
            etiqueta="Tipo de dólar *"
            como="select"
            required
            value={cost.exchangeType}
            onChange={(event) => set('exchangeType', event.target.value)}
          >
            <option value="">Seleccionar tipo de dólar</option>
            {types.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} · {entry.current_rate == null ? 'Sin cotización' : dinero(entry.current_rate)}
              </option>
            ))}
          </Campo>
        </div>
      )}
      {exchange.error && cost.currency === 'USD' && <p className="stk-error" role="alert">{friendlyError(exchange.error)}</p>}
      {cost.currency === 'USD' && !locked && cost.exchangeType && rate == null && (
        <p className="stk-error" role="alert">Cargá una cotización vigente para este tipo de dólar antes de guardar.</p>
      )}

      <div className="stk-aviso" aria-live="polite">
        <span>{cost.supplier ? 'Costo del proveedor en pesos: ' : 'Costo de referencia en pesos: '}</span>
        <strong>{preview == null || preview === '' ? 'sin costo definido' : dinero(preview)}</strong>
        {cost.currency === 'USD' && !locked && <p>Se actualiza cuando cambia la cotización.</p>}
      </div>
      {cost.supplier && !primary && <p className="dx-nota">Al guardar, este proveedor queda como principal y el precio aparece en su catálogo.</p>}
    </div>
  );
}
