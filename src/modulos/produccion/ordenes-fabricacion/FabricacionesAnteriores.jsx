import CleanupButton from "../../../compartido/componentes/CleanupButton";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { cantidad, dinero, fechaHora } from "../../../compartido/utilidades/formato";

/* Fabricaciones registradas antes de que existieran las órdenes. Plegadas y paginadas. */
export default function FabricacionesAnteriores({ fabricaciones, items, verCostos }) {
  const pager = usePagedList(fabricaciones, { pageSize: 10 });
  if (!fabricaciones.length) return null;
  const nombres = new Map(items.map((item) => [item.id, item.name]));

  return (
    <details className="dx-tarjeta orden-plegable">
      <summary>Fabricaciones anteriores ({fabricaciones.length})</summary>
      <ul className="orden-historial">
        {pager.visible.map((fabricacion) => {
          const nombre = nombres.get(fabricacion.product_id) ?? "Producto";
          return (
            <li key={fabricacion.id}>
              <div>
                <strong>{nombre}</strong>
                <small>
                  {cantidad(fabricacion.quantity)} · {fechaHora(fabricacion.created_at)}
                  {verCostos && ` · Costo registrado ${dinero(fabricacion.estimated_cost)}`}
                </small>
              </div>
              <CleanupButton resource="fabricaciones" id={fabricacion.id} label={nombre} />
            </li>
          );
        })}
      </ul>
      <ListPager pager={pager} noun={["fabricación", "fabricaciones"]} sizes={[10, 25, 50]} />
    </details>
  );
}
