import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import { contar } from "../../../compartido/utilidades/plural";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import { familiasPresentacion } from "./envasado";
import "./envasado.css";

const cantidad = (valor) => formatQuantity(Number(valor ?? 0).toFixed(6));

/*
 * Stock agrupado por producto a granel: cuántas unidades hay de cada presentación y cuánto
 * suman. No se muestra en empresas que no envasan. `accion` agrega botones por producto.
 */
export default function FamiliasPresentacion({ accion = null }) {
  const { activeCompanyId: empresa, user, can } = useAuth();
  const [texto, setTexto] = useState("");
  const [pagina, setPagina] = useState(0);
  const busqueda = useDebouncedValue(texto);
  const consulta = useQuery({
    queryKey: ["familias-presentacion", user?.id, empresa, busqueda, pagina],
    queryFn: () => familiasPresentacion(empresa, busqueda, pagina),
    enabled: Boolean(empresa && can("stock_saldos", "ver")),
    retry: false,
  });
  const filas = consulta.data?.filas ?? [];
  const total = consulta.data?.total ?? 0;
  if (!filas.length && !texto && pagina === 0) return null;

  return (
    <section className="envasado-familias" aria-label="Stock por presentación">
      <h2>Stock por presentación</h2>
      {(total > 10 || texto) && (
        <label>
          Buscar producto
          <input type="search" value={texto} placeholder="Nombre o código"
            onChange={(event) => { setTexto(event.target.value); setPagina(0); }} />
        </label>
      )}
      {filas.map((familia) => (
        <article key={familia.id} className="envasado-familia">
          <header>
            <span>
              <strong>{familia.nombre}</strong>
              <small>
                A granel {cantidad(familia.granel)} {familia.unidad} · Envasado {cantidad(familia.envasado)} {familia.unidad}
              </small>
            </span>
            <span className="envasado-total">
              <small>Total</small>
              <strong>{cantidad(Number(familia.granel) + Number(familia.envasado))} {familia.unidad}</strong>
            </span>
            {accion?.(familia)}
          </header>
          <ul>
            {(familia.presentaciones ?? []).map((p) => (
              <li key={p.producto_id}>
                <strong>{cantidad(p.unidades)} un</strong>
                <span>{p.nombre}</span>
              </li>
            ))}
          </ul>
        </article>
      ))}
      {!filas.length && <p className="envasado-ayuda">No hay productos con ese texto.</p>}
      {total > 25 && (
        <nav className="mod-pager" aria-label="Paginación de productos envasados">
          <span className="mod-pager-count">{contar(total, "producto", "productos")}</span>
          <div className="mod-pager-buttons">
            <button type="button" disabled={!pagina} onClick={() => setPagina(pagina - 1)}>Anterior</button>
            <button type="button" disabled={(pagina + 1) * 25 >= total} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
          </div>
        </nav>
      )}
    </section>
  );
}
