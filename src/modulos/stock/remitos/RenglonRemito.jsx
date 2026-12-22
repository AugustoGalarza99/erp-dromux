import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { lotLabel } from '../../../compartido/utilidades/display';
import { listStockLots } from '../compartido/stock';
import { listProductionBalances } from '../../produccion/compartido/production';
import { formatQuantity } from '../compartido/stockNumber';
import { itemTypeLabels } from '../items/itemTypes';

export const newLine = (itemId = '', quantity = '', warehouseId = '', lotCode = '') => ({
  key: crypto.randomUUID(),
  itemId,
  warehouseId,
  lotCode,
  quantity,
  search: '',
});
export const validAmount = (value) =>
  /^\d+(?:\.\d{1,6})?$/.test(String(value)) && Number(value) > 0 && Number(value) < 1000000000000;

export function lineaIncompleta(line, permitidos, items) {
  return !permitidos.some((item) => item.id === line.itemId)
    || !line.warehouseId
    || !validAmount(line.quantity)
    || (items.find((item) => item.id === line.itemId)?.track_lots && !line.lotCode);
}

/* Un renglón de remito: material, depósito, lote y cantidad, con el disponible a la vista. */
export default function RenglonRemito({ companyId, line, index, items, warehouses, onUpdate, onRemove }) {
  const item = items.find((entry) => entry.id === line.itemId);
  const balanceQuery = useQuery({
    queryKey: ['delivery-balance', companyId, line.itemId],
    queryFn: () => listProductionBalances(companyId, [line.itemId]),
    enabled: Boolean(companyId && line.itemId),
  });
  const lotsQuery = useQuery({
    queryKey: ['delivery-lots', companyId, line.itemId, line.warehouseId],
    queryFn: () => listStockLots(companyId, line.itemId, line.warehouseId),
    enabled: Boolean(companyId && item?.track_lots && line.warehouseId),
  });
  const available = item?.infinite_stock
    ? Infinity
    : item?.track_lots
      ? Number((lotsQuery.data ?? []).find((lot) => lot.code === line.lotCode)?.available ?? 0)
      : Number(
          (balanceQuery.data ?? []).find((row) => row.warehouse_id === line.warehouseId)
            ?.quantity ?? 0,
        );
  const choices = items.filter((entry) =>
    `${entry.code} ${entry.name}`.toLowerCase().includes(line.search.toLowerCase()),
  );
  if (item && !choices.some((entry) => entry.id === item.id)) choices.unshift(item);

  return (
    <fieldset className="stk-renglon">
      <legend>
        Renglón {index + 1}{item ? ` · ${itemTypeLabels[item.item_type]}` : ''}
      </legend>
      <div>
        <div className="stk-pares">
          <Campo
            etiqueta="Buscar"
            type="search"
            value={line.search}
            placeholder="Filtrar por nombre o código"
            onChange={(event) => onUpdate({ search: event.target.value })}
          />
          <Campo
            etiqueta="Material o producto"
            como="select"
            required
            value={line.itemId}
            onChange={(event) =>
              onUpdate({
                itemId: event.target.value,
                warehouseId: '',
                lotCode: '',
                quantity: '',
              })
            }
          >
            <option value="">Seleccionar…</option>
            {choices.map((entry) => (
              <option value={entry.id} key={entry.id}>
                {entry.code} · {entry.name}
              </option>
            ))}
          </Campo>
        </div>
        <div className="stk-pares">
          <Campo
            etiqueta="Depósito de origen"
            como="select"
            required
            value={line.warehouseId}
            onChange={(event) => onUpdate({ warehouseId: event.target.value, lotCode: '' })}
          >
            <option value="">Seleccionar…</option>
            {warehouses.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </Campo>
          <Campo
            etiqueta={`Cantidad (${item?.units?.symbol || 'unidad'})`}
            required
            type="number"
            min="0.000001"
            step="0.000001"
            value={line.quantity}
            onChange={(event) => onUpdate({ quantity: event.target.value })}
          />
        </div>
        {item?.track_lots && (
          <Campo
            etiqueta="Lote de salida"
            como="select"
            required
            value={line.lotCode}
            onChange={(event) => onUpdate({ lotCode: event.target.value })}
          >
            <option value="">Seleccionar lote…</option>
            {(lotsQuery.data ?? [])
              .filter((lot) => Number(lot.available) > 0)
              .map((lot) => (
                <option key={lot.id} value={lot.code}>
                  {lotLabel(lot.code)} · {formatQuantity(lot.available)} disponibles
                </option>
              ))}
          </Campo>
        )}
        {line.warehouseId && item && (
          <p className={Number(line.quantity) > available ? 'stk-falta' : 'stk-hay'}>
            {item.infinite_stock
              ? 'Stock infinito'
              : (balanceQuery.isPending || lotsQuery.isFetching)
                ? 'Calculando disponible…'
                : Number(line.quantity) > available
                  ? `Stock insuficiente: pedís ${formatQuantity(String(line.quantity))} y hay ${formatQuantity(available.toFixed(6))} ${item.units?.symbol ?? ''}`
                  : `Disponible: ${formatQuantity(available.toFixed(6))} ${item.units?.symbol ?? ''}`}
          </p>
        )}
        {(balanceQuery.error || lotsQuery.error) && (
          <p className="stk-falta" role="alert">
            {friendlyError(balanceQuery.error || lotsQuery.error)}
          </p>
        )}
        <Boton variante="texto" aria-label={`Quitar renglón ${index + 1}`} onClick={onRemove}>
          <Trash2 size={16} aria-hidden="true" /> Quitar
        </Boton>
      </div>
    </fieldset>
  );
}
