import { useEffect, useRef, useState } from "react";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import Fila from "../../../compartido/componentes/Fila";
import Insignia from "../../../compartido/componentes/Insignia";
import { cantidad, fecha } from "../../../compartido/utilidades/formato";
import { etapasDe } from "./etapas";
import { atrasada, nombrePaso, situacionOrden } from "./situacionOrden";
import { unidadDeCarga } from "../compartido/unidadCarga";

const TONO = { en_proceso: "atencion", terminada: "bien", cancelada: "urgente" };

/*
 * Filas de la lista. Cada familia ocupa una sola fila, la orden principal; sus etapas se
 * despliegan debajo. filas: [{ clave, principal, hijas }]; hijas son las que coinciden aunque
 * la principal no coincida.
 */
export default function JobFamilies({ filas, jobs, items, elegida, hoy, onElegir, resetKey }) {
  const [abiertas, setAbiertas] = useState(() => new Set());
  const enfocada = useRef(null);
  const nombres = new Map(items.map((item) => [item.id, item]));
  const pager = usePagedList(filas, { pageSize: 10, resetKey });

  // Al llegar desde un aviso o desde otra pantalla: ir a la página de la orden elegida.
  const posicion = filas.findIndex((fila) => fila.clave === elegida
    || fila.principal.id === elegida
    || fila.familia.some((orden) => orden.id === elegida));
  useEffect(() => {
    if (!elegida || posicion < 0 || enfocada.current === elegida) return;
    enfocada.current = elegida;
    pager.setPage(Math.floor(posicion / pager.size));
  }, [elegida, posicion]);

  function renglon(orden, etapa = false) {
    const item = nombres.get(orden.product_id);
    const situacion = situacionOrden(orden);
    const tarde = atrasada(orden, hoy);
    const vivas = etapasDe(orden, jobs).filter((hija) => hija.status !== "cancelada");
    const faltan = orden.status === "pendiente" || orden.status === "en_proceso" ? situacion.pendientes.length : 0;
    return (
      <Fila
        key={orden.id}
        titulo={`OF ${orden.number} · ${item?.name ?? "Producto"}`}
        detalle={(
          <>
            {cantidad(orden.planned_quantity, { unidad: unidadDeCarga(orden.load_unit, item) })}
            {orden.due_on && (
              <span className={tarde ? "orden-error" : undefined}>
                {" · "}{tarde ? "Atrasada, era el " : "Entrega "}{fecha(orden.due_on)}
              </span>
            )}
            {faltan > 0 && ` · faltan ${faltan} ${faltan === 1 ? "material" : "materiales"}`}
            {!etapa && vivas.length > 0
              && ` · ${vivas.filter((hija) => hija.status === "terminada").length} de ${vivas.length} etapas`}
          </>
        )}
        fin={<Insignia estado={tarde ? "urgente" : TONO[orden.status]}>{nombrePaso(orden, situacion)}</Insignia>}
        seleccionada={orden.id === elegida}
        onClick={() => onElegir(orden.id)}
      />
    );
  }

  return (
    <>
      <ul className="orden-lista">
        {pager.visible.map(({ clave, principal, familia, coinciden }) => {
          const hijas = familia.filter((orden) => orden.id !== principal.id);
          const abierta = abiertas.has(clave);
          const visibles = hijas
            .filter((orden) => abierta || orden.id === elegida || coinciden.has(orden.id))
            .sort((a, b) => a.number - b.number);
          return (
            <li key={clave}>
              {renglon(principal)}
              {hijas.length > 0 && (
                <button type="button" className="orden-enlace orden-etapas-boton" aria-expanded={abierta}
                  onClick={() => setAbiertas((actual) => {
                    const siguiente = new Set(actual);
                    if (!siguiente.delete(clave)) siguiente.add(clave);
                    return siguiente;
                  })}>
                  {abierta ? "Ocultar etapas" : `Ver etapas (${hijas.length})`}
                </button>
              )}
              {visibles.length > 0 && (
                <ul className="orden-lista-etapas">
                  {visibles.map((orden) => <li key={orden.id}>{renglon(orden, true)}</li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <ListPager pager={pager} noun={["orden", "órdenes"]} sizes={[10, 25, 50]} />
    </>
  );
}
