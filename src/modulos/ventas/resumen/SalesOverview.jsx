import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, ScanBarcode } from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { isMissingFunction } from "../compartido/pricing";
import { dinero } from "../../../compartido/utilidades/formato";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Datos from "../../../compartido/componentes/Datos";
import Pendientes from "../../../compartido/componentes/Pendientes";
import { preciosPorRevisar } from "../../../compartido/pendientes/pendientes";
import { listAdminPriceRows, listPriceLists, listPriceRows } from "../listas-precios/priceLists";
import { getSalesSummary } from "../compartido/sales";
import Contenido from "../../../compartido/componentes/Contenido";

/* Resumen de Ventas: cuánto se vendió y qué precios requieren atención. */
export default function SalesOverview() {
  const { activeCompanyId, user, can } = useAuth();
  const scope = [user?.id, activeCompanyId];
  const enabled = Boolean(activeCompanyId) && can("ventas_pedidos", "ver");
  const vePrecios = Boolean(activeCompanyId) && can("ventas_precios", "ver");
  const veMargenes = vePrecios && can("costos_produccion", "ver") && can("items", "ver");

  const summary = useQuery({
    queryKey: ["erp-dashboard", ...scope],
    queryFn: () => getSalesSummary(activeCompanyId),
    enabled,
    staleTime: 30_000,
  });
  // Si la base todavía no tiene las listas (migración 039), se omite sin error.
  const lists = useQuery({
    queryKey: ["price-lists", ...scope],
    queryFn: () => listPriceLists(activeCompanyId),
    enabled: vePrecios,
    retry: false,
    staleTime: 60_000,
  });
  const active = (lists.data ?? []).filter((list) => !list.archived);
  const defaultList = active.find((list) => list.is_default) ?? null;
  const hasLists = lists.isSuccess;

  const missing = useQuery({
    queryKey: ["price-rows", ...scope, defaultList?.id, "overview-missing"],
    queryFn: () => listPriceRows(activeCompanyId, defaultList.id, { missingOnly: true, pageSize: 1 }),
    enabled: vePrecios && Boolean(defaultList),
    retry: false,
    staleTime: 60_000,
  });
  const lowMargin = useQuery({
    queryKey: ["price-rows", ...scope, defaultList?.id, "overview-low"],
    queryFn: () => listAdminPriceRows(activeCompanyId, defaultList.id, { filter: "low_margin", pageSize: 1 }),
    enabled: veMargenes && Boolean(defaultList),
    retry: false,
    staleTime: 60_000,
  });
  const costChanged = useQuery({
    queryKey: ["price-rows", ...scope, defaultList?.id, "overview-cost"],
    queryFn: () => listAdminPriceRows(activeCompanyId, defaultList.id, { filter: "cost_changed", pageSize: 1 }),
    enabled: veMargenes && Boolean(defaultList),
    retry: false,
    staleTime: 60_000,
  });

  const data = summary.data ?? {};
  const missingCount = Number(missing.data?.[0]?.total_count ?? 0);
  const lowCount = Number(lowMargin.data?.[0]?.total_count ?? 0);
  const costCount = Number(costChanged.data?.[0]?.total_count ?? 0);
  const listsMissingFunction = isMissingFunction(lists.error);
  const error = summary.error || (lists.error && !listsMissingFunction ? lists.error : null);

  const lista = preciosPorRevisar({
    sinLista: can("ventas_precios", "editar") && hasLists && !defaultList,
    hayListas: active.length > 0,
    sinPrecio: missingCount,
    margenBajo: lowCount,
    costoCambiado: costCount,
  });
  const cargando = summary.isLoading || lists.isLoading;

  return (
    <Contenido
      acciones={can("ventas_pedidos", "crear") && (
        <>
          <Link className="dx-boton" to="/sales/orders?vista=mostrador">
            <ScanBarcode size={17} aria-hidden="true" /> Vender en mostrador
          </Link>
          <Link className="dx-boton principal" to="/sales/orders?nueva=1">
            <Plus size={17} aria-hidden="true" /> Nueva venta
          </Link>
        </>
      )}
    >
        {error && (
          <AvisoError titulo="Faltan algunos datos" texto={friendlyError(error)}
            onReintentar={() => { summary.refetch(); lists.refetch(); }} />
        )}
        {listsMissingFunction && (
          <p className="dx-nota" role="note">
            Las listas de precios múltiples todavía no están activas en este entorno. Mientras tanto se usa un único precio por producto.
          </p>
        )}

        <Datos
          datos={[
            { nombre: "Vendido en 30 días", valor: summary.isSuccess ? dinero(data.revenue_30d ?? 0) : "…", a: "/sales/orders" },
            { nombre: "Ventas en 30 días", valor: summary.isSuccess ? Number(data.sales_30d ?? 0) : "…", a: "/sales/orders" },
          ]}
        />

        {vePrecios && !listsMissingFunction && (
          <Pendientes titulo="Precios para revisar" lista={lista} cargando={cargando}
            incompleto={Boolean(error)} vacio="No hay precios para revisar." />
        )}
    </Contenido>
  );
}
