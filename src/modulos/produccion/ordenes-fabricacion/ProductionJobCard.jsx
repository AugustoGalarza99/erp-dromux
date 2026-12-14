import CleanupButton from "../../../compartido/componentes/CleanupButton";
import WorkDetailsDialog from "./WorkDetailsDialog";
import JobComponentsTable from "./JobComponentsTable";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import "../../compras/cuentas-proveedores/supplierAccounts.css";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Download,
  PackageOpen,
  PackagePlus,
  RotateCcw,
  CheckCircle2,
  Play,
  Truck,
  XCircle,
} from "lucide-react";
import ActionDialog from "../../../compartido/componentes/ActionDialog";
import ConfirmDeleteDialog from "../../../compartido/componentes/ConfirmDeleteDialog";
import FinishJobDialog from "./FinishJobDialog";
import DeliveryNoteComposer from "../../stock/remitos/DeliveryNoteComposer";
import EnvasarDialog from "../envasado/EnvasarDialog";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import {
  notifyError,
  notifySuccess,
  friendlyError,
} from "../../../compartido/utilidades/notifications";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import { lotLabel, dateTimeEs } from "../../../compartido/utilidades/display";
import { listStockLots } from "../../stock/compartido/stock";
import {
  cancelProductionJob,
  issueProductionMaterial,
  listProductionBalances,
  returnProductionMaterial,
  startProductionJob,
} from "../compartido/production";
import { cancelJobWithStages } from "../compartido/productionDocuments";
import JobStages from "./JobStages";
import { ordenActiva } from "./etapas";
import { contar } from '../../../compartido/utilidades/plural';

const defaultIssue = () => ({
  componentId: "",
  warehouseId: "",
  lotCode: "",
  quantity: "",
  note: "Insumo retirado para fabricación",
});
const money = (value) =>
  Number(value).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const validQuantity = (value) =>
  /^\d+(?:\.\d{1,6})?$/.test(String(value)) &&
  Number(value) > 0 &&
  Number(value) < 1000000000000;

export default function ProductionJobCard({
  job,
  items,
  warehouses,
  allocations = [],
  remitos = [],
  jobs = [],
  stages = [],
  openedStages,
  onToggleStage,
  onUpdated,
  onPrint,
}) {
  const { activeCompanyId, can, role } = useAuth();
  const [action, setAction] = useState(null);
  const [issue, setIssue] = useState(defaultIssue);
  const [itemSearch, setItemSearch] = useState("");
  const [returnEntry, setReturnEntry] = useState(null);
  const [returnQuantity, setReturnQuantity] = useState("");
  const [returnNote, setReturnNote] = useState(
    "No utilizado en la fabricación",
  );
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [issuing, setIssuing] = useState(false);
  const requests = useRef(new Map());
  const itemName = (id) =>
    items.find((item) => item.id === id)?.name ?? "Insumo";
  const product = items.find((item) => item.id === job.product_id);
  const events = [...(job.production_job_events ?? [])].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at),
  );
  // Lo más reciente primero y paginado: una orden grande puede tener cientos de movimientos.
  const eventsPager = usePagedList([...events].reverse(), { pageSize: 10 });
  const expected = job.formula_snapshot ?? [];
  const net = new Map();
  for (const event of events) {
    net.set(
      event.component_id,
      (net.get(event.component_id) ?? 0) +
        (event.kind === "entrega" ? 1 : -1) * Number(event.quantity),
    );
  }
  const remaining = expected.filter(
    (line) =>
      Number(line.quantity) - (net.get(line.component_id) ?? 0) > 0.000001,
  ).length;
  // En una orden terminada ya no falta nada: interesa en qué se apartó de la fórmula.
  const different = expected.filter(
    (line) =>
      Math.abs(Number(line.quantity) - (net.get(line.component_id) ?? 0)) > 0.000001,
  ).length;
  const actualCost = events.reduce(
    (sum, entry) =>
      sum +
      (entry.kind === "entrega" ? 1 : -1) *
        Number(entry.quantity) *
        Number(entry.unit_cost),
    0,
  );
  // Con permiso completo (crear órdenes y Stock) se puede todo desde la orden. Quien solo opera
  // órdenes entrega insumos de la fórmula o ya entregados y termina; el servidor exige lo mismo.
  const canFull = can("produccion_ordenes", "crear") && can("stock", "crear");
  const canOperate = can("produccion_ordenes", "editar") && can("stock_saldos", "ver");
  const canIssue = canFull || canOperate;
  const canReturn = can("produccion_ordenes", "editar")
    && (can("stock", "crear") || can("stock_saldos", "ver"));
  const chosen = items.find((item) => item.id === issue.componentId);
  const eligible = items.filter(
    (item) =>
      ["materia_prima", "semielaborado", "insumo"].includes(
        item.item_type,
      ) && item.active !== false
      && (canFull || net.has(item.id)
        || expected.some((line) => line.component_id === item.id)),
  );
  const balanceQuery = useQuery({
    queryKey: ["job-material-balance", activeCompanyId, issue.componentId],
    queryFn: () => listProductionBalances(activeCompanyId, [issue.componentId]),
    enabled: Boolean(
      activeCompanyId && action === "issue" && issue.componentId,
    ),
  });
  const lotsQuery = useQuery({
    queryKey: [
      "job-material-lots",
      activeCompanyId,
      issue.componentId,
      issue.warehouseId,
    ],
    queryFn: () =>
      listStockLots(activeCompanyId, issue.componentId, issue.warehouseId),
    enabled: Boolean(
      activeCompanyId &&
      action === "issue" &&
      chosen?.track_lots &&
      issue.warehouseId,
    ),
  });
  const available = chosen?.infinite_stock
    ? Infinity
    : chosen?.track_lots
      ? Number(
          (lotsQuery.data ?? []).find((lot) => lot.code === issue.lotCode)
            ?.available ?? 0,
        )
      : Number(
          (balanceQuery.data ?? []).find(
            (balance) => balance.warehouse_id === issue.warehouseId,
          )?.quantity ?? 0,
        );

  function requestFor(key, fingerprint) {
    const previous = requests.current.get(key);
    if (previous?.fingerprint === fingerprint) return previous.id;
    const id = crypto.randomUUID();
    requests.current.set(key, { fingerprint, id });
    return id;
  }

  function chooseIssue(id) {
    const line = expected.find((entry) => entry.component_id === id);
    const remainingAmount = Math.max(
      0,
      Number(line?.quantity ?? 0) - Number(net.get(id) ?? 0),
    );
    const suggested = allocations.find((entry) => entry.component_id === id);
    setIssue((current) => ({
      ...current,
      componentId: id,
      warehouseId: suggested?.warehouse_id ?? "",
      lotCode: suggested?.lot_code ?? "",
      quantity: remainingAmount
        ? String(
            Number(
              Math.min(
                remainingAmount,
                Number(suggested?.quantity ?? remainingAmount),
              ).toFixed(6),
            ),
          )
        : "",
    }));
  }

  function askIssue(event) {
    event.preventDefault();
    if (busy || !validQuantity(issue.quantity) || !issue.warehouseId || issue.note.trim().length < 3 || (!chosen?.infinite_stock && Number(issue.quantity) > available) || (chosen?.track_lots && !issue.lotCode)) {
      notifyError(new Error("Revisá stock, cantidad, depósito y lote."));
      return;
    }
    setConfirm("issue");
  }

  async function saveIssue() {
    if (
      busy ||
      !validQuantity(issue.quantity) ||
      !issue.warehouseId ||
      issue.note.trim().length < 3 ||
      (!chosen?.infinite_stock && Number(issue.quantity) > available) ||
      (chosen?.track_lots && !issue.lotCode)
    ) {
      notifyError(new Error("Revisá stock, cantidad, depósito y lote."));
      return;
    }
    setBusy(true);
    try {
      await issueProductionMaterial(
        activeCompanyId,
        job.id,
        issue,
        requestFor("issue", JSON.stringify(issue)),
      );
      requests.current.delete("issue");
      setIssue(defaultIssue());
      setAction(null);
      await onUpdated();
      notifySuccess(
        "Insumo retirado",
        "Se descontó del stock y quedó asociado a esta orden.",
      );
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  function openReturn(entry) {
    setReturnEntry(entry);
    setReturnQuantity("");
    setReturnNote("No utilizado en la fabricación");
    setAction("return");
  }

  function askReturn(event) {
    event.preventDefault();
    if (!returnEntry || !validQuantity(returnQuantity) || busy) return;
    setConfirm("return");
  }

  async function saveReturn() {
    if (!returnEntry || !validQuantity(returnQuantity) || busy) return;
    const returned = events
      .filter((row) => row.kind === "devolucion" && row.issue_id === returnEntry.id)
      .reduce((sum, row) => sum + Number(row.quantity), 0);
    if (Number(returnQuantity) > Number(returnEntry.quantity) - returned) {
      notifyError(new Error("La devolución supera lo entregado."));
      return;
    }
    setBusy(true);
    try {
      const payload = {
        id: returnEntry.id,
        quantity: returnQuantity,
        note: returnNote,
      };
      await returnProductionMaterial(
        activeCompanyId,
        job.id,
        returnEntry.id,
        returnQuantity,
        returnNote,
        requestFor(`return:${returnEntry.id}`, JSON.stringify(payload)),
      );
      requests.current.delete(`return:${returnEntry.id}`);
      setAction(null);
      await onUpdated();
      notifySuccess("Insumo devuelto", "Volvió al depósito y lote originales.");
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setBusy(true);
    try {
      await startProductionJob(activeCompanyId, job.id);
      await onUpdated();
      notifySuccess("Fabricación iniciada");
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  // Etapas sin cancelar: al cancelar esta orden hay que resolver qué pasa con ellas.
  const hasLiveStages = jobs.some(
    (entry) => entry.parent_id === job.id && entry.status !== "cancelada",
  );
  const pendingStages = jobs.filter(
    (entry) => entry.parent_id === job.id && ordenActiva(entry),
  );
  // Una orden ya cerrada puede haber dejado etapas en cola que siguen reservando material.
  const hasQueuedStages = pendingStages.some(
    (entry) =>
      entry.status === "pendiente" && !entry.production_job_events?.length,
  );

  async function cancel(event) {
    event.preventDefault();
    if (cancelReason.trim().length < 5 || busy) return;
    setBusy(true);
    try {
      if (hasLiveStages) {
        const result = await cancelJobWithStages(
          activeCompanyId,
          job.id,
          cancelReason,
        );
        setAction(null);
        await onUpdated();
        notifySuccess(
          ordenActiva(job) ? "Orden cancelada" : "Etapas canceladas",
          [
            `Etapas canceladas: ${result.cancelled}.`,
            result.active.length
              ? `Siguen activas porque ya se trabajó en ellas: OF ${result.active.join(", ")}.`
              : "",
          ].join(" "),
        );
      } else {
        await cancelProductionJob(activeCompanyId, job.id, cancelReason);
        setAction(null);
        await onUpdated();
        notifySuccess("Orden cancelada");
      }
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const active = ordenActiva(job);
  const options = eligible.filter((item) =>
    `${item.code} ${item.name}`
      .toLowerCase()
      .includes(itemSearch.toLowerCase()),
  );
  if (chosen && !options.some((item) => item.id === chosen.id))
    options.unshift(chosen);

  return (
    <article className="production-job">
      <header className="production-job-head">
        <div>
          <strong>
            OF {job.number} · {product?.name ?? "Producto"}
          </strong>
          <small>
            {new Date(job.created_at).toLocaleDateString("es-AR")}
            {" · "}Fórmula v{job.formula_version}
            {job.due_on &&
              ` · Prevista ${new Date(`${job.due_on}T12:00:00`).toLocaleDateString("es-AR")}`}
          </small>
        </div>
        <span className={`production-badge ${job.status}`}>
          {
            {
              pendiente: "En cola",
              en_proceso: "En proceso",
              terminada: "Terminada",
              cancelada: "Cancelada",
            }[job.status]
          }
        </span>
      </header>
      {job.parent_number != null && (
        <p className="production-job-parent">
          Etapa de <strong>OF {job.parent_number}</strong>
          {job.parent_status === "cancelada" && " (cancelada)"}
        </p>
      )}
      <div className="production-job-summary">
        <span>
          Planificado{" "}
          <strong>
            {formatQuantity(job.planned_quantity)} {product?.units?.symbol}
          </strong>
        </span>
        <span>
          Salida esperada{" "}
          <strong>
            {formatQuantity(job.expected_output ?? job.planned_quantity)}{" "}
            {product?.units?.symbol}
          </strong>
        </span>
        <span>
          Obtenido{" "}
          <strong>
            {job.actual_quantity == null
              ? "Pendiente"
              : `${formatQuantity(job.actual_quantity)} ${product?.units?.symbol ?? ""}`}
          </strong>
        </span>
        {job.status !== "cancelada" && (
          <span>
            {job.status === "terminada" ? "Insumos con diferencia" : "Insumos pendientes"}{" "}
            <strong>
              {job.status === "terminada" ? different : remaining} de {expected.length}
            </strong>
          </span>
        )}
        {(role === "administrador" || can("costos_produccion", "ver")) && (
          <span>
            Costo consumido <strong>$ {money(actualCost)}</strong>
          </span>
        )}
      </div>
      {stages.length > 0 && (
        <JobStages
          stages={stages}
          jobs={jobs}
          items={items}
          opened={openedStages}
          onToggle={onToggleStage}
        />
      )}
      <JobComponentsTable
        expected={expected}
        net={net}
        allocations={allocations}
        warehouses={warehouses}
        items={items}
        active={active}
      />
      {remitos.length > 0 && (
        <p className="production-linked-notes">
          Remitos:{" "}
          {remitos.map((note, index) => (
            <span key={note.id}>
              {index > 0 && " · "}
              {can("stock_remitos", "ver") ? (
                <Link to="/inventory/delivery-notes">Nº {note.number}</Link>
              ) : (
                `Nº ${note.number}`
              )}
              {note.status === "anulado" && " (anulado)"}
            </span>
          ))}
        </p>
      )}
      {action === "details" && (
        <WorkDetailsDialog
          job={job}
          onUpdated={onUpdated}
          onClose={() => setAction(null)}
        />
      )}
      <div className="production-job-buttons">
        <CleanupButton
          resource="ordenes"
          id={job.id}
          label={`OF ${job.number} · ${product?.name ?? "Producto"}`}
          onRemoved={onUpdated}
        />
        {job.status !== "cancelada" && can("produccion_ordenes", "editar") && (
          <button
            type="button"
            className="button outline"
            onClick={() => setAction("details")}
          >
            Envasado y controles
          </button>
        )}
        <button
          type="button"
          className="button outline"
          onClick={() => onPrint(job)}
        >
          <Download size={16} /> PDF del proceso
        </button>
        {job.status === "pendiente" && can("produccion_ordenes", "editar") && (
          <button
            type="button"
            className="button outline"
            disabled={busy}
            onClick={start}
          >
            <Play size={16} /> Iniciar
          </button>
        )}
        {job.status === "terminada" && can("produccion_envasado", "crear") && can("stock", "crear") && (
          <button
            type="button"
            className="button primary"
            onClick={() => setAction("envasar")}
          >
            <PackageOpen size={16} /> Envasar
          </button>
        )}
        {active && canFull && (
          <button
            type="button"
            className="button primary"
            onClick={() => setAction("remito")}
          >
            <Truck size={16} /> Remito de entrega
          </button>
        )}
        {active && canIssue && (
          <button
            type="button"
            className={`button ${canFull ? "outline" : "primary"}`}
            onClick={() => setAction("issue")}
          >
            <PackagePlus size={16} /> {canFull ? "Agregar insumo sin remito" : "Entregar insumo"}
          </button>
        )}
        {job.status === "en_proceso" && canIssue && (
          <button
            type="button"
            className="button outline"
            onClick={() => setAction("finish")}
          >
            <CheckCircle2 size={16} /> Terminar fabricación
          </button>
        )}
        {active && can("produccion_ordenes", "gestionar") && (
          <button
            type="button"
            className="button outline"
            onClick={() => setAction("cancel")}
          >
            <XCircle size={16} /> Cancelar orden
          </button>
        )}
        {!active && hasQueuedStages && can("produccion_ordenes", "gestionar") && (
          <button
            type="button"
            className="button outline"
            onClick={() => setAction("cancel")}
          >
            <XCircle size={16} /> Cancelar etapas en cola
          </button>
        )}
      </div>
      <details className="production-movements">
        <summary>Historial de insumos ({contar(events.length, 'movimiento', 'movimientos')})</summary>
        {events.length === 0 && <p>Todavía no se entregaron materiales.</p>}
        {eventsPager.visible.map((entry) => {
          const returned = events
            .filter((row) => row.kind === "devolucion" && row.issue_id === entry.id)
            .reduce((sum, row) => sum + Number(row.quantity), 0);
          const open =
            entry.kind === "entrega" ? Number(entry.quantity) - returned : 0;
          return (
            <div className="production-job-event" key={entry.id}>
              <span>
                {entry.kind === "entrega" ? "Entregado" : "Devuelto"} ·{" "}
                {itemName(entry.component_id)}
                {" · "}
                {formatQuantity(entry.quantity)}
                {entry.lot_code && ` · Lote ${lotLabel(entry.lot_code)}`}
              </span>
              <small>
                {entry.note} ·{" "}
                {dateTimeEs(entry.created_at)}
              </small>
              {open > 0.000001 &&
                job.status === "en_proceso" &&
                canReturn && (
                  <button
                    type="button"
                    className="production-link"
                    onClick={() => openReturn(entry)}
                  >
                    <RotateCcw size={15} /> Devolver hasta{" "}
                    {formatQuantity(open)}
                  </button>
                )}
            </div>
          );
        })}
        <ListPager pager={eventsPager} noun={["movimiento", "movimientos"]} sizes={[10, 25, 50]} />
      </details>
      <ActionDialog
        open={action === "remito"}
        title="Entrega de materiales para fabricación"
        description="Un remito vinculado registra los consumos y descuenta stock una sola vez."
        busy={issuing}
        onClose={() => {
          if (!issuing) setAction(null);
        }}
      >
        {action === "remito" && (
          <DeliveryNoteComposer
            items={items}
            warehouses={warehouses}
            jobs={[job]}
            allocations={allocations}
            initialKind="produccion"
            initialJobId={job.id}
            onCancel={() => {
              if (!issuing) setAction(null);
            }}
            onBusyChange={setIssuing}
            onIssued={async () => {
              setAction(null);
              await onUpdated();
            }}
          />
        )}
      </ActionDialog>
      <ActionDialog
        open={action === "issue"}
        title={canFull ? "Agregar insumo sin remito" : "Entregar insumo"}
        description="La entrega descuenta stock y se suma al consumo de la orden."
        busy={busy}
        onClose={() => setAction(null)}
      >
        <form onSubmit={askIssue}>
          <label>
            Buscar insumo
            <input
              type="search"
              value={itemSearch}
              placeholder="Filtrar por nombre o código"
              onChange={(event) => setItemSearch(event.target.value)}
            />
          </label>
          <label>
            Material o semielaborado
            <select
              required
              value={issue.componentId}
              onChange={(event) => chooseIssue(event.target.value)}
            >
              <option value="">Seleccionar…</option>
              {options.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.code} · {item.name}
                </option>
              ))}
            </select>
          </label>
          <div className="production-two-columns">
            <label>
              Depósito de origen
              <select
                required
                value={issue.warehouseId}
                onChange={(event) =>
                  setIssue((current) => ({
                    ...current,
                    warehouseId: event.target.value,
                    lotCode: "",
                  }))
                }
              >
                <option value="">Seleccionar…</option>
                {warehouses.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Cantidad entregada
              <input
                required
                type="number"
                min="0.000001"
                step="0.000001"
                value={issue.quantity}
                onChange={(event) =>
                  setIssue((current) => ({
                    ...current,
                    quantity: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          {chosen?.track_lots && (
            <label>
              Lote de origen
              <select
                required
                value={issue.lotCode}
                onChange={(event) =>
                  setIssue((current) => ({
                    ...current,
                    lotCode: event.target.value,
                  }))
                }
              >
                <option value="">Seleccionar…</option>
                {(lotsQuery.data ?? [])
                  .filter((lot) => Number(lot.available) > 0)
                  .map((lot) => (
                    <option key={lot.id} value={lot.code}>
                      {lotLabel(lot.code)} · {formatQuantity(lot.available)} disponibles
                    </option>
                  ))}
              </select>
            </label>
          )}
          {chosen && issue.warehouseId && (
            <small>Disponible: {formatQuantity(available)}</small>
          )}
          <label>
            Motivo / detalle
            <input
              required
              minLength={3}
              maxLength={300}
              value={issue.note}
              onChange={(event) =>
                setIssue((current) => ({
                  ...current,
                  note: event.target.value,
                }))
              }
            />
          </label>
          {(balanceQuery.error || lotsQuery.error) && (
            <p role="alert" className="error">
              {friendlyError(balanceQuery.error || lotsQuery.error)}
            </p>
          )}
          <div className="erp-action-dialog-actions">
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() => setAction(null)}
            >
              Volver
            </button>
            <button
              className="button primary"
              disabled={
                busy ||
                !canIssue ||
                !issue.componentId ||
                !issue.warehouseId ||
                !validQuantity(issue.quantity) ||
                (!chosen?.infinite_stock &&
                  Number(issue.quantity) > available) ||
                (chosen?.track_lots && !issue.lotCode)
              }
            >
              Registrar entrega
            </button>
          </div>
        </form>
      </ActionDialog>
      <ActionDialog
        open={action === "return"}
        title="Devolver insumo"
        description="El material vuelve al mismo depósito y lote del que salió."
        busy={busy}
        onClose={() => setAction(null)}
      >
        <form onSubmit={askReturn}>
          <p>{returnEntry && itemName(returnEntry.component_id)}</p>
          <label>
            Cantidad a devolver
            <input
              required
              type="number"
              min="0.000001"
              step="0.000001"
              value={returnQuantity}
              onChange={(event) => setReturnQuantity(event.target.value)}
            />
          </label>
          <label>
            Motivo
            <input
              required
              minLength={3}
              maxLength={300}
              value={returnNote}
              onChange={(event) => setReturnNote(event.target.value)}
            />
          </label>
          <div className="erp-action-dialog-actions">
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() => setAction(null)}
            >
              Volver
            </button>
            <button
              className="button primary"
              disabled={busy || !validQuantity(returnQuantity)}
            >
              Devolver al stock
            </button>
          </div>
        </form>
      </ActionDialog>
      {action === "envasar" && (
        <EnvasarDialog
          granelId={job.product_id}
          orden={job}
          onClose={() => setAction(null)}
          onListo={onUpdated}
        />
      )}
      {action === "finish" && (
        <FinishJobDialog
          job={job}
          product={product}
          items={items}
          warehouses={warehouses}
          events={events}
          allocations={allocations}
          companyId={activeCompanyId}
          pendingStages={pendingStages}
          onClose={() => setAction(null)}
          onFinished={async () => {
            setAction(null);
            await onUpdated();
          }}
        />
      )}
      <ConfirmDeleteDialog
        open={confirm === "issue"}
        intent="primary"
        title="¿Confirmás la entrega del insumo?"
        description={`Se descontarán ${formatQuantity(issue.quantity || 0)} de ${chosen?.name ?? "insumo"} del stock y quedarán asociados a esta orden.`}
        confirmLabel="Confirmar y descontar stock"
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await saveIssue();
          setConfirm(null);
        }}
      />
      <ConfirmDeleteDialog
        open={confirm === "return"}
        intent="primary"
        title="¿Confirmás la devolución al stock?"
        description={`Volverán ${formatQuantity(returnQuantity || 0)} de ${returnEntry ? itemName(returnEntry.component_id) : "insumo"} al depósito y lote de origen.`}
        confirmLabel="Confirmar y sumar stock"
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await saveReturn();
          setConfirm(null);
        }}
      />
      <ActionDialog
        open={action === "cancel"}
        title={
          active
            ? "¿Seguro que querés cancelar la orden?"
            : "¿Seguro que querés cancelar las etapas en cola?"
        }
        description={
          active
            ? "Devolvé todos los insumos pendientes antes de cancelar."
            : "Esta orden ya está cerrada: solo cambian sus etapas sin material entregado."
        }
        busy={busy}
        onClose={() => setAction(null)}
      >
        <form onSubmit={cancel}>
          {active && hasLiveStages && (
            <p role="note">
              También se cancelarán sus etapas que estén en cola y sin material entregado.
              Las que ya se estén trabajando seguirán activas y su producción quedará libre.
            </p>
          )}
          <label>
            Motivo de cancelación
            <textarea
              required
              minLength={5}
              maxLength={300}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
            />
          </label>
          <div className="erp-action-dialog-actions">
            <button
              type="button"
              className="button outline"
              disabled={busy}
              onClick={() => setAction(null)}
            >
              Volver
            </button>
            <button
              className="button erp-confirm-danger"
              disabled={busy || cancelReason.trim().length < 5}
            >
              {active ? "Cancelar orden" : "Cancelar etapas"}
            </button>
          </div>
        </form>
      </ActionDialog>
    </article>
  );
}
