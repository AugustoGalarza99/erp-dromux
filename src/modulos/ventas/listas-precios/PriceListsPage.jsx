import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { FileUp, History, Pencil, Percent, Plus, Settings2 } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Campo from "../../../compartido/componentes/Campo";
import Contenido from "../../../compartido/componentes/Contenido";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Filtros from "../../../compartido/componentes/Filtros";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Paginas from "../../../compartido/componentes/Paginas";
import Vacio from "../../../compartido/componentes/Vacio";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import { fecha } from "../../../compartido/utilidades/formato";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { isMissingFunction } from "../compartido/pricing";
import {
  getPriceSettings, listAdminPriceRows, listPriceLists, listPriceRows,
} from "./priceLists";
import { BulkDialog, HistoryDialog, ImportDialog } from "./PriceBulkDialogs";
import { ItemPriceDialog, ListFormDialog, SettingsDialog } from "./PriceListDialogs";
import PriceSimulator from "./PriceSimulator";
import LegacyPriceList from "./PriceListPage";
import TablaPrecios from "./TablaPrecios";
import { porcentaje } from '../../../compartido/utilidades/formato';

const SIZES = [25, 50, 100];
const FILTERS = [
  { valor: "all", nombre: "Todos", admin: false },
  { valor: "missing", nombre: "Sin precio", admin: false },
  { valor: "low_margin", nombre: "Margen bajo", admin: true },
  { valor: "cost_changed", nombre: "Costo cambió", admin: true },
];

function validity(list) {
  if (!list.valid_from && !list.valid_to) return "Sin vencimiento";
  return `Vigente ${list.valid_from ? `desde ${fecha(list.valid_from)}` : ""} ${list.valid_to ? `hasta ${fecha(list.valid_to)}` : ""}`.trim();
}

/* Listas de precios: tabla compacta con servidor paginado, edición, cambio masivo e importación. */
export default function PriceListsPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const scope = [user?.id, activeCompanyId];
  // Cambiar precios y ver costos o márgenes son permisos distintos: se puede tener uno sin el otro.
  const puedeEditar = can("ventas_precios", "editar");
  const veCostos = can("ventas_precios", "ver") && can("costos_produccion", "ver") && can("items", "ver");

  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(50);
  const [dialog, setDialog] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const filterParam = params.get("filter") ?? "all";
  const filter = FILTERS.some((f) => f.valor === filterParam && (veCostos || !f.admin)) ? filterParam : "all";

  const lists = useQuery({
    queryKey: ["price-lists", ...scope],
    queryFn: () => listPriceLists(activeCompanyId),
    enabled: Boolean(activeCompanyId),
    retry: false,
  });
  const allLists = useMemo(() => lists.data ?? [], [lists.data]);
  // La lista activa se calcula (no se guarda con efectos): la elegida si existe en esta empresa;
  // si no, la predeterminada, la primera vigente o la primera. Así no depende de un re-render extra.
  const current = useMemo(() => {
    if (!allLists.length) return null;
    const visible = allLists.filter((entry) => !entry.archived);
    return allLists.find((entry) => entry.id === selectedId)
      ?? visible.find((entry) => entry.is_default) ?? visible[0] ?? allLists[0];
  }, [allLists, selectedId]);
  const listId = current?.id ?? "";
  useEffect(() => { setSelectedId(""); setPage(0); setSearch(""); }, [activeCompanyId]);
  useEffect(() => { setPage(0); }, [listId, term, filter, size]);

  const settings = useQuery({
    queryKey: ["price-settings", ...scope],
    queryFn: () => getPriceSettings(activeCompanyId),
    enabled: Boolean(activeCompanyId) && veCostos && Boolean(current),
    retry: false,
    staleTime: 60_000,
  });

  const rowsKey = ["price-rows", ...scope, listId, veCostos, term, filter, page, size];
  const rows = useQuery({
    queryKey: rowsKey,
    queryFn: () => (veCostos
      ? listAdminPriceRows(activeCompanyId, listId, { search: term, filter, page, pageSize: size })
      : listPriceRows(activeCompanyId, listId, { search: term, missingOnly: filter === "missing", page, pageSize: size })),
    enabled: Boolean(activeCompanyId && listId),
    // Conserva las filas anteriores solo al paginar/buscar en la MISMA lista (no al cambiar de lista).
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey?.[3] === listId ? previous : undefined),
    staleTime: 20_000,
  });
  const data = rows.data ?? [];
  const total = Number(data[0]?.total_count ?? 0);
  const currency = current?.currency ?? "ARS";

  const refresh = () => client.invalidateQueries({ queryKey: ["price-rows", ...scope] });
  const refreshAll = async () => {
    await client.invalidateQueries({ queryKey: ["price-lists", ...scope] });
    await refresh();
  };
  const setFilter = (key) => {
    const next = new URLSearchParams(params);
    if (key === "all") next.delete("filter"); else next.set("filter", key);
    setParams(next, { replace: true });
  };

  // Aún no existe la migración 039: se muestra la consulta del precio único.
  if (isMissingFunction(lists.error)) {
    return (
      <Contenido>
        <p className="dx-nota" role="note">
          Las listas de precios múltiples (por tipo de cliente, con vigencia, margen e historial) todavía no están activas en este entorno. Mientras tanto se consulta el precio único de cada producto.
        </p>
        <LegacyPriceList />
      </Contenido>
    );
  }

  const nueva = puedeEditar && (
    <Boton variante="principal" onClick={() => setDialog("new")}>
      <Plus size={17} aria-hidden="true" /> {allLists.length ? "Nueva lista" : "Crear la primera lista"}
    </Boton>
  );

  return (
    <Contenido
      acciones={puedeEditar && allLists.length > 0 && (
        <>
          <MasAcciones grupos={[
            [
              { nombre: "Editar lista", icono: <Pencil size={16} />, onClick: () => setDialog("edit") },
              { nombre: "Cambio masivo", icono: <Percent size={16} />, onClick: () => setDialog("bulk"),
                apagada: current?.archived ? "La lista está archivada" : undefined },
              veCostos && { nombre: "Historial", icono: <History size={16} />, onClick: () => setDialog("history") },
            ],
            [
              { nombre: "Nueva lista", icono: <Plus size={16} />, onClick: () => setDialog("new") },
              veCostos && { nombre: "Parámetros", icono: <Settings2 size={16} />, onClick: () => setDialog("settings") },
            ],
          ]} />
          <Boton variante="principal" disabled={!current || current.archived} onClick={() => setDialog("import")}>
            <FileUp size={17} aria-hidden="true" /> Importar precios
          </Boton>
        </>
      )}
    >
      {lists.error && <AvisoError titulo="No se pudieron cargar las listas" texto={friendlyError(lists.error)} onReintentar={() => lists.refetch()} />}
      {lists.isPending && <Esqueleto />}

      {lists.data && !allLists.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay listas de precios"
            texto={puedeEditar
              ? "Creá la primera (por ejemplo Mayorista o Minorista) y cargá los precios a mano o desde una planilla."
              : "La administración todavía no cargó listas de precios."}>
            {nueva}
          </Vacio>
        </div>
      )}

      {current && (
        <section className="dx-tarjeta dx-bloque" aria-label="Productos de la lista">
          <div className="dx-pares">
            <Campo etiqueta="Lista" como="select" value={listId} onChange={(event) => setSelectedId(event.target.value)}>
              {allLists.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {entry.currency}{entry.is_default ? " · predeterminada" : ""}{entry.archived ? " · archivada" : ""}
                </option>
              ))}
            </Campo>
            <p className="dx-nota">
              {validity(current)}
              {current.base_list_id && ` · base: ${allLists.find((l) => l.id === current.base_list_id)?.name ?? "—"} ${porcentaje(-current.base_discount_percent)}`}
              {Number(current.rounding_step) > 0 && ` · redondeo ${current.rounding_step}`}
            </p>
          </div>

          {veCostos && <PriceSimulator settings={settings.data} currency={currency} />}

          <Filtros
            texto={search}
            etiqueta="Nombre o código del producto"
            onBuscar={setSearch}
            opciones={FILTERS.filter((f) => veCostos || !f.admin)}
            valor={filter}
            onFiltrar={setFilter}
          />

          {rows.error && <p role="alert" className="dx-error">{friendlyError(rows.error)}</p>}
          {rows.isPending && <Esqueleto bloques={[true]} />}
          {!rows.isPending && !data.length && !rows.error && (
            <Vacio titulo="No hay productos para esta búsqueda o filtro" />
          )}

          {data.length > 0 && (
            <>
              <TablaPrecios filas={data} costos={veCostos} editar={puedeEditar} currency={currency} porPagina={size}
                archivada={current.archived} onEditar={setEditRow} />
              <Paginas pagina={page} total={total} porPagina={size} onCambiar={setPage} nombre={["producto", "productos"]} />
              {total > SIZES[0] && (
                <label className="dx-grupo">
                  Por página
                  <select className="vta-selector" value={size} onChange={(event) => setSize(Number(event.target.value))}>
                    {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
        </section>
      )}

      <ListFormDialog open={dialog === "new" || dialog === "edit"} list={dialog === "edit" ? current : null}
        lists={allLists} onClose={() => setDialog(null)} onSaved={async (id) => { await refreshAll(); if (dialog === "new" && id) setSelectedId(id); }} />
      <SettingsDialog open={dialog === "settings"} onClose={() => setDialog(null)}
        onSaved={async () => { await client.invalidateQueries({ queryKey: ["price-settings", ...scope] }); await refresh(); }} />
      <BulkDialog open={dialog === "bulk"} list={current} conCostos={veCostos} onClose={() => setDialog(null)} onApplied={refresh} />
      <ImportDialog open={dialog === "import"} list={current} onClose={() => setDialog(null)} onApplied={refresh} />
      <HistoryDialog open={dialog === "history"} list={current} onClose={() => setDialog(null)} />
      <ItemPriceDialog row={editRow} list={current} conCostos={veCostos} settings={settings.data} onClose={() => setEditRow(null)} onSaved={refresh} />
    </Contenido>
  );
}
