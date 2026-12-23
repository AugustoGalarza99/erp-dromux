import CleanupButton from "../../../compartido/componentes/CleanupButton";
import ConfirmDeleteDialog from "../../../compartido/componentes/ConfirmDeleteDialog";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, Save, Upload } from "lucide-react";
import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Campo from "../../../compartido/componentes/Campo";
import Datos from "../../../compartido/componentes/Datos";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Filtros from "../../../compartido/componentes/Filtros";
import Insignia from "../../../compartido/componentes/Insignia";
import ListaDetalle from "../../../compartido/componentes/ListaDetalle";
import Vacio from "../../../compartido/componentes/Vacio";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import {
  notifyError,
  notifySuccess,
  friendlyError,
} from "../../../compartido/utilidades/notifications";
import {
  FORMULA_LINE_LIMIT,
  getFormulaCost,
  listFormulas,
  listProductionItems,
  saveFormulaWithProcesses,
} from "../compartido/production";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import FormulaLinesEditor from "./FormulaLinesEditor";
import FormulaImport from "./importacion/FormulaImport";
import ProcesosFormula from "./ProcesosFormula";
import ProductionShell from "../compartido/ProductionShell";
import { contar } from '../../../compartido/utilidades/plural';
import { esDensidad, unidadDeCarga, unidadProducto } from "../compartido/unidadCarga";
import { searchItemOptions } from "../../stock/items/items";

const normalize = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const sortedLines = (lines) =>
  lines
    .map((line) => [line.componentId, Number(line.quantity)])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));

const snapshot = (batch, loadUnitId, yieldEnabled, yieldFactor, lines, useProcesses = false, processes = []) =>
  JSON.stringify({
    batch: Number(batch),
    loadUnitId,
    yieldEnabled,
    yieldFactor: yieldEnabled ? Number(yieldFactor) : 1,
    lines: useProcesses ? [] : sortedLines(lines),
    processes: useProcesses
      ? processes.map((process) => [process.name.trim(), process.instructions.trim(),
        // Dentro de un proceso el orden se guarda, así que cambiarlo cuenta como cambio.
        process.lines.map((line) => [line.componentId, Number(line.quantity)])])
      : [],
  });

const MAX_PROCESSES = 20;
const newProcess = (name, lines = []) => ({
  key: crypto.randomUUID(),
  name,
  instructions: "",
  lines,
  baseline: lines.map(({ componentId, quantity }) => ({ componentId, quantity })),
});

// Suma por componente: es lo que el servidor guarda como total de la fórmula.
function mergeLines(processes) {
  const totals = new Map();
  processes.forEach((process) => process.lines.forEach((line) => {
    totals.set(line.componentId, (totals.get(line.componentId) ?? 0) + Number(line.quantity));
  }));
  return [...totals].map(([componentId, quantity]) => ({
    key: crypto.randomUUID(),
    componentId,
    quantity: String(Math.round(quantity * 1e6) / 1e6),
  }));
}

export default function FormulasPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const client = useQueryClient();
  const [productId, setProductId] = useState("");
  const [batch, setBatch] = useState("1");
  const [productSearch, setProductSearch] = useState("");
  const [formulaSearch, setFormulaSearch] = useState("");
  const [loadUnitId, setLoadUnitId] = useState("");
  const [yieldEnabled, setYieldEnabled] = useState(false);
  const [yieldFactor, setYieldFactor] = useState("1");
  const [lines, setLines] = useState([]);
  const [useProcesses, setUseProcesses] = useState(false);
  const [processes, setProcesses] = useState([]);
  const [pendingUntick, setPendingUntick] = useState(false);
  const [baseline, setBaseline] = useState({ lines: [], key: snapshot("1", "", false, "1", []) });
  // { id, nueva } de lo que se quiso abrir teniendo cambios sin guardar.
  const [pendingProduct, setPendingProduct] = useState(null);
  const [creando, setCreando] = useState(false);
  const [importando, setImportando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cost, setCost] = useState(null);
  const [formError, setFormError] = useState("");
  const canSeeCost = (role === "administrador" || can("costos_produccion", "ver"));
  const canEdit = can("produccion_formulas", "editar");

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
  const unitsQuery = useQuery({
    queryKey: ["item-options", user?.id, activeCompanyId, "unit", ""],
    queryFn: () => searchItemOptions(activeCompanyId, "unit", ""),
    enabled: !!activeCompanyId && canEdit,
  });
  const items = itemsQuery.data ?? [];
  const formulas = formulasQuery.data ?? [];
  const products = items.filter((item) =>
    ["semielaborado", "producto_terminado"].includes(item.item_type),
  );
  const components = useMemo(
    () => items.filter((item) =>
      ["materia_prima", "semielaborado", "insumo"].includes(item.item_type)
      && item.id !== productId && item.active !== false),
    [items, productId],
  );
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  const currentKey = snapshot(batch, loadUnitId, yieldEnabled, yieldFactor, lines, useProcesses, processes);
  const allLines = useProcesses ? processes.flatMap((process) => process.lines) : lines;
  const distinctComponents = new Set(allLines.map((line) => line.componentId)).size;
  const dirty = Boolean(productId) && currentKey !== baseline.key;

  const visibleFormulas = useMemo(() => {
    const words = normalize(formulaSearch).split(/\s+/).filter(Boolean);
    return formulas
      .filter((entry) => words.every((word) => normalize(
        `${byId[entry.product_id]?.code ?? ""} ${byId[entry.product_id]?.name ?? ""}`).includes(word)))
      .sort((a, b) => String(byId[a.product_id]?.name).localeCompare(String(byId[b.product_id]?.name)));
  }, [formulas, formulaSearch, items]);
  const formulasPager = usePagedList(visibleFormulas, { pageSize: 10, resetKey: formulaSearch });

  useEffect(() => {
    load("");
  }, [activeCompanyId]);

  // Aviso del navegador si se cierra la pestaña con una fórmula a medio editar.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function load(id) {
    const product = items.find((item) => item.id === id);
    const formula = formulas.find((entry) => entry.product_id === id);
    const nextBatch = formula ? String(formula.batch_quantity) : "1";
    const nextLoadUnit = formula?.load_unit_id ?? "";
    const nextYieldOn = Boolean(product?.yield_enabled);
    const nextYield = String(product?.yield_factor ?? 1);
    const nextLines = (formula?.production_formula_lines ?? []).map((line) => ({
      key: crypto.randomUUID(),
      componentId: line.component_id,
      quantity: String(line.quantity),
    }));
    const nextUseProcesses = Boolean(formula?.uses_processes) && (formula?.processes ?? []).length > 0;
    const nextProcesses = nextUseProcesses
      ? [...formula.processes]
        .sort((a, b) => a.position - b.position)
        .map((process) => ({
          ...newProcess(process.name, [...process.lines]
            .sort((a, b) => a.position - b.position)
            .map((line) => ({
              key: crypto.randomUUID(),
              componentId: line.component_id,
              quantity: String(line.quantity),
            }))),
          instructions: process.instructions ?? "",
        }))
      : [];
    setProductId(id);
    setCreando(false);
    setBatch(nextBatch);
    setLoadUnitId(nextLoadUnit);
    setYieldEnabled(nextYieldOn);
    setYieldFactor(nextYield);
    setLines(nextLines);
    setUseProcesses(nextUseProcesses);
    setProcesses(nextProcesses);
    setBaseline({
      lines: nextLines.map(({ componentId, quantity }) => ({ componentId, quantity })),
      key: snapshot(nextBatch, nextLoadUnit, nextYieldOn, nextYield, nextLines, nextUseProcesses, nextProcesses),
    });
    setCost(null);
    setFormError("");
    if (formula && canSeeCost) {
      getFormulaCost(activeCompanyId, id).then(setCost).catch(notifyError);
    }
  }

  function chooseProduct(id, nueva = creando) {
    if (dirty && id !== productId) setPendingProduct({ id, nueva });
    else {
      load(id);
      setCreando(nueva);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (useProcesses) {
      const names = processes.map((process) => process.name.trim().toLowerCase());
      if (processes.some((process) => !process.name.trim())) {
        setFormError("Poné un nombre a cada proceso.");
        return;
      }
      if (new Set(names).size !== names.length) {
        setFormError("No repitas el nombre de un proceso.");
        return;
      }
      const empty = processes.find((process) => !process.lines.length);
      if (empty) {
        setFormError(`Agregá al menos un componente al proceso «${empty.name.trim()}» o quitalo.`);
        return;
      }
      if (processes.some((process) =>
        new Set(process.lines.map((line) => line.componentId)).size !== process.lines.length)) {
        setFormError("No repitas componentes dentro del mismo proceso.");
        return;
      }
    } else {
      if (!lines.length) {
        setFormError("Agregá al menos un componente a la fórmula.");
        return;
      }
      if (new Set(lines.map((line) => line.componentId)).size !== lines.length) {
        setFormError("No repitas componentes en la misma fórmula.");
        return;
      }
    }
    const withoutCost = allLines
      .map((line) => byId[line.componentId])
      .find(
        (item) =>
          item &&
          item.has_reference_cost === false &&
          (["materia_prima", "insumo"].includes(item.item_type) ||
            !formulas.some((formula) => formula.product_id === item.id)),
      );
    if (withoutCost) {
      const message =
        withoutCost.item_type === "semielaborado"
          ? `${withoutCost.name} es un semielaborado sin fórmula. Creá primero su fórmula en esta pantalla.`
          : `${withoutCost.name} no tiene costo de referencia. Abrí su ficha en Stock, completá el costo por unidad y volvé a guardar.`;
      setFormError(message);
      return;
    }
    setFormError("");
    setBusy(true);
    try {
      await saveFormulaWithProcesses(activeCompanyId, productId, batch, {
        lines,
        loadUnitId,
        yieldEnabled,
        yieldFactor,
        useProcesses,
        processes: processes.map((process) => ({ ...process, name: process.name.trim() })),
      });
      // Lo guardado pasa a ser el nuevo punto de comparación.
      setProcesses((current) => current.map((process) => ({
        ...process,
        baseline: process.lines.map(({ componentId, quantity }) => ({ componentId, quantity })),
      })));
      setBaseline({
        lines: lines.map(({ componentId, quantity }) => ({ componentId, quantity })),
        key: currentKey,
      });
      await client.invalidateQueries({ queryKey: ["production-items"] });
      await client.invalidateQueries({ queryKey: ["product-costs"] });
      if (canSeeCost) {
        setCost(await getFormulaCost(activeCompanyId, productId));
      }
      await client.invalidateQueries({
        queryKey: ["production-formulas", user?.id, activeCompanyId],
      });
      notifySuccess(
        "Fórmula guardada",
        `${byId[productId]?.name ?? "Producto"} · ${contar(distinctComponents, "componente", "componentes")}${useProcesses ? ` en ${contar(processes.length, "proceso", "procesos")}` : ""}${canSeeCost ? ". El costo estimado se actualizó." : "."}`,
      );
    } catch (error) {
      setFormError(notifyError(error));
    } finally {
      setBusy(false);
    }
  }

  const chooseDiscard = () => {
    const eraNueva = creando;
    load(productId);
    setCreando(eraNueva);
  };

  const expectedOutput = Number(batch) * (yieldEnabled ? Number(yieldFactor) : 1);
  const product = byId[productId];
  const unit = unidadProducto(product);
  const savedFormula = formulas.find((entry) => entry.product_id === productId);
  // La unidad guardada puede estar desactivada: igual se muestra con su símbolo.
  const unitOptions = (unitsQuery.data ?? []).filter((entry) => entry.symbol !== unit);
  if (loadUnitId && !unitOptions.some((entry) => entry.id === loadUnitId)) {
    unitOptions.unshift({ id: loadUnitId, symbol: product?.load_unit ?? "", name: "Unidad actual" });
  }
  const loadUnit = unitOptions.find((entry) => entry.id === loadUnitId)?.symbol || unit;
  const otherUnit = Boolean(loadUnitId);
  const number = (value) => Number(value).toLocaleString("es-AR", { maximumFractionDigits: 6 });
  const abierto = Boolean(productId) || creando;

  const nueva = canEdit && (
    <Boton variante="principal" onClick={() => chooseProduct("", true)}>
      <Plus size={17} aria-hidden="true" /> Nueva fórmula
    </Boton>
  );

  // La importación reemplaza fórmulas: no se abre encima de una a medio editar.
  const importar = canEdit && (
    <Boton onClick={() => setImportando(true)} disabled={dirty}
      title={dirty ? "Guardá o descartá los cambios antes de importar" : undefined}>
      <Upload size={17} aria-hidden="true" /> Importar desde Excel
    </Boton>
  );

  const lista = (
    <>
      <Filtros
        texto={formulaSearch}
        onBuscar={setFormulaSearch}
        etiqueta="Buscar producto o código"
      />
      {formulasQuery.isError && (
        <AvisoError titulo="No se pudieron cargar las fórmulas" texto={friendlyError(formulasQuery.error)}
          onReintentar={() => formulasQuery.refetch()} />
      )}
      {formulasQuery.isPending && <Esqueleto bloques={[true]} />}
      {formulasQuery.isSuccess && !formulas.length && (
        <p className="dx-nota">Todavía no hay fórmulas cargadas.</p>
      )}
      {formulas.length > 0 && !visibleFormulas.length && (
        <p className="dx-nota">Ninguna fórmula coincide con la búsqueda.</p>
      )}
      <ul className="formula-lista">
        {formulasPager.visible.map((formula) => (
          <li key={formula.product_id}>
            <button
              type="button"
              className="dx-fila"
              aria-pressed={formula.product_id === productId}
              onClick={() => chooseProduct(formula.product_id, false)}
            >
              <span className="dx-fila-texto">
                <strong>{byId[formula.product_id]?.name ?? "Producto inactivo"}</strong>
                <small>
                  {contar(formula.production_formula_lines.length, "componente", "componentes")}
                  {formula.uses_processes && formula.processes?.length > 0
                    ? ` · ${contar(formula.processes.length, "proceso", "procesos")}` : ""}
                  {" · "}Base {formatQuantity(formula.batch_quantity)}{" "}
                  {unidadDeCarga(byId[formula.product_id]?.load_unit, byId[formula.product_id])}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ListPager pager={formulasPager} noun={["fórmula", "fórmulas"]} sizes={[10, 25, 50]} />
      <Link className="formula-enlace" to="/archivados?type=formulas">Ver archivadas</Link>
    </>
  );

  const selector = (
    <div className="formula-campos">
      <Campo etiqueta="Buscar producto" type="search" value={productSearch}
        placeholder="Nombre o código" onChange={(event) => setProductSearch(event.target.value)} />
      <Campo etiqueta="Producto a fabricar" como="select" required value={productId}
        onChange={(event) => chooseProduct(event.target.value, true)}>
        <option value="">Seleccionar producto…</option>
        {products
          .filter((item) => item.id === productId
            || normalize(`${item.code} ${item.name}`).includes(normalize(productSearch)))
          .map((item) => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
      </Campo>
    </div>
  );

  const editor = (
    <form className="formula-form" onSubmit={submit}>
      <div className="formula-cabeza">
        <div>
          <h2>{product ? product.name : "Nueva fórmula"}</h2>
          {product && (
            <p className="dx-nota">
              {product.code}
              {" · "}
              {savedFormula ? `Versión ${savedFormula.version}` : "Todavía sin fórmula"}
              {" "}
              {dirty && <Insignia estado="atencion">Cambios sin guardar</Insignia>}
            </p>
          )}
        </div>
        {savedFormula && (
          <CleanupButton
            resource="formulas"
            id={productId}
            label={product?.name ?? "Fórmula"}
            onRemoved={() => load("")}
          />
        )}
      </div>

      {creando && selector}

      {!productId ? (
        <p className="dx-nota">Elegí el producto que querés fabricar y después cargá sus componentes.</p>
      ) : (
        <>
          <Datos datos={[
            // Con una sola lista, la cuenta ya está en el título de la lista.
            ...(useProcesses ? [{ nombre: "Componentes", valor: distinctComponents }] : []),
            ...(otherUnit ? [{ nombre: "Se carga", valor: `${number(batch)} ${loadUnit}` }] : []),
            { nombre: "Salida esperada", valor: `${number(expectedOutput)} ${unit}` },
            ...(canSeeCost ? [{
              nombre: `Costo estimado por ${unit || "unidad"}`,
              valor: cost === null || dirty
                ? "Al guardar"
                : `$ ${Number(cost).toLocaleString("es-AR", { minimumFractionDigits: 2 })}`,
            }] : []),
          ]} />

          <div className="formula-campos">
            <Campo etiqueta="Se carga en" como="select" value={loadUnitId} disabled={!canEdit}
              ayuda="Elegí otra solo si cargás en una unidad distinta de la que sale."
              onChange={(event) => {
                setFormError("");
                setLoadUnitId(event.target.value);
                // Con dos unidades distintas hace falta el factor que las relaciona.
                if (event.target.value) setYieldEnabled(true);
              }}>
              <option value="">La misma en que sale ({unit})</option>
              {unitOptions.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.symbol} · {entry.name}</option>
              ))}
            </Campo>
            <Campo etiqueta="Sale en" value={unit} disabled readOnly
              ayuda="Es la unidad del producto: así entra al stock." />
            <Campo etiqueta={`Cantidad base de la fórmula${loadUnit ? ` (${loadUnit})` : ""}`} required type="number"
              min="0.000001" max="999999999999" step="0.000001" value={batch}
              onChange={(event) => setBatch(event.target.value)} />
            {yieldEnabled && (
              <Campo
                etiqueta={otherUnit ? `Factor: ${unit} que salen por cada 1 ${loadUnit}` : "Factor de rendimiento"}
                type="number" required min="0.000001" max="1000" step="0.000001" value={yieldFactor}
                ayuda={otherUnit
                  ? `${esDensidad(loadUnit, unit) ? "Es la densidad: cuántos kilos pesa 1 litro. " : ""}Cargás ${number(batch)} ${loadUnit} → salen ${number(expectedOutput)} ${unit}.`
                  : "Un factor 0,98 convierte 100 en 98 y uno 1,2 convierte 100 en 120."}
                onChange={(event) => setYieldFactor(event.target.value)} />
            )}
          </div>
          <div>
            <label className="dx-casilla">
              <input
                type="checkbox"
                checked={yieldEnabled}
                disabled={otherUnit}
                onChange={(event) => {
                  setYieldEnabled(event.target.checked);
                  if (!event.target.checked) setYieldFactor("1");
                }}
              />
              Aplica factor de rendimiento{otherUnit ? " (necesario porque se carga en otra unidad)" : ""}
            </label>
            <label className="dx-casilla">
              <input
                type="checkbox"
                checked={useProcesses}
                disabled={!canEdit}
                onChange={(event) => {
                  if (event.target.checked) {
                    setUseProcesses(true);
                    setProcesses([
                      newProcess("Proceso 1", lines),
                      newProcess("Proceso 2"),
                    ]);
                    setLines([]);
                  } else if (processes.length > 1) {
                    setPendingUntick(true);
                  } else {
                    setLines(mergeLines(processes));
                    setUseProcesses(false);
                    setProcesses([]);
                  }
                }}
              />
              Se hace en más de un proceso, cada uno con sus componentes e instrucciones
            </label>
          </div>

          {useProcesses ? (
            <ProcesosFormula
              processes={processes}
              components={components}
              limit={FORMULA_LINE_LIMIT}
              maxProcesses={MAX_PROCESSES}
              disabled={!canEdit}
              newProcess={newProcess}
              onChange={(next) => {
                setFormError("");
                setProcesses(next);
              }}
            />
          ) : (
            <FormulaLinesEditor
              components={components}
              lines={lines}
              baseline={baseline.lines}
              limit={FORMULA_LINE_LIMIT}
              disabled={!canEdit}
              onChange={(next) => {
                setFormError("");
                setLines(next);
              }}
            />
          )}

          {formError && (
            <p className="formula-error" role="alert">
              {formError}
            </p>
          )}
          <div className="formula-savebar">
            <span className={`formula-dirty ${dirty ? "is-dirty" : ""}`} role="status">
              {!canEdit
                ? "Tu rol puede consultar fórmulas, no modificarlas."
                : dirty ? "Tenés cambios sin guardar" : "Sin cambios para guardar"}
            </span>
            {dirty && (
              <Boton disabled={busy} onClick={() => chooseDiscard()}>
                Descartar cambios
              </Boton>
            )}
            <Boton type="submit" variante="principal" cargando={busy} disabled={!canEdit || !dirty}>
              <Save size={16} aria-hidden="true" /> {busy ? "Guardando…" : "Guardar fórmula"}
            </Boton>
          </div>
        </>
      )}
    </form>
  );

  return (
    <ProductionShell
      actions={nueva && <div className="dx dx-pantalla-acciones">{importar}{nueva}</div>}
    >
    <section className="dx dx-resumen formula-pantalla">
      {formulasQuery.isSuccess && !formulas.length && !abierto ? (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay fórmulas"
            texto="Una fórmula dice qué materiales lleva un producto y en qué cantidad.">
            {nueva}
          </Vacio>
        </div>
      ) : (
        <ListaDetalle
          etiqueta="Fórmulas guardadas"
          abierto={abierto}
          onVolver={() => chooseProduct("", false)}
          lista={lista}
          detalle={abierto ? editor : (
            <Vacio titulo="Elegí una fórmula"
              texto="Abrí una de la lista para ver o cambiar sus componentes, o creá una nueva." />
          )}
        />
      )}
      {importando && (
        <FormulaImport onClose={() => {
          setImportando(false);
          // La fórmula abierta pudo cambiar con la importación.
          load("");
        }} />
      )}
      <ConfirmDeleteDialog
        open={pendingUntick}
        intent="primary"
        title="¿Volver a una sola lista de componentes?"
        description="Se juntan los componentes de todos los procesos en una lista, sumando las cantidades de los repetidos. Los nombres y las instrucciones de los procesos se pierden al guardar."
        confirmLabel="Unir procesos"
        onCancel={() => setPendingUntick(false)}
        onConfirm={() => {
          setPendingUntick(false);
          setLines(mergeLines(processes));
          setUseProcesses(false);
          setProcesses([]);
        }}
      />
      <ConfirmDeleteDialog
        open={Boolean(pendingProduct)}
        intent="primary"
        title="¿Descartar los cambios de esta fórmula?"
        description="Cambiaste la fórmula y todavía no la guardaste. Si salís de ella, esos cambios se pierden."
        confirmLabel="Descartar y seguir"
        onCancel={() => setPendingProduct(null)}
        onConfirm={() => {
          const next = pendingProduct;
          setPendingProduct(null);
          load(next.id);
          setCreando(next.nueva);
        }}
      />
    </section>
    </ProductionShell>
  );
}
