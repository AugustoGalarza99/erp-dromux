import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { fecha } from "../../../compartido/utilidades/formato";
import { contar as plural } from "../../../compartido/utilidades/plural";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Datos from "../../../compartido/componentes/Datos";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Fila from "../../../compartido/componentes/Fila";
import Insignia from "../../../compartido/componentes/Insignia";
import Pendientes from "../../../compartido/componentes/Pendientes";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import { usePedidosPendientes, usePronostico } from "../../../compartido/pendientes/consultas";
import {
  comprasDemoradas,
  ordenar,
  pagosEnBorrador,
  pedidosDelEquipo,
  porComprar,
} from "../../../compartido/pendientes/pendientes";
import { ESTADOS_COMPRA, DIAS_DEMORA, diasDesde, limiteDemora, lineasRecibidas } from "../compartido/estadosCompra";
import { listPurchaseOrdersPage } from "../compartido/purchases";
import { paymentOrders } from "../cuentas-proveedores/supplierFinance";
import PurchasesShell from "../compartido/PurchasesShell";

/* Resumen de Compras: qué hay que responder y qué mercadería se espera. */
export default function PurchasesOverview() {
  const { activeCompanyId, user, can } = useAuth();
  const scope = [user?.id, activeCompanyId];
  const enabled = Boolean(activeCompanyId) && can("compras_resumen", "ver");
  // El pronóstico lo exige el servidor con el módulo completo de Compras (pasa a Producción en 047).
  const canForecast = enabled && can("produccion_reposicion", "ver") && can("stock_saldos", "ver");
  const canFinance = enabled && can("finanzas", "ver") && can("compras_cuentas", "ver");

  const open = useQuery({
    queryKey: ["purchase-orders", ...scope, "overview", "abierta"],
    queryFn: () => listPurchaseOrdersPage(activeCompanyId, 0, "", "abierta"),
    enabled,
    staleTime: 30_000,
  });
  const partial = useQuery({
    queryKey: ["purchase-orders", ...scope, "overview", "parcial"],
    queryFn: () => listPurchaseOrdersPage(activeCompanyId, 0, "", "parcial"),
    enabled,
    staleTime: 30_000,
  });
  // Se cuentan todas en el servidor, no solo las primeras de cada estado.
  const late = useQuery({
    queryKey: ["purchase-orders", ...scope, "overview", "demoradas"],
    queryFn: () => listPurchaseOrdersPage(activeCompanyId, 0, "", "por_recibir", { createdUntil: limiteDemora() }),
    enabled,
    staleTime: 30_000,
  });
  const forecast = usePronostico(canForecast);
  const payments = useQuery({
    queryKey: ["supplier-payments", ...scope, "overview"],
    queryFn: () => paymentOrders(activeCompanyId, 0),
    enabled: canFinance,
    staleTime: 30_000,
  });
  const requests = usePedidosPendientes(enabled && can("compras_pedidos", "ver"));

  const toReceive = useMemo(
    () => [...(open.data?.rows ?? []), ...(partial.data?.rows ?? [])]
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
    [open.data, partial.data],
  );
  const drafts = (payments.data?.rows ?? []).filter((row) => row.status === "borrador");
  const lista = ordenar([
    pedidosDelEquipo(requests.cuantos, requests.urgentes),
    porComprar(forecast.data),
    comprasDemoradas(late.data?.count),
    pagosEnBorrador(drafts.length),
  ]);

  const loading = open.isLoading || partial.isLoading;
  const error = open.error || partial.error || late.error || forecast.error || payments.error;

  function retry() {
    open.refetch();
    partial.refetch();
    late.refetch();
    if (canForecast) forecast.refetch();
    if (canFinance) payments.refetch();
  }

  return (
    <PurchasesShell
      actions={can("compras_ordenes", "crear") && (
        <Link className="dx-boton principal" to="/purchases/orders?new=1">
          <Plus size={17} aria-hidden="true" /> Nueva orden de compra
        </Link>
      )}
    >
      <div className="dx-resumen">
        {error && (
          <AvisoError titulo="Faltan algunos datos" texto={friendlyError(error)} onReintentar={retry} />
        )}

        <Datos
          datos={[
            { nombre: "Compras sin recibir", valor: open.data ? open.data.count ?? 0 : "…", a: "/purchases/orders?status=abierta" },
            { nombre: "Recibidas en parte", valor: partial.data ? partial.data.count ?? 0 : "…", a: "/purchases/orders?status=parcial" },
          ]}
        />

        <div className="dx-columnas">
          <Pendientes
            lista={lista}
            cargando={loading || forecast.isLoading}
            incompleto={Boolean(error)}
          />

          <Tarjeta titulo="Por recibir" aria-label="Por recibir">
            {loading && <Esqueleto bloques={[true]} />}
            {!loading && !toReceive.length && !open.error && !partial.error && (
              <p className="dx-nota">No hay compras esperando mercadería.</p>
            )}
            <ul>
              {toReceive.slice(0, 6).map((order) => {
                const { done, total } = lineasRecibidas(order);
                const age = diasDesde(order.created_at);
                return (
                  <li key={order.id}>
                    <Fila
                      a={`/purchases/orders?order=${order.number}&id=${order.id}`}
                      titulo={`Orden Nº ${order.number} · ${order.supplier_name}`}
                      detalle={`${fecha(order.created_at)} · hace ${plural(age, "día", "días")} · ${done} de ${plural(total, "línea completa", "líneas completas")}`}
                      fin={(
                        <Insignia estado={age >= DIAS_DEMORA ? "atencion" : ""}>
                          {ESTADOS_COMPRA[order.status].nombre}
                        </Insignia>
                      )}
                    />
                  </li>
                );
              })}
            </ul>
          </Tarjeta>
        </div>
      </div>
    </PurchasesShell>
  );
}
