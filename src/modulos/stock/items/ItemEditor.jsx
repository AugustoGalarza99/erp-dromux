import AvisoError from "../../../compartido/componentes/AvisoError";
import Boton from "../../../compartido/componentes/Boton";
import Esqueleto from "../../../compartido/componentes/Esqueleto";
import Insignia from "../../../compartido/componentes/Insignia";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import DatosAvanzados from "./DatosAvanzados";
import DatosBasicos from "./DatosBasicos";
import EstadoItem from "./EstadoItem";
import ExistenciasItem from "./ExistenciasItem";
import ConfirmDeleteDialog from "../../../compartido/componentes/ConfirmDeleteDialog";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import {
  activateItemLots,
  getItem,
  getItemCostContext,
  getUntrackedStock,
  saveItem,
  searchItemOptions,
  setItemActive,
} from "./items";
import { listStockBalances } from "../compartido/stock";
import {
  notifyError,
  notifySuccess,
  friendlyError,
} from "../../../compartido/utilidades/notifications";
import ItemCostFields, { emptyPurchaseCost } from "./ItemCostFields";
import StockShell from "../compartido/StockShell";
import { refreshSupplierData } from "../../compras/compartido/supplierUi";

const emptyForm = {
  code: "",
  name: "",
  item_type: "materia_prima",
  category_id: "",
  unit_id: "",
  barcode: "",
  description: "",
  minimum_stock: "0",
  track_lots: false,
  infinite_stock: false,
  reference_unit_cost: "",
};

const snapshotOf = (form, cost) => JSON.stringify({ form, cost });

export default function ItemEditor() {
  const { itemId } = useParams();
  const isNew = !itemId;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, activeCompanyId, can, role } = useAuth();
  // El costo de referencia lo ve el administrador o quien tenga el permiso "Ver costos de materiales". El servidor lo
  // vuelve a validar: aquí solo evitamos mostrar un campo vacío que parecería editable.
  const canSeeCost = role === "administrador" || can("costos_materiales", "ver");
  const [form, setForm] = useState(emptyForm);
  const [purchaseCost, setPurchaseCost] = useState(emptyPurchaseCost);
  const [categorySearch, setCategorySearch] = useState("");
  const [unitSearch, setUnitSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const baseline = useRef(snapshotOf(emptyForm, emptyPurchaseCost));

  const detailQuery = useQuery({
    queryKey: ["item-detail", user?.id, activeCompanyId, itemId],
    queryFn: () => getItem(activeCompanyId, itemId),
    enabled: Boolean(activeCompanyId && itemId),
  });

  const costContext = useQuery({
    queryKey: ["item-cost-context", user?.id, activeCompanyId, itemId],
    queryFn: () => getItemCostContext(activeCompanyId, itemId),
    enabled: Boolean(activeCompanyId && itemId && can("costos_materiales", "ver")),
  });

  const categoryQuery = useQuery({
    queryKey: [
      "item-options",
      user?.id,
      activeCompanyId,
      "category",
      categorySearch,
    ],
    queryFn: () =>
      searchItemOptions(activeCompanyId, "category", categorySearch),
    enabled: Boolean(activeCompanyId),
  });

  const unitQuery = useQuery({
    queryKey: ["item-options", user?.id, activeCompanyId, "unit", unitSearch],
    queryFn: () => searchItemOptions(activeCompanyId, "unit", unitSearch),
    enabled: Boolean(activeCompanyId),
  });

  const item = detailQuery.data;
  const balancesQuery = useQuery({
    queryKey: ["stock-balances", user?.id, activeCompanyId, itemId],
    queryFn: () => listStockBalances(activeCompanyId, itemId),
    enabled: Boolean(
      activeCompanyId && itemId && can("stock_saldos", "ver") && item && !item.infinite_stock,
    ),
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!detailQuery.data) return;
    const loaded = detailQuery.data;

    const nextCost = {
      ...emptyPurchaseCost,
      currency: loaded.reference_cost_usd == null ? "ARS" : "USD",
      usd:
        loaded.reference_cost_usd == null ? "" : String(loaded.reference_cost_usd),
      exchangeType: loaded.reference_exchange_rate_type_id ?? "",
    };
    const nextForm = {
      code: loaded.code,
      name: loaded.name,
      item_type: loaded.item_type,
      category_id: loaded.category_id ?? "",
      unit_id: loaded.unit_id,
      barcode: loaded.barcode ?? "",
      description: loaded.description ?? "",
      minimum_stock: String(loaded.minimum_stock ?? 0),
      track_lots: loaded.track_lots,
      infinite_stock: loaded.infinite_stock ?? false,
      reference_unit_cost:
        loaded.reference_unit_cost == null
          ? ""
          : String(loaded.reference_unit_cost),
    };
    setPurchaseCost(nextCost);
    setForm(nextForm);
    baseline.current = snapshotOf(nextForm, nextCost);
  }, [detailQuery.data]);

  useEffect(() => {
    if (isNew) {
      setForm(emptyForm);
      setPurchaseCost(emptyPurchaseCost);
      baseline.current = snapshotOf(emptyForm, emptyPurchaseCost);
    }
    setError("");
  }, [isNew, activeCompanyId]);

  const dirty = snapshotOf(form, purchaseCost) !== baseline.current;
  const canSave = can("items", isNew ? "crear" : "editar") && !item?.archived;

  // Avisa si se intenta cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const setField = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }));
  };

  const invalidate = () =>
    Promise.all([
      refreshSupplierData(queryClient),
      queryClient.invalidateQueries({
        queryKey: ["item-cost-context", user?.id, activeCompanyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["item-detail", user?.id, activeCompanyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["items", user?.id, activeCompanyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["stock-options", user?.id, activeCompanyId, "items"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["stock-summary", user?.id, activeCompanyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["supplier-quotes", user?.id, activeCompanyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["product-costs", user?.id, activeCompanyId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["purchase-items", user?.id, activeCompanyId],
      }),
    ]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");

    let convertedStock = false;
    let savedId = itemId;
    try {
      if (itemId && !item?.track_lots && form.track_lots) {
        const balances = await getUntrackedStock(activeCompanyId, itemId);
        if (balances.length) {
          await activateItemLots(activeCompanyId, itemId);
          convertedStock = true;
        }
      }
      const latestItem = convertedStock
        ? await getItem(activeCompanyId, itemId)
        : item;
      const unchangedCost =
        !purchaseCost.supplier &&
        String(item?.reference_unit_cost ?? "") === form.reference_unit_cost &&
        String(item?.reference_cost_usd ?? "") === purchaseCost.usd &&
        (item?.reference_exchange_rate_type_id ?? "") ===
          purchaseCost.exchangeType &&
        (item?.reference_cost_usd == null ? "ARS" : "USD") ===
          purchaseCost.currency;
      const input = {
        ...form,
        // Al editar, un código borrado conserva el que ya tenía el ítem.
        code: form.code.trim() || item?.code || "",
        purchaseCost,
        active: item?.active ?? true,
        expectedUpdatedAt: latestItem?.updated_at,
        preserveReferenceCost: Boolean(itemId && unchangedCost),
      };
      const saved = await saveItem(activeCompanyId, itemId, input);
      savedId = saved.id;
      // Lo guardado pasa a ser el nuevo punto de partida: ya no hay cambios pendientes.
      const guardado = { ...form, code: saved.codigo || form.code };
      setForm(guardado);
      baseline.current = snapshotOf(guardado, purchaseCost);
      await invalidate();
      if (isNew) navigate(`/inventory/items/${saved.id}`, { replace: true });
      notifySuccess(
        isNew
          ? "Ficha creada"
          : convertedStock
            ? "Lotes activados con saldos iniciales"
            : "Ficha actualizada",
        form.name.trim(),
      );
    } catch (err) {
      const finalError = convertedStock
        ? new Error(
            `Los lotes se activaron, pero no se guardaron los otros cambios: ${err.message}. Reabrí la ficha y guardá nuevamente.`,
          )
        : err;
      // El alta de un solo ítem usa el mismo servidor que la importación: se oculta el "Fila N" que no tiene sentido acá.
      if (finalError?.message) finalError.message = finalError.message.replace(/Fila d+(, [^:]+)?:s*/g, "");
      setError(notifyError(finalError));
      if (!itemId && savedId)
        navigate(`/inventory/items/${savedId}`, { replace: true });
      if (convertedStock) await invalidate().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const handleActive = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await setItemActive(activeCompanyId, itemId, !item.active);
      await invalidate();
      notifySuccess(
        item.active ? "Ficha desactivada" : "Ficha activada",
        item.active
          ? `${item.name} ya no aparece al registrar movimientos ni remitos.`
          : `${item.name} vuelve a estar disponible.`,
      );
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
      setConfirmDeactivate(false);
    }
  };

  const goBack = () => {
    if (dirty) setConfirmLeave(true);
    else navigate("/inventory/items");
  };

  const volver = (
    <Boton onClick={goBack}>
      <ArrowLeft size={16} aria-hidden="true" /> Volver a la lista
    </Boton>
  );

  if (!isNew && detailQuery.isPending) {
    return (
      <StockShell actions={volver}>
        <Esqueleto />
      </StockShell>
    );
  }

  if (!isNew && detailQuery.error) {
    return (
      <StockShell actions={volver}>
        <AvisoError
          titulo="No se pudo abrir la ficha"
          texto={friendlyError(detailQuery.error)}
          onReintentar={detailQuery.refetch}
        />
      </StockShell>
    );
  }

  const unitSymbol =
    unitQuery.data?.find((entry) => entry.id === form.unit_id)?.symbol ??
    item?.unit?.symbol;
  const saveDisabled =
    busy ||
    unitQuery.isPending ||
    categoryQuery.isPending ||
    (!isNew && !dirty) ||
    Boolean(itemId && can("costos_materiales", "ver") && costContext.isPending);

  return (
    <StockShell actions={volver}>
      <div className="stk-titulo">
        <h2>
          {isNew ? "Nuevo material o producto" : item?.name}
          <small>
            {isNew
              ? "Las existencias no se cargan acá: se registran como una entrada en Stock actual."
              : `Código ${item?.code}`}
          </small>
        </h2>
        {!isNew && (
          <Insignia estado={item.active && !item.archived ? "bien" : "atencion"}>
            {item.archived ? "Archivado" : item.active ? "Activo" : "Inactivo"}
          </Insignia>
        )}
      </div>
      {error && <AvisoError titulo="No se pudo guardar" texto={error} />}

      <div className={isNew ? "stk-columna" : "stk-ficha"}>
        <form className="stk-columna" onSubmit={handleSubmit}>
          <DatosBasicos
            form={form}
            setField={setField}
            item={item}
            unitQuery={unitQuery}
            categoryQuery={categoryQuery}
            unitSearch={unitSearch}
            setUnitSearch={setUnitSearch}
            categorySearch={categorySearch}
            setCategorySearch={setCategorySearch}
            unitSymbol={unitSymbol}
          />
          <Tarjeta titulo="Costo de referencia">
            {canSeeCost ? (
              <ItemCostFields
                form={form}
                cost={purchaseCost}
                onCostChange={setPurchaseCost}
                onPesosChange={(value) => setField("reference_unit_cost", value)}
                context={costContext}
                unitSymbol={unitSymbol}
              />
            ) : (
              <p className="dx-nota">
                El costo de referencia lo cargan Administración y Compras. Una materia prima
                nueva necesita costo, así que debe crearla alguno de esos roles.
              </p>
            )}
          </Tarjeta>
          <DatosAvanzados
            key={item?.id ?? "nuevo"}
            form={form}
            setField={setField}
            setForm={setForm}
            abierto={Boolean(item?.description || item?.barcode || item?.track_lots || item?.infinite_stock)}
          />
          {canSave && (
            <div className="stk-barra">
              <span className={dirty ? "pendiente" : ""} role="status">
                {dirty ? "Tenés cambios sin guardar" : isNew ? "Completá los datos para crear" : "Sin cambios pendientes"}
              </span>
              <Boton onClick={goBack} disabled={busy}>Cancelar</Boton>
              <Boton type="submit" variante="principal" cargando={busy} disabled={saveDisabled}>
                {isNew ? "Crear" : "Guardar cambios"}
              </Boton>
            </div>
          )}
        </form>

        {!isNew && (
          <aside className="stk-columna" aria-label="Existencias y estado">
            <ExistenciasItem item={item} itemId={itemId} consulta={balancesQuery} unidad={unitSymbol} />
            {!item.archived && can("items", "editar") && (
              <EstadoItem
                item={item}
                itemId={itemId}
                ocupado={busy}
                onDesactivar={() => setConfirmDeactivate(true)}
                onActivar={handleActive}
                onEliminado={() => navigate("/inventory/items")}
              />
            )}
          </aside>
        )}
      </div>

      <ConfirmDeleteDialog
        open={confirmDeactivate}
        busy={busy}
        title="¿Desactivar esta ficha?"
        description={`${item?.name ?? ""} dejará de ofrecerse al registrar movimientos y remitos. El historial y las existencias se conservan y podés volver a activarla cuando quieras.`}
        confirmLabel="Desactivar"
        onCancel={() => setConfirmDeactivate(false)}
        onConfirm={handleActive}
      />
      <ConfirmDeleteDialog
        open={confirmLeave}
        intent="primary"
        title="¿Salir sin guardar?"
        description="Hiciste cambios que todavía no se guardaron. Si salís ahora se pierden."
        confirmLabel="Salir sin guardar"
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          baseline.current = snapshotOf(form, purchaseCost);
          setConfirmLeave(false);
          navigate("/inventory/items");
        }}
      />
    </StockShell>
  );
}
