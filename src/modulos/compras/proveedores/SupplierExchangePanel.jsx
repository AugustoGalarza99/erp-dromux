import { Link } from "react-router-dom";
import { dateTimeEs } from "../../../compartido/utilidades/display";
import CleanupButton from "../../../compartido/componentes/CleanupButton";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import {
  addExchangeRate,
  addExchangeType,
  listExchangeRates,
} from "../../../compartido/servicios/costing";
import {
  notifySuccess,
  notifyError,
  friendlyError,
} from "../../../compartido/utilidades/notifications";
import { refreshSupplierData } from "../compartido/supplierUi";
import { dinero, hoy } from '../../../compartido/utilidades/formato';

export default function SupplierExchangePanel({ types }) {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [target, setTarget] = useState(null);
  const [newType, setNewType] = useState(false);
  const [name, setName] = useState("");
  const [rate, setRate] = useState("");
  const [date, setDate] = useState(hoy);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const history = useQuery({
    queryKey: ["exchange-rates", user?.id, activeCompanyId],
    queryFn: () => listExchangeRates(activeCompanyId),
    enabled: Boolean(activeCompanyId),
  });
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (newType) await addExchangeType(activeCompanyId, name);
      else await addExchangeRate(activeCompanyId, target.id, rate, date);
      notifySuccess(
        newType ? "Tipo de dólar creado" : "Cotización guardada",
        newType
          ? name
          : "Los costos asociados se recalcularon. Las órdenes anteriores conservan sus precios.",
      );
      await refreshSupplierData(client);
      setTarget(null);
      setNewType(false);
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="dx-tarjeta cmp-bloque">
      <div className="cmp-cabeza">
        <div>
          <h2>Cotizaciones del dólar</h2>
          <Link to="/archivados?type=tipos_cambio">Ver tipos archivados</Link>
          <p className="dx-nota">
            Cada precio en dólares usa el tipo que le asignaste. Podés corregir el
            valor las veces que necesites.
          </p>
        </div>
        {can("compras_proveedores", "editar") && (
          <Boton
            onClick={() => {
              setName("");
              setError("");
              setNewType(true);
            }}
          >
            <Plus size={16} /> Nuevo tipo de dólar
          </Boton>
        )}
      </div>
      {!types.length && (
        <p className="dx-nota">
          Creá un tipo de dólar para cargar precios en esa moneda.
        </p>
      )}
      <div className="cmp-cotizaciones">
        {types.map((type) => (
          <article key={type.id}>
            <span>
              Dólar {type.name}
              {!type.active ? " · Inactivo" : ""}
            </span>
            <strong>
              {type.current_rate == null
                ? "Sin cotización"
                : dinero(type.current_rate)}
            </strong>
            <small>
              {type.effective_on
                ? `Vigente desde ${type.effective_on.split("-").reverse().join("/")}`
                : "Cargá el valor de un dólar en pesos"}
            </small>
            {type.active && can("compras_proveedores", "editar") && (
              <Boton
                onClick={() => {
                  setTarget(type);
                  setRate(
                    type.current_rate == null ? "" : String(type.current_rate),
                  );
                  setDate(hoy());
                  setError("");
                }}
              >
                Actualizar cotización
              </Boton>
            )}
            <CleanupButton
              resource="tipos_cambio"
              id={type.id}
              label={`Dólar ${type.name}`}
            />
          </article>
        ))}
      </div>
      <details className="cmp-plegable">
        <summary>Ver historial de cotizaciones</summary>
        {history.isPending && <p>Cargando historial…</p>}
        {history.error && (
          <p className="cmp-error" role="alert">
            {friendlyError(history.error)}
          </p>
        )}
        {(history.data ?? []).map((entry) => (
          <div className="cmp-par cmp-separada" key={entry.id}>
            <span>
              {entry.type?.name ??
                types.find((type) => type.id === entry.type_id)?.name ??
                "Tipo de dólar"}
            </span>
            <strong>{dinero(entry.ars_per_usd)}</strong>
            <small>
              Vigencia: {entry.effective_on.split("-").reverse().join("/")} ·
              Guardado: {dateTimeEs(entry.created_at)}
            </small>
          </div>
        ))}
        <p className="dx-nota">
          Se muestran los últimos 100 registros. Repetir el valor vigente no
          agrega otro registro; volver a un valor anterior después de cambiarlo
          sí queda en el historial.
        </p>
      </details>
      {(target || newType) && (
        <Dialogo
          abierto
          titulo={
            newType ? "Nuevo tipo de dólar" : `Actualizar dólar ${target.name}`
          }
          ocupado={busy}
          onCerrar={() => {
            setTarget(null);
            setNewType(false);
          }}
        >
          <form onSubmit={save}>
            {newType ? (
              <label>
                Nombre del tipo de dólar
                <input
                  autoFocus
                  required
                  minLength={2}
                  maxLength={60}
                  value={name}
                  placeholder="Ej.: Oficial, MEP o proveedor"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
            ) : (
              <>
                <label>
                  Pesos por dólar
                  <input
                    autoFocus
                    required
                    type="number"
                    min="0.000001"
                    max="999999999999"
                    step="0.000001"
                    value={rate}
                    onChange={(event) => setRate(event.target.value)}
                  />
                </label>
                <label>
                  Fecha de vigencia
                  <input
                    required
                    type="date"
                    max={hoy()}
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                  />
                </label>
                <p className="cmp-aviso">
                  Se conserva el historial y se aplica la última cotización de
                  la fecha más reciente. Una corrección de una fecha anterior no
                  reemplaza las cotizaciones de fechas posteriores.
                </p>
              </>
            )}
            {error && (
              <p className="cmp-error" role="alert">
                {error}
              </p>
            )}
            <div className="cmp-botones cmp-fin">
              <Boton
                disabled={busy}
                onClick={() => {
                  setTarget(null);
                  setNewType(false);
                }}
              >
                Cancelar
              </Boton>
              <Boton type="submit" variante="principal" disabled={busy}>
                {busy ? "Guardando…" : "Guardar"}
              </Boton>
            </div>
          </form>
        </Dialogo>
      )}
    </section>
  );
}
