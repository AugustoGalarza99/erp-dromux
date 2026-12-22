import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageOpen } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Campo from "../../../compartido/componentes/Campo";
import Dialogo from "../../../compartido/componentes/Dialogo";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Insignia from "../../../compartido/componentes/Insignia";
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
    <ProductionShell>
      <section className="dx dx-resumen envasado-pantalla">
        {historial.error && <AvisoError titulo="No se pudo cargar el envasado"
          texto={friendlyError(historial.error)} onReintentar={() => historial.refetch()} />}
        {puedeCrear && (
          <div className="dx-tarjeta envasado-elegir">
            {granelables.length > 20 && (
              <Campo etiqueta="Buscar producto" type="search" value={buscar} placeholder="Nombre o código"
                onChange={(event) => setBuscar(event.target.value)} />
            )}
            <Campo etiqueta="Producto a granel" como="select" value={elegido}
              onChange={(event) => setElegido(event.target.value)}>
              <option value="">Elegir producto…</option>
              {opciones.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </Campo>
            <Boton variante="principal" disabled={!elegido} onClick={() => setEnvasando(elegido)}>
              <PackageOpen size={17} aria-hidden="true" /> Envasar
            </Boton>
          </div>
        )}

        <FamiliasPresentacion
          accion={puedeCrear ? (familia) => (
            <Boton onClick={() => setEnvasando(familia.id)}>Envasar</Boton>
          ) : null}
        />

        {historial.isPending && <Esqueleto />}
        {historial.data && (
          <div className="dx-tarjeta">
            <div className="dx-tarjeta-titulo"><h2>Envasados registrados</h2></div>
            {!filas.length && <p className="dx-nota">Todavía no se envasó nada.</p>}
            <ul className="envasado-historial">
              {filas.map((fila) => (
                <li key={fila.id}>
                  <div>
                    <strong>Nº {fila.numero} · {fila.granel}</strong>{" "}
                    {fila.estado === "anulado" && <Insignia estado="urgente">Anulado</Insignia>}
                    <small>
                      {dateTimeEs(fila.creado_en)}
                      {fila.orden && ` · Orden ${fila.orden}`} · {cantidad(fila.envasado)} {fila.unidad}
                      {Number(fila.merma) > 0 && ` · merma ${cantidad(fila.merma)} ${fila.unidad}`}
                    </small>
                    <small>{fila.detalle?.replaceAll(`${fila.granel} · `, "")}</small>
                  </div>
                  {fila.estado === "registrado" && can("produccion_envasado", "eliminar") && (
                    <Boton variante="destructivo" onClick={() => setAnulando(fila)}>Anular</Boton>
                  )}
                </li>
              ))}
            </ul>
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
        )}
      </section>

      {envasando && <EnvasarDialog granelId={envasando} onClose={() => setEnvasando("")} />}

      <Dialogo
        abierto={Boolean(anulando)}
        titulo={`Anular envasado Nº ${anulando?.numero ?? ""}`}
        descripcion="Las unidades salen del stock y el producto a granel y los envases vacíos vuelven."
        ocupado={ocupado}
        onCerrar={() => setAnulando(null)}
      >
        <form onSubmit={anular}>
          <label>
            Motivo
            <input required minLength={5} maxLength={300} value={motivo} onChange={(event) => setMotivo(event.target.value)} />
          </label>
          <div className="dx-dialogo-pie">
            <Boton disabled={ocupado} onClick={() => setAnulando(null)}>Volver</Boton>
            <Boton type="submit" variante="destructivo" cargando={ocupado} disabled={motivo.trim().length < 5}>
              Anular envasado
            </Boton>
          </div>
        </form>
      </Dialogo>
    </ProductionShell>
  );
}
