import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { listDeliveryNotes } from "../../stock/remitos/deliveryNotes";
import {
  listFormulas,
  listProductionItems,
  listProductionJobs,
  listProductionPlans,
  listProductionReservationLocations,
  listProductionRuns,
  listProductionWarehouses,
} from "../compartido/production";

/* Consultas de la pantalla Órdenes y todo lo que hay que refrescar después de una operación. */
export default function useOrdenes(planId) {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const activo = Boolean(activeCompanyId);

  const items = useQuery({
    queryKey: ["production-items-history", user?.id, activeCompanyId],
    queryFn: () => listProductionItems(activeCompanyId, true),
    enabled: activo,
  });
  const formulas = useQuery({
    queryKey: ["production-formulas", user?.id, activeCompanyId],
    queryFn: () => listFormulas(activeCompanyId),
    enabled: activo,
  });
  const depositos = useQuery({
    queryKey: ["production-warehouses", user?.id, activeCompanyId],
    queryFn: () => listProductionWarehouses(activeCompanyId),
    enabled: activo,
  });
  const ordenes = useQuery({
    queryKey: ["production-jobs", user?.id, activeCompanyId],
    queryFn: () => listProductionJobs(activeCompanyId),
    enabled: activo,
  });
  const fabricaciones = useQuery({
    queryKey: ["production-runs", user?.id, activeCompanyId],
    queryFn: () => listProductionRuns(activeCompanyId),
    enabled: activo,
  });
  const remitos = useQuery({
    queryKey: ["delivery-notes", user?.id, activeCompanyId],
    queryFn: () => listDeliveryNotes(activeCompanyId),
    enabled: activo,
  });
  const ubicaciones = useQuery({
    queryKey: ["production-reservation-locations", user?.id, activeCompanyId],
    queryFn: () => listProductionReservationLocations(activeCompanyId),
    enabled: activo && can("stock_saldos", "ver"),
  });
  const planes = useQuery({
    queryKey: ["production-plans", user?.id, activeCompanyId],
    queryFn: () => listProductionPlans(activeCompanyId),
    enabled: activo && Boolean(planId),
  });

  function refrescar() {
    const propias = [
      "production-jobs",
      "production-reservations",
      "production-reservation-locations",
      "production-dashboard",
      "production-runs",
      "production-plans",
      "delivery-notes",
    ].map((clave) => [clave, user?.id, activeCompanyId]);
    const generales = [
      "planning-availability",
      "production-balances",
      "planning-balances",
      "production-lots",
      "job-material-balance",
      "job-material-lots",
      "stock",
      "product-costs",
      "erp-dashboard",
      "operational-alerts",
      "operational-report",
    ].map((clave) => [clave]);
    return Promise.all(
      [...propias, ...generales].map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  }

  return { items, formulas, depositos, ordenes, fabricaciones, remitos, ubicaciones, planes, refrescar };
}
