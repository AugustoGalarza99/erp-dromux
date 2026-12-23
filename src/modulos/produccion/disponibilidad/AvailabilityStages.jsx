import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { part } from './availabilityFormat';

/* Etapas de semielaborados que habría que fabricar, en el orden del árbol de la fórmula. */
export default function AvailabilityStages({ stages }) {
  const pager = usePagedList(stages, { pageSize: 10, resetKey: String(stages.length) });
  const byIndex = new Map(stages.map((stage) => [stage.indice, stage]));

  if (!stages.length) return null;

  return (
    <details className="alcanza-etapas" open={stages.length <= 6 || undefined}>
      <summary>
        <span>Etapas de semielaborados a fabricar: <strong>{stages.length}</strong></span>
      </summary>
      <ul>
        {pager.visible.map((stage) => (
          <li key={stage.indice}>
            <div>
              <strong>{stage.nombre}</strong>
              <small>
                A fabricar {part(stage.a_fabricar)} {stage.unidad_carga || stage.unidad}
                {' · para '}
                {stage.madre ? byIndex.get(stage.madre)?.nombre ?? 'otra etapa' : 'el producto elegido'}
                {Number(stage.libre) > 0
                  && ` · Hay ${part(stage.libre)} ${stage.unidad} libres; en este cálculo no se usan`}
              </small>
            </div>
          </li>
        ))}
      </ul>
      <ListPager pager={pager} noun={['etapa', 'etapas']} sizes={[10, 25, 50]} />
    </details>
  );
}
