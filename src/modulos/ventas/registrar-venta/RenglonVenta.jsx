import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import { lotLabel } from '../../../compartido/utilidades/display';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { listStockLots } from '../../stock/compartido/stock';
import { discountOf, finalPrice, lineTotal } from './calculoVenta';

/*
 * Un producto de la venta: cantidad, depósito, lote y descuento, con lo que hay y lo que suma.
 * Sin el módulo Stock (conStock en falso) no se piden depósito ni lote.
 */
export default function RenglonVenta({
  line, numero, products, item, base, listName, tax, sumaIva, policy, warehouses, companyId, conStock, balance,
  onChange, onRemove, disabledRemove,
}) {
  const lotsQuery = useQuery({
    queryKey: ['sale-lots', companyId, line.itemId, line.warehouseId],
    queryFn: () => listStockLots(companyId, line.itemId, line.warehouseId),
    enabled: !!(companyId && conStock && item?.track_lots && line.warehouseId),
  });
  const lots = (lotsQuery.data ?? []).filter((lot) => Number(lot.available) > 0);
  const available = item?.infinite_stock ? Infinity : item?.track_lots
    ? Number(lots.find((lot) => lot.code === line.lotCode)?.available ?? 0)
    : Number(balance ?? 0);
  const required = Number(line.quantity);
  const enough = line.warehouseId && available >= required && required > 0;
  const discount = discountOf(line);
  const overCap = discount > Number(policy.max_discount_percent ?? 0);
  const canDiscount = Number(policy.max_discount_percent ?? 0) > 0 || policy.can_exceed;
  const unit = finalPrice(base, line);

  return (
    <li className="dx-bloque">
      <div className="dx-renglon">
        <label>
          Producto {numero}
          <select
            required
            value={line.itemId}
            onChange={(event) => onChange({ itemId: event.target.value, warehouseId: '', lotCode: '', lotAvailable: 0 })}
          >
            <option value="">Seleccionar producto…</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>{product.code} · {product.name}</option>
            ))}
          </select>
        </label>
        <Boton variante="texto" disabled={disabledRemove} aria-label={`Quitar el producto ${numero}`} onClick={onRemove}>
          <Trash2 size={16} aria-hidden="true" />
        </Boton>
      </div>
      {item && (
        <>
          <div className="dx-pares">
            <label>
              Cantidad ({item.units?.symbol ?? 'unidad'})
              <input required type="number" min="0.000001" step="0.000001" max="999999999999"
                value={line.quantity} onChange={(event) => onChange({ quantity: event.target.value })} />
            </label>
            {conStock && (
              <label>
                Depósito de salida
                <select required value={line.warehouseId}
                  onChange={(event) => onChange({ warehouseId: event.target.value, lotCode: '', lotAvailable: 0 })}>
                  <option value="">Seleccionar…</option>
                  {warehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                  ))}
                </select>
              </label>
            )}
            {conStock && item.track_lots && (
              <label>
                Lote a entregar
                <select required value={line.lotCode}
                  onChange={(event) => {
                    const chosen = lots.find((lot) => lot.code === event.target.value);
                    onChange({ lotCode: event.target.value, lotAvailable: Number(chosen?.available ?? 0) });
                  }}>
                  <option value="">Seleccionar lote…</option>
                  {lots.map((lot) => (
                    <option key={lot.id} value={lot.code}>{lotLabel(lot.code)} · {cantidad(lot.available)} disponibles</option>
                  ))}
                </select>
              </label>
            )}
            {base != null && canDiscount && (
              <label>
                Descuento (%) · {policy.can_exceed ? 'hasta' : 'máximo'} {policy.max_discount_percent} %{policy.can_exceed ? ' sin motivo' : ''}
                <input type="number" min="0" max="99.99" step="0.01" inputMode="decimal" placeholder="0"
                  aria-invalid={overCap && !policy.can_exceed ? true : undefined}
                  value={line.discount} onChange={(event) => onChange({ discount: event.target.value })} />
              </label>
            )}
            {overCap && policy.can_exceed && (
              <label>
                Motivo del descuento
                <input required minLength={3} maxLength={200} value={line.discountReason}
                  onChange={(event) => onChange({ discountReason: event.target.value })} />
              </label>
            )}
          </div>
          <div className="dx-renglon">
            <div>
              {conStock && (
                <span className={line.warehouseId && !enough ? 'dx-error' : 'dx-nota'}>
                  {!line.warehouseId ? 'Elegí un depósito' : item.infinite_stock ? 'Stock sin límite'
                    : `${cantidad(available.toFixed(6))} disponibles${enough ? '' : ' · No alcanza'}`}
                </span>
              )}
              <span className="dx-sub">
                {base == null ? 'Sin precio de venta' : (
                  <>
                    {listName ? `Lista ${listName}` : 'Precio del producto'} · {dinero(base)} por {item.units?.symbol ?? 'unidad'}
                    {discount > 0 ? ` − ${discount} % = ${dinero(unit)}` : ''}
                    {tax != null ? ` · IVA ${tax} % (${sumaIva ? 'se suma al total' : 'informativo, no se suma'})` : ''}
                  </>
                )}
              </span>
            </div>
            {unit != null && <strong className="dx-cifra">{dinero(lineTotal(line.quantity, unit))}</strong>}
          </div>
        </>
      )}
    </li>
  );
}
