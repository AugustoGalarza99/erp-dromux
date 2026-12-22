import { Link } from "react-router-dom";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import Tabla from "../../../compartido/componentes/Tabla";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { formatQuantity } from "../compartido/stockNumber";

/* Cuánto hay de este material, con los atajos a Stock. */
export default function ExistenciasItem({ item, itemId, consulta, unidad }) {
  const { can } = useAuth();
  const saldos = consulta.data ?? [];
  const total = saldos.reduce((suma, saldo) => suma + Number(saldo.quantity ?? 0), 0);
  const codigo = encodeURIComponent(item.code);
  const enMinimo = Number(item.minimum_stock) > 0 && total <= Number(item.minimum_stock);

  return (
    <Tarjeta titulo="Existencias">
      <div className="stk-form">
        {item.infinite_stock ? (
          <p className="dx-nota">Stock infinito: no se controlan existencias.</p>
        ) : !can("stock_saldos", "ver") ? (
          <p className="dx-nota">Tu rol no consulta existencias.</p>
        ) : consulta.isPending ? (
          <p className="dx-nota">Cargando existencias…</p>
        ) : (
          <>
            <p>
              <span className={`dx-cifra ${enMinimo ? "urgente" : ""}`}>
                {formatQuantity(String(total))} {unidad}
              </span>
              {enMinimo && " · en mínimo"}
            </p>
            <Tabla
              clave="warehouse_id"
              porPagina={10}
              filas={saldos}
              vacio={<p className="dx-nota">Todavía no hay en ningún depósito.</p>}
              columnas={[
                { clave: "deposito", titulo: "Depósito", render: (fila) => fila.warehouse?.name ?? "Depósito" },
                {
                  clave: "quantity",
                  titulo: "Cantidad",
                  numero: true,
                  render: (fila) => `${formatQuantity(fila.quantity)} ${unidad ?? ""}`,
                },
              ]}
            />
          </>
        )}
        {can("stock_saldos", "ver") && (
          <div className="stk-acciones">
            {can("stock", "crear") && !item.infinite_stock && (
              <Link className="dx-boton" to={`/inventory/stock?q=${codigo}&ver=${itemId}&operacion=ingreso`}>
                Entrada o salida
              </Link>
            )}
            <Link className="dx-boton" to={`/inventory/movements?item=${itemId}&code=${codigo}`}>
              Ver movimientos
            </Link>
          </div>
        )}
      </div>
    </Tarjeta>
  );
}
