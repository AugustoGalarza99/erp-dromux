import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageOpen } from "lucide-react";
import ActionDialog from "../../../compartido/componentes/ActionDialog";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { dateTimeEs } from "../../../compartido/utilidades/display";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { contar } from "../../../compartido/utilidades/plural";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import ProductionShell from "../compartido/ProductionShell";
import { listProductionItems } from "../compartido/production";
import EnvasarDialog from "./EnvasarDialog";
import FamiliasPresentacion from "./FamiliasPresentacion";
import { anularEnvasado, paginaEnvasados } from "./envasado";
import "./envasado.css";

const cantidad = (valor) => formatQuantity(Number(valor ?? 0).toFixed(6));

export default function EnvasadoPage() {
  const { activeCompanyId: empresa, user, can } = useAuth();
  const cliente = useQueryClient();
  const [elegido, setElegido] = useState("");
  const [buscar, setBuscar] = useState("");
  const [envasando, setEnvasando] = useState("");
  const [pagina, setPagina] = useState(0);
  const [anulando, setAnulando] = useState(null);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const puedeCrear = can("produccion_envasado", "crear");

  const items = useQuery({
    queryKey: ["production-items", user?.id, empresa],
    queryFn: () => listProductionItems(empresa),
    enabled: Boolean(empresa),
  });
  const historial = useQuery({
    queryKey: ["envasados", user?.id, empresa, pagina],
    queryFn: () => paginaEnvasados(empresa, null, pagina),
    enabled: Boolean(empresa),
    retry: false,
  });
  const granelables = (items.data ?? []).filter(
    (item) => item.item_type === "semielaborado" && !item.infinite_stock,
  );
  const texto = buscar.trim().toLocaleLowerCase("es");
  const opciones = granelables.filter(
    (item) => item.id === elegido || `${item.name} ${item.code ?? ""}`.toLocaleLowerCase("es").includes(texto),
  );
  const filas = historial.data?.filas ?? [];
  const total = historial.data?.total ?? 0;

  async function anular(event) {
    event.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await anularEnvasado(empresa, anulando.id, motivo);
      notifySuccess(`Envasado ${anulando.numero} anulado`, "El stock volvió a como estaba.");
      setAnulando(null);
      setMotivo("");
      await cliente.invalidateQueries();
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <ProductionShell
      title="Envasado"
      description="Repartí lo fabricado a granel en sus presentaciones. Cada presentación tiene su propio stock."
    >
      <section className="production-page envasado-pagina">
        {historial.error && <p role="alert" className="error">{friendlyError(historial.error)}</p>}
        {puedeCrear && (
          <div className="envasado-elegir">
            {granelables.length > 20 && (
              <label>
                Buscar producto
                <input type="search" value={buscar} placeholder="Nombre o código" onChange={(event) => setBuscar(event.target.value)} />
              </label>
            )}
            <label>
              Producto a granel
              <select value={elegido} onChange={(event) => setElegido(event.target.value)}>
                <option value="">Elegir producto…</option>
                {opciones.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </label>
            <button type="button" className="button primary" disabled={!elegido} onClick={() => setEnvasando(elegido)}>
              <PackageOpen size={17} aria-hidden="true" /> Envasar
            </button>
          </div>
        )}

        <FamiliasPresentacion
          accion={puedeCrear ? (familia) => (
            <button type="button" className="button outline" onClick={() => setEnvasando(familia.id)}>Envasar</button>
          ) : null}
        />

        <div className="envasado-familias">
          <h2>Envasados registrados</h2>
          {!historial.isPending && !historial.error && !filas.length && <p className="envasado-ayuda">Todavía no se envasó nada.</p>}
          {filas.map((fila) => (
            <article key={fila.id} className={`envasado-familia ${fila.estado === "anulado" ? "is-anulado" : ""}`}>
              <header>
                <span>
                  <strong>Nº {fila.numero} · {fila.granel}</strong>
                  <small>
                    {dateTimeEs(fila.creado_en)}
                    {fila.orden && ` · Orden ${fila.orden}`} · {cantidad(fila.envasado)} {fila.unidad}
                    {Number(fila.merma) > 0 && ` · merma ${cantidad(fila.merma)} ${fila.unidad}`}
                    {fila.estado === "anulado" && " · ANULADO"}
                  </small>
                  <small>{fila.detalle?.replaceAll(`${fila.granel} · `, "")}</small>
                </span>
                {fila.estado === "registrado" && can("produccion_envasado", "eliminar") && (
                  <button type="button" className="button outline" onClick={() => setAnulando(fila)}>Anular</button>
                )}
              </header>
            </article>
          ))}
          {total > 10 && (
            <nav className="mod-pager" aria-label="Paginación de envasados">
              <span className="mod-pager-count">{contar(total, "envasado", "envasados")}</span>
              <div className="mod-pager-buttons">
                <button type="button" disabled={!pagina} onClick={() => setPagina(pagina - 1)}>Anterior</button>
                <button type="button" disabled={(pagina + 1) * 10 >= total} onClick={() => setPagina(pagina + 1)}>Siguiente</button>
              </div>
            </nav>
          )}
        </div>
      </section>

      {envasando && <EnvasarDialog granelId={envasando} onClose={() => setEnvasando("")} />}

      <ActionDialog
        open={Boolean(anulando)}
        title={`Anular envasado Nº ${anulando?.numero ?? ""}`}
        description="Las unidades salen del stock y el producto a granel y los envases vacíos vuelven."
        busy={ocupado}
        onClose={() => setAnulando(null)}
      >
        <form className="envasado-form" onSubmit={anular}>
          <label>
            Motivo
            <input required minLength={5} maxLength={300} value={motivo} onChange={(event) => setMotivo(event.target.value)} />
          </label>
          <div className="erp-action-dialog-actions">
            <button type="button" className="button outline" disabled={ocupado} onClick={() => setAnulando(null)}>Volver</button>
            <button className="button primary" disabled={ocupado || motivo.trim().length < 5}>Anular envasado</button>
          </div>
        </form>
      </ActionDialog>
    </ProductionShell>
  );
}
