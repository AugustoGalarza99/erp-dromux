import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { cantidad, fecha } from "../../../compartido/utilidades/formato";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Datos from "../../../compartido/componentes/Datos";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Fila from "../../../compartido/componentes/Fila";
import Insignia from "../../../compartido/componentes/Insignia";
import Pendientes from "../../../compartido/componentes/Pendientes";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import {
  usePronostico,
  useTableroOperativo,
  useTableroProduccion,
} from "../../../compartido/pendientes/consultas";
import { faltantes, ordenar } from "../../../compartido/pendientes/pendientes";
import ProductionShell from "../compartido/ProductionShell";

/* Resumen de Producción: cómo viene la fábrica y las próximas entregas. */
export default function ProductionOverview() {
  const { can } = useAuth();
  const puedeVer = can("produccion_resumen", "ver");
  const tablero = useTableroProduccion(puedeVer);
  const operativo = useTableroOperativo(puedeVer);
  // Los faltantes solo se piden y se muestran a quien puede abrir esa pantalla.
  const veFaltantes = puedeVer && can("produccion_reposicion", "ver");
  const pronostico = usePronostico(veFaltantes);

  const dato = (consulta, valor) => (consulta.data ? Number(valor ?? 0) : "…");
  const atrasadas = Number(tablero.data?.overdue ?? 0);
  const entregas = (tablero.data?.next ?? [])
    .slice()
    .sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"))
    .slice(0, 6);
  const error = tablero.error || operativo.error || pronostico.error;

  function reintentar() {
    tablero.refetch();
    operativo.refetch();
    if (veFaltantes) pronostico.refetch();
  }

  return (
    <ProductionShell
      actions={can("produccion_ordenes", "crear") && (
        <Link className="button primary" to="/production/orders?new=1">
          <Plus size={17} aria-hidden="true" /> Nueva orden
        </Link>
      )}
    >
      <div className="dx dx-resumen dx-entrar">
        {error && (
          <AvisoError titulo="Faltan algunos datos" texto={friendlyError(error)} onReintentar={reintentar} />
        )}

        <Datos
          datos={[
            { nombre: "En fabricación", valor: dato(tablero, tablero.data?.in_progress), a: "/production/orders?estado=en_proceso" },
            { nombre: "En cola", valor: dato(tablero, tablero.data?.queued), a: "/production/orders?estado=pendiente" },
            { nombre: "Atrasadas", valor: dato(tablero, atrasadas), urgente: atrasadas > 0, a: "/production/orders?atrasadas=1" },
            { nombre: "Planes sin iniciar", valor: dato(operativo, operativo.data?.planned_runs), a: "/production/planning" },
          ]}
        />

        {veFaltantes && (
          <Pendientes
            titulo="Faltantes"
            lista={ordenar([faltantes(pronostico.data)])}
            cargando={pronostico.isLoading}
            incompleto={Boolean(pronostico.error)}
            vacio="Ningún material está por acabarse."
          />
        )}

        <Tarjeta titulo="Próximas entregas" aria-label="Próximas entregas">
          {tablero.isLoading && <Esqueleto bloques={[true]} />}
          {!tablero.isLoading && !entregas.length && !tablero.error && (
            <p className="dx-nota">No hay órdenes activas. Creá una para empezar a fabricar.</p>
          )}
          <ul>
            {entregas.map((orden) => (
              <li key={orden.id}>
                <Fila
                  a={`/production/orders?job=${orden.id}`}
                  titulo={`${orden.product_name} · ${cantidad(orden.planned_quantity)}`}
                  detalle={orden.due_on ? `Entrega ${fecha(orden.due_on)}` : "Sin fecha prevista"}
                  fin={<Insignia>{orden.status === "pendiente" ? "En cola" : "En fabricación"}</Insignia>}
                />
              </li>
            ))}
          </ul>
        </Tarjeta>
      </div>
    </ProductionShell>
  );
}
