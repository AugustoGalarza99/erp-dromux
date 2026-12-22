import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Contenido from "../../../compartido/componentes/Contenido";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Filtros from "../../../compartido/componentes/Filtros";
import Paginas from "../../../compartido/componentes/Paginas";
import Vacio from "../../../compartido/componentes/Vacio";
import { fecha } from "../../../compartido/utilidades/formato";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import {
  archivedRecords,
  cleanupResources,
  restoreArchived,
  refreshCleanupData,
} from "../../../compartido/servicios/cleanup";
import { notifyError, notifySuccess, friendlyError } from "../../../compartido/utilidades/notifications";
import ConfirmDeleteDialog from "../../../compartido/componentes/ConfirmDeleteDialog";

const PAGE_SIZE = 25;

export default function ArchivesPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const options = cleanupResources.filter((entry) => can(entry.permission, "ver"));
  const resource = options.find((entry) => entry.value === params.get("type")) ?? options[0];
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const query = useQuery({
    queryKey: ["archived-records", user?.id, activeCompanyId, resource?.value, term, page],
    queryFn: () => archivedRecords(activeCompanyId, resource.value, term, page),
    enabled: Boolean(activeCompanyId && resource),
  });
  const rows = query.data?.rows ?? [];
  const count = query.data?.count ?? 0;

  useEffect(() => {
    setPage(0);
    setTarget(null);
  }, [activeCompanyId, resource?.value, term]);
  useEffect(() => {
    if (query.isSuccess && page > 0 && page * PAGE_SIZE >= count) {
      setPage(Math.max(0, Math.ceil(count / PAGE_SIZE) - 1));
    }
  }, [query.isSuccess, count, page]);

  async function restore() {
    if (busy || !target) return;
    setBusy(true);
    try {
      await restoreArchived(activeCompanyId, resource.value, target.id);
      setTarget(null);
      await refreshCleanupData(client);
      notifySuccess("Registro recuperado", target.label);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const canRestore = resource && can(resource.permission, "eliminar");

  return (
    <Contenido>
      {!resource ? (
        <div className="dx-tarjeta">
          <Vacio titulo="No tenés acceso a los archivados"
            texto="Pedile al administrador que habilite los módulos cuyos registros querés recuperar." />
        </div>
      ) : (
        <section className="dx-tarjeta" aria-label="Registros archivados">
          <div className="aj-barra">
            <select className="aj-selector" aria-label="Tipo de registro" value={resource.value}
              onChange={(event) => setParams({ type: event.target.value })}>
              {options.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
            </select>
            <Filtros texto={search} etiqueta="Nombre o número"
              onBuscar={(texto) => setSearch(texto.slice(0, 100))} />
          </div>

          {query.error && (
            <AvisoError titulo="No se pudieron cargar los archivados" texto={friendlyError(query.error)}
              onReintentar={() => query.refetch()} />
          )}
          {query.isFetching && !rows.length && <Esqueleto bloques={[false]} />}
          {query.isSuccess && !rows.length && (
            <Vacio titulo={term ? "Nada coincide con la búsqueda" : "No hay registros archivados de este tipo"} />
          )}

          <ul className="dx-renglones holgados">
            {rows.map((row) => (
              <li className="dx-renglon" key={row.id}>
                <div>
                  <strong>{row.label}</strong>
                  {row.created_at && <span className="dx-sub">Registrado el {fecha(row.created_at)}</span>}
                </div>
                {canRestore && (
                  <Boton onClick={() => setTarget(row)}>
                    <ArchiveRestore size={16} aria-hidden="true" /> Recuperar
                  </Boton>
                )}
              </li>
            ))}
          </ul>

          <Paginas pagina={page} total={count} porPagina={PAGE_SIZE} onCambiar={setPage}
            nombre={["registro", "registros"]} />
        </section>
      )}

      {target && (
        <ConfirmDeleteDialog
          open
          busy={busy}
          title="¿Recuperar este registro?"
          description={`${target.label}. Volverá al listado conservando sus datos y su estado anterior.`}
          confirmLabel="Recuperar"
          intent="primary"
          onCancel={() => setTarget(null)}
          onConfirm={restore}
        />
      )}
    </Contenido>
  );
}
