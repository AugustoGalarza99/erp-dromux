import ListPager from '../../../compartido/componentes/ListPager';
import { lotLabel } from '../../../compartido/utilidades/display';

/* Resumen antes de emitir. pager es el de las filas; efecto explica qué pasa con el stock. */
export default function RevisionRemito({ encabezado, pager, total, efecto }) {
  return (
    <section className="delivery-review" aria-label="Resumen de la entrega">
      <h3>Revisá antes de emitir</h3>
      <p>{encabezado}</p>
      <ul>
        {pager.visible.map((row) => (
          <li key={row.key}>
            <span>
              <strong>{row.name}</strong>
              <small>{[row.warehouse, row.lot && `Lote ${lotLabel(row.lot)}`].filter(Boolean).join(' · ')}</small>
            </span>
            <strong>{row.quantity}</strong>
          </li>
        ))}
      </ul>
      {total > pager.size && <ListPager pager={pager} noun={['renglón', 'renglones']} sizes={[25, 50, 100]} />}
      <p className="delivery-review-effect">{efecto}</p>
    </section>
  );
}
