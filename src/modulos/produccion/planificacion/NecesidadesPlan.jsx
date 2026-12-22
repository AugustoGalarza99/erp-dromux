import { useState } from "react";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { contar, segunCantidad } from "../../../compartido/utilidades/plural";
import { formatQuantity } from "../../stock/compartido/stockNumber";

const cantidad = (valor) => (Number.isFinite(valor) ? formatQuantity(valor.toFixed(6)) : "—");

/* Lo que va a pedir el plan: faltantes primero, con búsqueda y páginas (D-007). */
export default function NecesidadesPlan({ lineas, saldos, byId, verStock, calculando, error }) {
  const [buscar, setBuscar] = useState("");
  const [soloFaltantes, setSoloFaltantes] = useState(false);
  const filas = lineas.map((linea) => {
    const saldo = saldos.find((entrada) => entrada.item_id === linea.componentId);
    const libre = Number(saldo?.free ?? 0);
    return {
      ...linea,
      libre,
      reservado: Number(saldo?.reserved ?? 0),
      falta: verStock && !calculando && libre < linea.quantity,
    };
  });
  const faltan = filas.filter((fila) => fila.falta).length;
  const texto = buscar.trim().toLowerCase();
  const visibles = filas
    .filter((fila) => (!soloFaltantes || fila.falta)
      && `${byId[fila.componentId]?.code ?? ""} ${byId[fila.componentId]?.name ?? ""}`.toLowerCase().includes(texto))
    .sort((a, b) => Number(b.falta) - Number(a.falta));
  const paginas = usePagedList(visibles, { pageSize: 10, resetKey: `${buscar}|${soloFaltantes}` });

  return (
    <section className="plan-necesidades" aria-label="Materiales previstos">
      <h3>
        Materiales previstos: {contar(filas.length, "material", "materiales")}
        {faltan > 0 && ` · ${segunCantidad(faltan, "falta", "faltan")} ${faltan}`}
      </h3>
      {error && <p role="alert" className="plan-aviso">{error}</p>}
      {filas.length > 8 && (
        <Filtros
          texto={buscar}
          onBuscar={setBuscar}
          etiqueta="Buscar material"
          opciones={verStock ? [
            { valor: false, nombre: "Todos" },
            { valor: true, nombre: "Con faltante" },
          ] : []}
          valor={soloFaltantes}
          onFiltrar={setSoloFaltantes}
        />
      )}
      <ul className="plan-lineas">
        {paginas.visible.map((fila) => (
          <li key={fila.componentId}>
            <span>
              <strong>{byId[fila.componentId]?.name}</strong>
              <small>
                Necesitás {cantidad(fila.quantity)} {byId[fila.componentId]?.units?.symbol}
                {verStock && !calculando
                  && ` · ${cantidad(fila.libre)} libre · ${cantidad(fila.reservado)} reservado`}
              </small>
            </span>
            {verStock && (calculando
              ? <small>Calculando…</small>
              : <Insignia estado={fila.falta ? "urgente" : "bien"}>{fila.falta ? "Falta stock" : "Alcanza"}</Insignia>)}
          </li>
        ))}
      </ul>
      {!visibles.length && <p className="dx-nota">No hay materiales con ese filtro.</p>}
      <ListPager pager={paginas} noun={["material", "materiales"]} sizes={[10, 25, 50]} />
    </section>
  );
}
