import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import { lotLabel } from '../../../compartido/utilidades/display';
import { cantidad, dinero } from '../../../compartido/utilidades/formato';
import { listStockLots } from '../../stock/compartido/stock';
import { loteDe } from './calculoMostrador';

/* Un producto de la venta en una sola fila: cantidad, de dónde sale, descuento e importe. */
export default function RenglonMostrador({
  linea, item, cuenta, deposito, depositos, conStock, politica, companyId, onCambiar, onQuitar, onListo,
}) {
  const nombre = linea.suelto?.descripcion ?? item?.name ?? 'Producto';
  const unidad = linea.suelto?.unidad ?? item?.units?.symbol ?? '';
  const llevaLote = Boolean(conStock && item?.track_lots);
  const lotes = useQuery({
    queryKey: ['sale-lots', companyId, linea.itemId, deposito],
    queryFn: () => listStockLots(companyId, linea.itemId, deposito),
    enabled: Boolean(companyId && llevaLote && deposito),
  });
  const conSaldo = (lotes.data ?? []).filter((lote) => Number(lote.available) > 0);
  const lote = loteDe(linea, deposito, lotes.data ?? []);

  // Propone un lote que alcance; la persona lo puede cambiar. También se actualiza lo que queda de ese lote.
  useEffect(() => {
    if (!llevaLote || !lotes.isSuccess) return;
    const cambios = { lotCode: lote?.code ?? '', lotDeposito: deposito, lotAvailable: Number(lote?.available ?? 0) };
    if (Object.entries(cambios).some(([clave, valor]) => linea[clave] !== valor)) onCambiar(cambios);
  }, [llevaLote, lotes.data, deposito, lote?.code]);

  const puedeDescontar = !linea.suelto && (Number(politica.max_discount_percent) > 0 || politica.can_exceed);
  const pideMotivo = !linea.suelto && politica.can_exceed && Number(linea.discount) > Number(politica.max_discount_percent);

  return (
    <li className="vta-linea">
      <div>
        <strong>{nombre}</strong>
        <span className="dx-sub">
          {linea.suelto ? 'Sin cargar' : item?.code}
          {cuenta.unitario != null && ` · ${dinero(cuenta.unitario)} por ${unidad || 'unidad'}`}
          {conStock && !linea.suelto && !item?.infinite_stock && cuenta.hay != null && ` · hay ${cantidad(cuenta.hay)}`}
        </span>
        {cuenta.error && <span className="dx-sub dx-error" role="alert">{cuenta.error}</span>}
      </div>
      <strong className="dx-cifra">{cuenta.unitario == null ? '—' : dinero(cuenta.total)}</strong>
      <Boton variante="texto" aria-label={`Quitar ${nombre}`} onClick={onQuitar}><Trash2 size={16} aria-hidden="true" /></Boton>
      <label>
        <span>Cantidad{unidad && ` (${unidad})`}</span>
        <input type="number" min="0" step="any" value={linea.quantity} aria-label={`Cantidad de ${nombre}`}
          onFocus={(evento) => evento.target.select()}
          onKeyDown={(evento) => { if (evento.key === 'Enter') { evento.preventDefault(); onListo(); } }}
          onChange={(evento) => onCambiar({ quantity: evento.target.value })} />
      </label>
      {conStock && !linea.suelto && depositos.length > 1 && (
        <label className="ancho">
          <span>Sale de</span>
          <select value={deposito} aria-label={`Depósito de ${nombre}`}
            onChange={(evento) => onCambiar({ warehouseId: evento.target.value }, true)}>
            {depositos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      )}
      {llevaLote && (
        <label className="ancho">
          <span>Lote</span>
          <select value={linea.lotCode ?? ''} aria-label={`Lote de ${nombre}`} onChange={(evento) => {
            const nuevo = conSaldo.find((l) => l.code === evento.target.value);
            onCambiar({ lotCode: evento.target.value, lotDeposito: deposito, lotAvailable: Number(nuevo?.available ?? 0), loteManual: true });
          }}>
            {!conSaldo.length && <option value="">Sin lotes acá</option>}
            {conSaldo.map((l) => <option key={l.id} value={l.code}>{lotLabel(l.code)} · {cantidad(l.available)}</option>)}
          </select>
        </label>
      )}
      {puedeDescontar && (
        <label>
          <span>Descuento %</span>
          <input type="number" min="0" max="99.99" step="0.01" placeholder="0" value={linea.discount}
            aria-label={`Descuento de ${nombre}`} onChange={(evento) => onCambiar({ discount: evento.target.value })} />
        </label>
      )}
      {pideMotivo && (
        <label className="vta-motivo">
          <span>Motivo del descuento</span>
          <input maxLength={200} value={linea.discountReason} onChange={(evento) => onCambiar({ discountReason: evento.target.value })} />
        </label>
      )}
    </li>
  );
}
