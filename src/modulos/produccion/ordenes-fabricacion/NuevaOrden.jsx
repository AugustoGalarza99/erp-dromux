import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Boton from "../../../compartido/componentes/Boton";
import Dialogo from "../../../compartido/componentes/Dialogo";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { friendlyError, notifyError, notifySuccess } from "../../../compartido/utilidades/notifications";
import { cantidad } from "../../../compartido/utilidades/formato";
import {
  createWorkOrder,
  createWorkOrderWithStages,
  previewStages,
} from "../compartido/productionDocuments";
import ConsumoReal, { freshInput, validQuantity } from "./ConsumoReal";
import MaterialesNecesarios from "./MaterialesNecesarios";
import StagesPreview from "./StagesPreview";
import WorkOrderOptions from "./WorkOrderOptions";
import { unidadDeCarga, unidadProducto } from "../compartido/unidadCarga";

/*
 * Alta de una orden en tres pasos: producto, materiales (y etapas) y revisar. «Ya está
 * fabricado» es una opción del último paso: crea y termina en una sola operación.
 */
export default function NuevaOrden({ abierto, planId, params, consultas, onCerrar, onCreada }) {
  const { activeCompanyId, user, can } = useAuth();
  const { items: itemsQuery, formulas: formulasQuery, depositos, ordenes, planes: plansQuery } = consultas;
  const items = itemsQuery.data ?? [];
  const formulas = formulasQuery.data ?? [];
  const warehouses = depositos.data ?? [];
  const jobs = ordenes.data ?? [];
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [workOptions, setWorkOptions] = useState({
    packaging: [],
    observations: {},
  });
  const [actual, setActual] = useState("1");
  const [warehouseId, setWarehouseId] = useState("");
  const [paso, setPaso] = useState(0);
  const [mode, setMode] = useState("queue");
  const [dueOn, setDueOn] = useState("");
  const [note, setNote] = useState("Orden de fabricación");
  const [varianceNote, setVarianceNote] = useState("");
  const [outputLot, setOutputLot] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [inputs, setInputs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [finishRequestId, setFinishRequestId] = useState(() =>
    crypto.randomUUID(),
  );
  const [withStages, setWithStages] = useState(true);

  const plan = plansQuery.data?.find((entry) => entry.id === planId);
  const product = items.find((entry) => entry.id === productId);
  const formula = formulas.find((entry) => entry.product_id === productId);
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  const yieldFactor = product?.yield_enabled ? Number(product.yield_factor) : 1;
  const expectedOutput = Number((Number(quantity) * yieldFactor).toFixed(6));
  const theoretical =
    formula?.production_formula_lines.map((line) => ({
      componentId: line.component_id,
      expected:
        (Number(line.quantity) * Number(quantity)) /
        Number(formula.batch_quantity),
    })) ?? [];
  // Las etapas solo se ofrecen al dejar la orden en cola y si la fórmula lleva semielaborados.
  const offersStages =
    abierto &&
    mode === "queue" &&
    theoretical.some(
      (line) => byId[line.componentId]?.item_type === "semielaborado",
    );
  const stagesQuery = useQuery({
    queryKey: [
      "production-stages-preview",
      user?.id,
      activeCompanyId,
      productId,
      quantity,
      formula?.version,
    ],
    queryFn: () => previewStages(activeCompanyId, productId, quantity),
    enabled: Boolean(
      activeCompanyId &&
        offersStages &&
        validQuantity(quantity) &&
        can("produccion_ordenes", "crear"),
    ),
    retry: false,
  });
  const useStages =
    offersStages && withStages && (stagesQuery.data?.length ?? 0) > 0;
  // Con la casilla marcada no se crea hasta saber qué etapas corresponden.
  const stagesBlocked =
    offersStages && withStages && (stagesQuery.isPending || stagesQuery.isError);

  useEffect(() => {
    setWithStages(true);
    setWorkOptions({ packaging: [], observations: {} });
    setProductId("");
    setWarehouseId("");
    setQuantity("1");
    setActual("1");
    setInputs([]);
    setRequestId(crypto.randomUUID());
    setFinishRequestId(crypto.randomUUID());
  }, [activeCompanyId]);

  // Desde Reposición se llega con el producto y la cantidad ya elegidos.
  useEffect(() => {
    const sugerido = params.get("product");
    if (planId || params.get("new") !== "1" || !sugerido) return;
    setProductId(sugerido);
    const cantidad = params.get("quantity");
    if (cantidad && validQuantity(cantidad)) setQuantity(cantidad);
  }, [params]);

  useEffect(() => {
    if (!plan) return;
    setProductId(plan.product_id);
    setQuantity(String(plan.quantity));
    setActual(String(plan.quantity));
    setWarehouseId(plan.warehouse_id);
    setDueOn(plan.due_on ?? "");
    setNote(plan.note);
    setInputs([]);
  }, [plan?.id, activeCompanyId]);

  useEffect(() => {
    if (mode !== "complete" || !formula) return;
    setInputs((current) => {
      const standard = formula.production_formula_lines.map((line) => {
        const previous = current.find(
          (row) => row.componentId === line.component_id,
        );
        return (
          previous ?? {
            ...freshInput(line.component_id),
            quantity: String(
              Number(
                (
                  (Number(line.quantity) * Number(quantity)) /
                  Number(formula.batch_quantity)
                ).toFixed(6),
              ),
            ),
          }
        );
      });
      return [
        ...standard,
        ...current.filter(
          (row) =>
            row.rowId &&
            !formula.production_formula_lines.some(
              (line) => line.component_id === row.componentId,
            ),
        ),
      ];
    });
  }, [mode, productId, formula?.version, quantity]);

  useEffect(() => {
    setActual(String(expectedOutput));
  }, [quantity, productId, yieldFactor]);

  async function submit(event) {
    event.preventDefault();
    if (
      busy ||
      stagesBlocked ||
      !formula ||
      !validQuantity(quantity) ||
      !warehouseId ||
      !can("produccion_ordenes", "crear") ||
      (mode === "complete" && !can("stock", "crear")) ||
      (planId &&
        (plan?.status !== "planificado" ||
          jobs.some((job) => job.plan_id === planId)))
    )
      return;
    if (mode === "complete") {
      const mismatch =
        Math.abs(Number(actual) - expectedOutput) > 0.000001 ||
        inputs.some((input) => {
          const expected = theoretical.find(
            (line) => line.componentId === input.componentId,
          );
          return (
            !expected ||
            Math.abs(Number(input.quantity) - expected.expected) > 0.000001
          );
        });
      if (
        !validQuantity(actual) ||
        (product?.track_lots && !outputLot.trim()) ||
        !inputs.length ||
        new Set(inputs.map((input) => input.componentId)).size !==
          inputs.length ||
        inputs.some(
          (input) =>
            !validQuantity(input.quantity) ||
            !input.warehouseId ||
            !input.componentId ||
            (byId[input.componentId]?.track_lots && !input.lotCode),
        ) ||
        (mismatch && varianceNote.trim().length < 5)
      ) {
        notifyError(
          new Error(
            "Revisá cantidades usadas, lotes y motivo de las diferencias.",
          ),
        );
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "queue") {
        const values = {
          productId,
          quantity,
          warehouseId,
          dueOn,
          note,
          planId,
          workOptions,
        };
        if (useStages) {
          await createWorkOrderWithStages(activeCompanyId, values, requestId);
          notifySuccess(
            `${stagesQuery.data.length + 1} órdenes creadas`,
            "La orden principal y las de sus semielaborados quedaron en cola.",
          );
        } else {
          await createWorkOrder(activeCompanyId, values, requestId);
          notifySuccess(
            "Orden creada",
            "Se reservó el stock libre para la orden.",
          );
        }
      } else {
        await createWorkOrder(
          activeCompanyId,
          {
            productId,
            quantity,
            warehouseId,
            dueOn,
            note,
            planId,
            workOptions,
          },
          requestId,
          {
            actual,
            lot: outputLot.trim(),
            expiry: expiresOn || null,
            variance: varianceNote.trim(),
            inputs: inputs.map((input) => ({
              component_id: input.componentId,
              warehouse_id: input.warehouseId,
              lot_code: input.lotCode || null,
              quantity: input.quantity,
            })),
            request: finishRequestId,
          },
        );
        notifySuccess(
          "Fabricación completada",
          "Se descontaron los materiales usados y se ingresó lo fabricado.",
        );
      }
      setRequestId(crypto.randomUUID());
      setFinishRequestId(crypto.randomUUID());
      setProductId("");
      setQuantity("1");
      setActual("1");
      setInputs([]);
      setWorkOptions({ packaging: [], observations: {} });
      setOutputLot("");
      setVarianceNote("");
      await onCreada();
      setPaso(0);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const planTaken = jobs.some((job) => job.plan_id === planId);
  const canSubmit =
    can("produccion_ordenes", "crear") &&
    (mode === "queue" || can("stock", "crear")) &&
    !busy &&
    !stagesBlocked &&
    !!formula &&
    validQuantity(quantity) &&
    !!warehouseId &&
    note.trim().length >= 3 &&
    (!planId ||
      (plan?.status === "planificado" &&
        !planTaken &&
        formula.version === plan.formula_version));
  const planMal = planId && (!plan || plan.status !== "planificado" || planTaken
    || (formula && formula.version !== plan.formula_version));
  const paso1Listo = Boolean(formula) && validQuantity(quantity) && Boolean(warehouseId) && !planMal;
  const unidad = unidadProducto(product);
  const unidadCarga = unidadDeCarga(product?.load_unit, product);
  const otraUnidad = unidadCarga !== unidad;
  const deposito = warehouses.find((entry) => entry.id === warehouseId)?.name ?? "";

  return (
    <Dialogo
      abierto={abierto}
      ancho
      titulo="Nueva orden de fabricación"
      pasos={["Producto", "Materiales", "Revisar"]}
      paso={paso}
      ocupado={busy}
      onCerrar={() => {
        setPaso(0);
        onCerrar();
      }}
    >
      {planId && <p className="dx-nota">Orden basada en un plan de fabricación.</p>}
      {planMal && (
        <p className="orden-error" role="alert">
          {plansQuery.isPending
            ? "Cargando el plan…"
            : plansQuery.isError
              ? friendlyError(plansQuery.error)
              : planTaken
                ? "Este plan ya tiene una orden vinculada."
                : "El plan no está pendiente o su fórmula cambió."}
        </p>
      )}

      {paso === 0 && (
        <form onSubmit={(event) => { event.preventDefault(); if (paso1Listo) setPaso(1); }}>
          <label>
            Producto con fórmula
            <select
              required
              value={productId}
              disabled={!!planId}
              onChange={(event) => {
                setProductId(event.target.value);
                setInputs([]);
                setRequestId(crypto.randomUUID());
              }}
            >
              <option value="">Elegir producto…</option>
              {formulas
                .filter((entry) => byId[entry.product_id]?.active !== false)
                .map((entry) => (
                  <option key={entry.product_id} value={entry.product_id}>
                    {byId[entry.product_id]?.code} · {byId[entry.product_id]?.name}
                  </option>
                ))}
            </select>
          </label>
          {!formulasQuery.isPending && !formulas.length && (
            <p className="dx-nota">Para crear una orden, primero cargá la fórmula del producto en Fórmulas.</p>
          )}
          <div className="orden-columnas">
            <label>
              Cantidad {otraUnidad ? "a cargar" : "a fabricar"} {unidadCarga && `(${unidadCarga})`}
              <input
                required
                type="number"
                min="0.000001"
                step="0.000001"
                disabled={!!planId}
                value={quantity}
                onChange={(event) => {
                  setQuantity(event.target.value);
                  setActual(event.target.value);
                  setInputs([]);
                }}
              />
            </label>
            <label>
              Depósito de destino
              <select
                required
                disabled={!!planId}
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
              >
                <option value="">Elegir depósito…</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>
                ))}
              </select>
            </label>
          </div>
          {(yieldFactor !== 1 || otraUnidad) && (
            <p className="dx-nota">
              Salida esperada: <strong>{cantidad(expectedOutput, { unidad })}</strong> · factor {yieldFactor.toLocaleString("es-AR")}
            </p>
          )}
          <div className="dx-dialogo-pie">
            <Boton type="submit" variante="principal" disabled={!paso1Listo}>Seguir</Boton>
          </div>
        </form>
      )}

      {paso === 1 && (
        <>
          {offersStages && (
            <StagesPreview query={stagesQuery} items={items} checked={withStages} onChange={setWithStages} />
          )}
          <MaterialesNecesarios lineas={theoretical} items={items} productId={productId} quantity={quantity} />
          <div className="dx-dialogo-pie">
            <Boton onClick={() => setPaso(0)}>Atrás</Boton>
            <Boton variante="principal" disabled={stagesBlocked} onClick={() => setPaso(2)}>Seguir</Boton>
          </div>
        </>
      )}

      {paso === 2 && (
        <form onSubmit={submit}>
          <p>
            <strong>{product?.name}</strong> · {cantidad(quantity, { unidad: unidadCarga })}
            {otraUnidad && ` → salen ${cantidad(expectedOutput, { unidad })}`} · entra en {deposito}
            {useStages && ` · se crean ${stagesQuery.data.length + 1} órdenes`}
          </p>
          <div className="dx-vistas" role="group" aria-label="Cómo se registra">
            <button type="button" className="dx-vista" aria-pressed={mode === "queue"} onClick={() => setMode("queue")}>
              Dejar en cola
            </button>
            {can("stock", "crear") && (
              <button type="button" className="dx-vista" aria-pressed={mode === "complete"} onClick={() => setMode("complete")}>
                Ya está fabricado
              </button>
            )}
          </div>
          <p className="dx-nota">
            {mode === "queue"
              ? "Crear la orden reserva el stock libre, sin descontarlo. Se descuenta al entregar los materiales."
              : "Se crea la orden terminada: descuenta los materiales usados e ingresa lo fabricado."}
          </p>
          {mode === "complete" && (
            <ConsumoReal
              companyId={activeCompanyId}
              items={items}
              warehouses={warehouses}
              formula={formula}
              theoretical={theoretical}
              inputs={inputs}
              setInputs={setInputs}
              product={product}
              actual={actual}
              setActual={setActual}
              outputLot={outputLot}
              setOutputLot={setOutputLot}
              expiresOn={expiresOn}
              setExpiresOn={setExpiresOn}
              varianceNote={varianceNote}
              setVarianceNote={setVarianceNote}
            />
          )}
          <details className="orden-plegable" open={note.trim().length < 3 || undefined}>
            <summary>Fecha, observaciones y envasado</summary>
            <div className="orden-bloque">
              <label>
                Fecha de entrega (opcional)
                <input type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
              </label>
              <label>
                Observaciones
                <input minLength={3} maxLength={400} value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
              <WorkOrderOptions value={workOptions} onChange={setWorkOptions} />
            </div>
          </details>
          <div className="dx-dialogo-pie">
            <Boton disabled={busy} onClick={() => setPaso(1)}>Atrás</Boton>
            <Boton type="submit" variante="principal" cargando={busy} disabled={!canSubmit}>
              {mode === "queue" ? "Crear orden" : "Registrar como fabricado"}
            </Boton>
          </div>
        </form>
      )}
    </Dialogo>
  );
}
