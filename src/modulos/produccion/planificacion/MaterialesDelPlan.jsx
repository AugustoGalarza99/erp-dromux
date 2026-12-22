import { useState } from "react";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { formatQuantity } from "../../stock/compartido/stockNumber";

function Lista({ lineas, byId }) {
  const paginas = usePagedList(lineas, { pageSize: 10 });
  return (
    <>
      <ul className="plan-lineas">
        {paginas.visible.map((linea) => (
          <li key={linea.component_id}>
            <span>{byId[linea.component_id]?.name ?? "Material"}</span>
            <span>{formatQuantity(linea.quantity)} {byId[linea.component_id]?.units?.symbol}</span>
          </li>
        ))}
      </ul>
      <ListPager pager={paginas} noun={["material", "materiales"]} sizes={[10, 25, 50]} />
    </>
  );
}

/* Materiales guardados con el plan: plegados, y la lista se arma recién al abrirlos. */
export default function MaterialesDelPlan({ lineas, byId }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <details onToggle={(evento) => setAbierto(evento.currentTarget.open)}>
      <summary>Materiales previstos ({lineas.length})</summary>
      {abierto && <Lista lineas={lineas} byId={byId} />}
    </details>
  );
}
