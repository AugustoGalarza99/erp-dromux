import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FileUp, Plus } from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Fila from "../../../compartido/componentes/Fila";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Paginas from "../../../compartido/componentes/Paginas";
import Vacio from "../../../compartido/componentes/Vacio";
import Vistas from "../../../compartido/componentes/Vistas";
import useLimpieza from "../../../compartido/componentes/useLimpieza";
import { listItems } from "./items";
import ItemImport from "./importacion/ItemImport";
import StockShell from "../compartido/StockShell";
import { itemTypeLabels } from "./itemTypes";

const typeTabs = [
  { valor: "", nombre: "Todos" },
  { valor: "materia_prima", nombre: "Materias primas" },
  { valor: "semielaborado", nombre: "Semielaborados" },
  { valor: "producto_terminado", nombre: "Productos" },
  { valor: "insumo", nombre: "Insumos" },
];

const estados = [
  { valor: "active", nombre: "Activos" },
  { valor: "inactive", nombre: "Inactivos" },
  { valor: "all", nombre: "Todos" },
];

/* Una fila del catálogo: se abre la ficha y el resto va en «Acciones». */
function FilaMaterial({ item }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const limpieza = useLimpieza("items", item.id, `${item.code} · ${item.name}`);
  const codigo = encodeURIComponent(item.code);
  const conStock = can("stock_saldos", "ver") && !item.infinite_stock;

  return (
    <li>
      <Fila
        a={`/inventory/items/${item.id}`}
        titulo={item.name}
        detalle={`${item.code} · ${itemTypeLabels[item.item_type]}${item.infinite_stock ? " · stock infinito" : ""}`}
        fin={!item.active && <Insignia estado="atencion">Inactivo</Insignia>}
      />
      <MasAcciones
        etiqueta="Acciones"
        grupos={[
          [
            can("items", "editar") && { nombre: "Editar ficha", onClick: () => navigate(`/inventory/items/${item.id}`) },
            conStock && { nombre: "Ver stock", a: `/inventory/stock?q=${codigo}` },
            conStock && can("stock_movimientos", "ver")
              && { nombre: "Ver movimientos", a: `/inventory/movements?item=${item.id}&code=${codigo}` },
          ],
          [
            limpieza.permitido && {
              nombre: "Eliminar o archivar",
              destructiva: true,
              apagada: limpieza.ocupado ? "Revisando…" : undefined,
              onClick: limpieza.revisar,
            },
          ],
        ]}
      />
      {limpieza.dialogo}
    </li>
  );
}

export default function ItemsPage() {
  const { user, activeCompanyId, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [showImport, setShowImport] = useState(
    params.get("import") === "1" && can("items", "crear"),
  );
  const page = Math.max(0, Number.parseInt(params.get("page") || "0", 10) || 0);
  const search = params.get("q") ?? "";
  const type = itemTypeLabels[params.get("type")] ? params.get("type") : "";
  const status = ["active", "inactive", "all"].includes(params.get("status"))
    ? params.get("status")
    : "active";
  const [inputSearch, setInputSearch] = useState(search);
  const term = useDebouncedValue(inputSearch).trim();

  const query = useQuery({
    queryKey: ["items", user?.id, activeCompanyId, page, search, type, status],
    queryFn: () => listItems(activeCompanyId, { page, search, type, status }),
    enabled: Boolean(activeCompanyId),
  });

  const rows = query.data?.rows ?? [];
  const count = query.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / 25));
  const hasFilters = Boolean(search || type || status !== "active");

  const updateFilter = (field, value) => {
    setParams((actual) => {
      const next = new URLSearchParams(actual);
      if (value) next.set(field, value);
      else next.delete(field);
      if (field !== "page" && field !== "import") next.delete("page");
      return next;
    }, { replace: field === "q" || field === "import" });
  };

  useEffect(() => {
    if (term !== search) updateFilter("q", term);
  }, [term]);

  useEffect(() => {
    if (query.isSuccess && page >= pages && page > 0)
      updateFilter("page", String(pages - 1));
  }, [query.isSuccess, count, page]);

  // El parámetro ?import=1 solo abre el asistente una vez.
  useEffect(() => {
    if (params.get("import") === "1") updateFilter("import", "");
  }, []);

  const clearFilters = () => {
    setInputSearch("");
    setParams({});
  };

  return (
    <StockShell
      actions={(
        <>
          <MasAcciones
            grupos={[[
              can("items", "crear") && {
                nombre: "Importar desde Excel",
                icono: <FileUp size={16} aria-hidden="true" />,
                onClick: () => setShowImport(true),
              },
              can("items", "crear") && { nombre: "Archivados", a: "/archivados?type=items" },
            ]]}
          />
          {can("items", "crear") && (
            <Link to="/inventory/items/new" className="dx-boton principal">
              <Plus size={17} aria-hidden="true" /> Nuevo material o producto
            </Link>
          )}
        </>
      )}
    >
      <section className="dx-tarjeta" aria-label="Catálogo">
        <Filtros
          etiqueta="Buscar por nombre"
          texto={inputSearch}
          onBuscar={setInputSearch}
          opciones={typeTabs}
          valor={type}
          onFiltrar={(valor) => updateFilter("type", valor)}
        />
        <div className="stk-acciones">
          <Vistas
            etiqueta="Estado"
            opciones={estados}
            valor={status}
            onCambiar={(valor) => updateFilter("status", valor === "active" ? "" : valor)}
          />
          {hasFilters && <Boton variante="texto" onClick={clearFilters}>Limpiar filtros</Boton>}
        </div>

        {query.error && (
          <AvisoError
            titulo="No se pudo cargar el catálogo"
            texto={friendlyError(query.error)}
            onReintentar={query.refetch}
          />
        )}
        {query.isPending && <Esqueleto />}
        {!query.isPending && !query.error && !rows.length && (
          <Vacio
            titulo={hasFilters ? "Nada coincide con los filtros" : "Todavía no cargaste materiales"}
            texto={hasFilters
              ? "Probá con otra búsqueda o limpiá los filtros."
              : "Cargá el primer material o producto, o traé varios desde Excel."}
          >
            {!hasFilters && can("items", "crear") && (
              <Link className="dx-boton" to="/inventory/items/new">Cargar el primero</Link>
            )}
          </Vacio>
        )}

        <ul className="stk-catalogo">
          {rows.map((item) => <FilaMaterial item={item} key={item.id} />)}
        </ul>
        <Paginas
          pagina={page}
          total={count}
          onCambiar={(valor) => updateFilter("page", valor ? String(valor) : "")}
          nombre={["resultado", "resultados"]}
        />
      </section>
      {showImport && <ItemImport onClose={() => setShowImport(false)} />}
    </StockShell>
  );
}
