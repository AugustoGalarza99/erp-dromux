import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { cantidad } from "../../../compartido/utilidades/formato";
import { unidadDeCarga } from "../compartido/unidadCarga";

/*
 * Al crear una orden: casilla para crear también las órdenes de semielaborados y vista previa
 * de lo que se va a crear.
 */
export default function StagesPreview({ query, items, checked, onChange }) {
  const stages = query.data ?? [];
  const itemById = new Map(items.map((item) => [item.id, item]));
  const pager = usePagedList(stages, { pageSize: 10, resetKey: String(stages.length) });

  // Base sin el cambio 011, o fórmula sin semielaborados fabricables: no hay nada que ofrecer.
  if (query.data === null || (!query.isError && !query.isPending && !stages.length)) return null;

  return (
    <section className="orden-bloque" aria-label="Etapas">
      <label className="dx-casilla">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
        Crear también las órdenes de semielaborados
        {stages.length > 0 && ` (${stages.length})`}
      </label>
      {checked && query.isPending && <p className="dx-nota">Calculando etapas…</p>}
      {checked && query.isError && (
        <p className="orden-error" role="alert">
          {friendlyError(query.error)} Podés desmarcar la casilla para crear solo la orden principal.
        </p>
      )}
      {checked && stages.length > 0 && (
        <details className="orden-plegable" open={stages.length <= 6 || undefined}>
          <summary>Se crearán {stages.length + 1} órdenes: la principal y {stages.length} de semielaborados</summary>
          <ul className="orden-historial">
            {pager.visible.map((stage) => {
              const item = itemById.get(stage.product_id);
              const parent = stage.parent ? stages.find((entry) => entry.index === stage.parent) : null;
              return (
                <li key={stage.index}>
                  <div>
                    <strong>{item?.name ?? "Semielaborado"}</strong>
                    <small>
                      A fabricar {cantidad(stage.planned, { unidad: unidadDeCarga(stage.load_unit, item) })}
                      {parent ? ` · para ${itemById.get(parent.product_id)?.name ?? "otra etapa"}` : " · para la orden principal"}
                    </small>
                  </div>
                </li>
              );
            })}
          </ul>
          <ListPager pager={pager} noun={["etapa", "etapas"]} sizes={[10, 25, 50]} />
        </details>
      )}
      <p className="dx-nota">
        Cada etapa fabrica la cantidad completa que pide su orden madre. Lo que se fabrique queda reservado para ella.
      </p>
    </section>
  );
}
