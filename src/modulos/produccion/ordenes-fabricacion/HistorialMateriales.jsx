import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import Boton from "../../../compartido/componentes/Boton";
import { contar } from "../../../compartido/utilidades/plural";
import { cantidad, fechaHora } from "../../../compartido/utilidades/formato";
import { lotLabel } from "../../../compartido/utilidades/display";
import { EPS } from "./situacionOrden";

/* Entregas y devoluciones, lo más reciente primero y paginado. Plegado. */
export default function HistorialMateriales({ orden, items, puedeDevolver, onDevolver }) {
  const eventos = [...(orden.production_job_events ?? [])]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const pager = usePagedList(eventos, { pageSize: 10, resetKey: orden.id });
  const nombres = new Map(items.map((item) => [item.id, item.name]));
  const devuelto = new Map();
  for (const evento of eventos) {
    if (evento.kind !== "devolucion") continue;
    devuelto.set(evento.issue_id, (devuelto.get(evento.issue_id) ?? 0) + Number(evento.quantity));
  }

  return (
    <details className="orden-plegable">
      <summary>Historial de materiales ({contar(eventos.length, "movimiento", "movimientos")})</summary>
      {eventos.length === 0 && <p className="dx-nota">Todavía no se entregaron materiales.</p>}
      <ul className="orden-historial">
        {pager.visible.map((evento) => {
          const abierto = evento.kind === "entrega"
            ? Number(evento.quantity) - (devuelto.get(evento.id) ?? 0)
            : 0;
          const material = nombres.get(evento.component_id) ?? "Material";
          return (
            <li key={evento.id}>
              <div>
                <strong>
                  {evento.kind === "entrega" ? "Entregado" : "Devuelto"} · {material} · {cantidad(evento.quantity)}
                </strong>
                <small>
                  {[evento.lot_code && `Lote ${lotLabel(evento.lot_code)}`, evento.note, fechaHora(evento.created_at)]
                    .filter(Boolean).join(" · ")}
                </small>
              </div>
              {abierto > EPS && orden.status === "en_proceso" && puedeDevolver && (
                <Boton variante="texto" onClick={() => onDevolver(evento, material, abierto)}>
                  Devolver
                </Boton>
              )}
            </li>
          );
        })}
      </ul>
      <ListPager pager={pager} noun={["movimiento", "movimientos"]} sizes={[10, 25, 50]} />
    </details>
  );
}
