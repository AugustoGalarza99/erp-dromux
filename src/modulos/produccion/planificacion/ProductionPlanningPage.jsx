import CleanupButton from "../../../compartido/componentes/CleanupButton";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, XCircle } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Campo from "../../../compartido/componentes/Campo";
import Dialogo from "../../../compartido/componentes/Dialogo";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Vacio from "../../../compartido/componentes/Vacio";
import NecesidadesPlan from "./NecesidadesPlan";
import MaterialesDelPlan from "./MaterialesDelPlan";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import ConfirmDeleteDialog from "../../../compartido/componentes/ConfirmDeleteDialog";
import {
  notifyError,
  notifySuccess,
  friendlyError,
} from "../../../compartido/utilidades/notifications";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import {
  cancelProductionPlan,
  checkManufacturingAvailability,
  createProductionPlan,
  listFormulas,
  listProductionItems,
  listProductionJobs,
  listProductionPlans,
  listProductionWarehouses,
} from "../compartido/production";
import ProductionShell from "../compartido/ProductionShell";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { unidadDeCarga, unidadProducto } from "../compartido/unidadCarga";

const money = (value) =>
  Number(value).toLocaleString("es-AR", { minimumFractionDigits: 2 });

const estados = {
  planificado: { nombre: "Pendiente", color: "atencion" },
  terminado: { nombre: "Completado", color: "bien" },
  cancelado: { nombre: "Cancelado", color: "urgente" },
};

export default function ProductionPlanningPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const client = useQueryClient();
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [warehouseId, setWarehouseId] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [note, setNote] = useState("Orden planificada");
  const [busy, setBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [creando, setCreando] = useState(false);
  const [filtro, setFiltro] = useState("planificado");
  const [buscar, setBuscar] = useState("");

  const itemsQuery = useQuery({
    queryKey: ["production-items", user?.id, activeCompanyId],
    queryFn: () => listProductionItems(activeCompanyId),
    enabled: !!activeCompanyId,
  });
  const formulasQuery = useQuery({
    queryKey: ["production-formulas", user?.id, activeCompanyId],
    queryFn: () => listFormulas(activeCompanyId),
    enabled: !!activeCompanyId,
  });
  const warehousesQuery = useQuery({
    queryKey: ["production-warehouses", user?.id, activeCompanyId],
    queryFn: () => listProductionWarehouses(activeCompanyId),
    enabled: !!activeCompanyId,
  });
  const plansQuery = useQuery({
    queryKey: ["production-plans", user?.id, activeCompanyId],
    queryFn: () => listProductionPlans(activeCompanyId),
    enabled: !!activeCompanyId,
  });
  const jobsQuery = useQuery({
    queryKey: ["production-jobs", user?.id, activeCompanyId],
    queryFn: () => listProductionJobs(activeCompanyId),
    enabled: !!activeCompanyId,
  });
  const jobs = jobsQuery.data ?? [];
  const items = itemsQuery.data ?? [];
  const formulas = formulasQuery.data ?? [];
  const plans = plansQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  const formula = formulas.find((entry) => entry.product_id === productId);
  const loadUnit = unidadDeCarga(byId[productId]?.load_unit, byId[productId]);
  const otherUnit = loadUnit !== unidadProducto(byId[productId]);
  const required =
    formula?.production_formula_lines.map((line) => ({
      componentId: line.component_id,
      quantity:
        (Number(line.quantity) * Number(quantity)) /
        Number(formula.batch_quantity),
    })) ?? [];
  const balancesQuery = useQuery({
    queryKey: ["planning-availability", activeCompanyId, productId, quantity],
    queryFn: () =>
      checkManufacturingAvailability(activeCompanyId, productId, quantity),
    enabled: Boolean(
      activeCompanyId &&
      formula &&
      can("stock_saldos", "ver") &&
      Number(quantity) > 0 &&
      Number(quantity) < 1000000000000,
    ),
  });
  const balances = balancesQuery.data?.lines ?? [];
  const palabras = buscar.toLowerCase().split(/\s+/).filter(Boolean);
  const visibles = plans.filter((plan) => {
    if (filtro !== "todos" && plan.status !== filtro) return false;
    const item = byId[plan.product_id];
    const contenido = `${item?.code ?? ""} ${item?.name ?? ""}`.toLowerCase();
    return palabras.every((palabra) => contenido.includes(palabra));
  });
  // Las planificaciones se muestran de a 10 (D-007).
  const plansPager = usePagedList(visibles, { pageSize: 10, resetKey: `${filtro}|${buscar}` });

  useEffect(() => {
    setProductId("");
    setQuantity("1");
    setWarehouseId("");
    setDueOn("");
    setNote("Orden planificada");
    setRequestId(crypto.randomUUID());
    setCancelTarget(null);
    setCreando(false);
  }, [activeCompanyId]);

  const refresh = () =>
    client.invalidateQueries({
      queryKey: ["production-plans", user?.id, activeCompanyId],
    });

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await createProductionPlan(
        activeCompanyId,
        {
          productId,
          quantity,
          warehouseId,
          dueOn,
          note,
        },
        requestId,
      );
      setRequestId(crypto.randomUUID());
      setProductId("");
      setQuantity("1");
      setDueOn("");
      setNote("Orden planificada");
      setCreando(false);
      setFiltro("planificado");
      await refresh();
      notifySuccess(
        "Fabricación planificada",
        "Podés abrir una orden y registrar los consumos reales.",
      );
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function cancelPlan() {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await cancelProductionPlan(activeCompanyId, cancelTarget.id);
      await refresh();
      setCancelTarget(null);
      notifySuccess("Plan cancelado");
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const verCostos = role === "administrador" || can("costos_produccion", "ver");
  const nuevo = can("produccion_planificacion", "crear") && (
    <Boton variante="principal" onClick={() => setCreando(true)}>
      <Plus size={17} aria-hidden="true" /> Nuevo plan
    </Boton>
  );
  const cambiar = (setter) => (event) => {
    setter(event.target.value);
    setRequestId(crypto.randomUUID());
  };

  return (
    <ProductionShell
      actions={nuevo && <div className="dx dx-pantalla-acciones">{nuevo}</div>}
    >
    <section className="dx dx-resumen planificar-pantalla">
      {plansQuery.isError && (
        <AvisoError titulo="No se pudieron cargar las planificaciones"
          texto={friendlyError(plansQuery.error)} onReintentar={() => plansQuery.refetch()} />
      )}
      {plansQuery.isPending && <Esqueleto />}
      {plansQuery.data && !plans.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay planes"
            texto="Un plan anota qué vas a fabricar y cuándo, sin mover ni reservar stock.">
            {nuevo}
          </Vacio>
        </div>
      )}
      {plans.length > 0 && (
        <div className="dx-tarjeta">
          <Filtros
            texto={buscar}
            onBuscar={setBuscar}
            etiqueta="Buscar producto o código"
            opciones={[
              ["planificado", "Pendientes"],
              ["terminado", "Completados"],
              ["cancelado", "Cancelados"],
              ["todos", "Todos"],
            ].map(([valor, nombre]) => ({
              valor,
              nombre,
              cantidad: valor === "todos" ? plans.length : plans.filter((plan) => plan.status === valor).length,
            }))}
            valor={filtro}
            onFiltrar={setFiltro}
          />
          {!visibles.length && <p className="dx-nota">No hay planes con ese filtro.</p>}
          <ul className="planes">
            {plansPager.visible.map((plan) => {
              const currentFormula = formulas.find(
                (entry) => entry.product_id === plan.product_id,
              );
              const changed = currentFormula?.version !== plan.formula_version;
              const job = jobs.find((entry) => entry.plan_id === plan.id);
              const estado = estados[plan.status] ?? { nombre: plan.status };
              const pendiente = plan.status === "planificado";
              return (
                <li key={plan.id}>
                  <div className="plan-datos">
                    <strong>{byId[plan.product_id]?.name ?? "Producto"}</strong>{" "}
                    <Insignia estado={estado.color}>{estado.nombre}</Insignia>
                    <small>
                      {formatQuantity(plan.quantity)}{" "}
                      {unidadDeCarga(plan.load_unit, byId[plan.product_id])} ·{" "}
                      {plan.due_on
                        ? `Previsto: ${new Date(`${plan.due_on}T12:00:00`).toLocaleDateString("es-AR")}`
                        : "Sin fecha"}
                      {" · "}Fórmula v{plan.formula_version}
                      {verCostos ? ` · Costo previsto $ ${money(plan.estimated_cost)}` : ""}
                    </small>
                    {pendiente && !job && changed && (
                      <small className="plan-aviso">La fórmula cambió. Creá un plan nuevo.</small>
                    )}
                    <MaterialesDelPlan lineas={plan.component_snapshot} byId={byId} />
                  </div>
                  <div className="plan-acciones">
                    {pendiente && job && (
                      <Link className="dx-boton" to={`/production/orders?job=${job.id}`}>
                        Ver orden · {job.status === "pendiente" ? "En cola" : "En fabricación"}
                      </Link>
                    )}
                    {pendiente && !job && !changed && (
                      <Link className="dx-boton" to={`/production/orders?plan=${plan.id}`}>
                        Crear orden
                      </Link>
                    )}
                    {pendiente && !job && can("produccion_planificacion", "editar") && (
                      <MasAcciones etiqueta="Más" grupos={[[
                        { nombre: "Cancelar plan", icono: <XCircle size={16} />, destructiva: true,
                          onClick: () => setCancelTarget(plan) },
                      ]]} />
                    )}
                    <CleanupButton
                      resource="planes"
                      id={plan.id}
                      label={byId[plan.product_id]?.name ?? "Planificación"}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <ListPager pager={plansPager} noun={["plan", "planes"]} sizes={[10, 25, 50]} />
        </div>
      )}

      <Dialogo
        abierto={creando}
        titulo="Nuevo plan"
        descripcion="Guardar el plan no modifica existencias ni reserva stock."
        ocupado={busy}
        ancho
        onCerrar={() => setCreando(false)}
      >
        <form onSubmit={submit}>
          <Campo etiqueta="Producto con fórmula" como="select" required value={productId}
            onChange={cambiar(setProductId)}>
            <option value="">Seleccionar producto…</option>
            {formulas.map((entry) => (
              <option key={entry.product_id} value={entry.product_id}>
                {byId[entry.product_id]?.code} ·{" "}
                {byId[entry.product_id]?.name}
              </option>
            ))}
          </Campo>
          <div className="plan-campos">
            <Campo etiqueta={`Cantidad ${otherUnit ? "a cargar" : "a fabricar"}${loadUnit ? ` (${loadUnit})` : ""}`} required type="number" min="0.000001" step="0.000001"
              value={quantity} onChange={cambiar(setQuantity)} />
            <Campo etiqueta="Fecha prevista (opcional)" type="date" value={dueOn}
              onChange={cambiar(setDueOn)} />
          </div>
          <Campo etiqueta="Depósito donde ingresarás el producto" como="select" required value={warehouseId}
            onChange={cambiar(setWarehouseId)}>
            <option value="">Seleccionar depósito…</option>
            {warehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {warehouse.name}
              </option>
            ))}
          </Campo>
          <Campo etiqueta="Observaciones" required minLength={3} maxLength={400} value={note}
            onChange={cambiar(setNote)} />
          {formula && (
            <NecesidadesPlan
              key={productId}
              lineas={required}
              saldos={balances}
              byId={byId}
              verStock={can("stock_saldos", "ver") && !balancesQuery.error}
              calculando={balancesQuery.isPending}
              error={balancesQuery.error ? friendlyError(balancesQuery.error) : ""}
            />
          )}
          <div className="dx-dialogo-pie">
            <Boton disabled={busy} onClick={() => setCreando(false)}>Volver</Boton>
            <Boton type="submit" variante="principal" cargando={busy}
              disabled={!can("produccion_planificacion", "crear")}>
              {busy ? "Guardando…" : "Crear plan"}
            </Boton>
          </div>
        </form>
      </Dialogo>

      <ConfirmDeleteDialog
        open={!!cancelTarget}
        title="¿Seguro que querés cancelar este plan?"
        description="El plan quedará en el historial como cancelado. No se modificará el stock."
        confirmLabel="Cancelar plan"
        busy={busy}
        onCancel={() => setCancelTarget(null)}
        onConfirm={cancelPlan}
      />
    </section>
    </ProductionShell>
  );
}
