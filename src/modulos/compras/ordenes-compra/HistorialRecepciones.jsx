import { useQuery } from '@tanstack/react-query';
import Dialogo from '../../../compartido/componentes/Dialogo';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { lotLabel } from '../../../compartido/utilidades/display';
import { cantidad, fechaHora } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { listPurchaseReceipts } from '../compartido/purchases';

export default function HistorialRecepciones({ order, onClose }) {
  const { activeCompanyId, user } = useAuth();
  const query = useQuery({
    queryKey: ['purchase-receipts', user?.id, activeCompanyId, order.id],
    queryFn: () => listPurchaseReceipts(activeCompanyId, order.id),
    enabled: Boolean(activeCompanyId),
  });
  const pager = usePagedList(query.data ?? [], { pageSize: 5 });
  const lineOf = (number) => (order.lines ?? []).find((line) => line.line_no === number);

  return (
    <Dialogo abierto titulo={`Recepciones · Orden Nº ${order.number}`} descripcion={order.supplier_name} onCerrar={onClose}>
      {query.error && <p role="alert" className="cmp-error">{friendlyError(query.error)}</p>}
      {query.isPending && <p className="dx-nota">Buscando recepciones…</p>}
      {!query.isPending && !query.error && !query.data?.length && (
        <p className="dx-nota">Todavía no hay entregas registradas.</p>
      )}
      <ul className="cmp-filas">
        {pager.visible.map((receipt) => (
          <li key={receipt.id}>
            <strong>{fechaHora(receipt.created_at)}</strong> · {receipt.note}
            <details className="cmp-plegable">
              <summary>Ver lo que entró ({(receipt.lines ?? []).length})</summary>
              {(receipt.lines ?? []).map((line) => (
                <small className="cmp-sub" key={line.line_no}>
                  {lineOf(line.line_no)?.item_name ?? `Línea ${line.line_no}`} · {cantidad(line.quantity, { unidad: lineOf(line.line_no)?.unit_symbol })}
                  {' '}· depósito {line.warehouse_code}
                  {line.lot_code ? ` · lote ${lotLabel(line.lot_code)}` : ''}
                </small>
              ))}
            </details>
          </li>
        ))}
      </ul>
      <ListPager pager={pager} noun={['recepción', 'recepciones']} sizes={[5, 10, 25]} />
    </Dialogo>
  );
}
