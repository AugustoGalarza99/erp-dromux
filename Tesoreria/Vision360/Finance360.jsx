import { useEffect, useMemo, useState } from "react";
import { BadgeDollarSign, Bell, Landmark, Receipt, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";
import { fetchAllFinanceRows, getPendingSettlementText, money, statusTone } from "../financeHelpers";

function currentMonthString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function getMonthDateRange(monthKey) {
  const [year, month] = String(monthKey).split("-").map(Number);
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const to = `${year}-${String(month).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { from, to };
}

function formatDateAR(value) {
  if (!value) return "-";
  const [y, m, d] = String(value).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : String(value);
}

function normalizeMovementCategory(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function SectionTitle({ icon: Icon, title, description }) {
  return (
    <div className="fin-sectionTitle">
      <div className="fin-sectionIcon"><Icon size={18} /></div>
      <div>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}

const FINANCE_360_SELECT = `
  id,
  dealership_id,
  entity_id,
  movement_type,
  direction,
  status,
  settlement_status,
  settlement_label,
  due_date,
  settled_at,
  affects_balance,
  concept,
  category,
  expense_kind,
  expense_scope,
  amount,
  currency,
  movement_date,
  counterpart_name,
  counterpart_type,
  reference,
  source_module,
  source_table,
  source_id,
  vehicle_id,
  customer_id,
  created_at,
  created_by_name,
  edited_at,
  edited_by,
  edited_by_name,
  edit_note,
  original_amount,
  last_amount_before_edit,
  transfer_pair_id,
  entity:finance_entities(id, name, entity_type, bank_id, bank:finance_banks(id, name, short_name)),
  customer:finance_customers(id, full_name)
`;

export default function Finance360() {
  const { dealershipId } = useDealership();
  const { user, profile } = useAuth();

  const [finance360Month, setFinance360Month] = useState(currentMonthString());
  const [finance360Movements, setFinance360Movements] = useState([]);
  const [isLoadingFinance360, setIsLoadingFinance360] = useState(false);

  const [expenseDirectionFilter, setExpenseDirectionFilter] = useState("all");
  const [expenseKindFilter, setExpenseKindFilter] = useState("all");
  const [expenseScopeFilter, setExpenseScopeFilter] = useState("all");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState("all");

  const [customMovementCategories, setCustomMovementCategories] = useState([]);
  const [editMovementModal, setEditMovementModal] = useState({
    open: false,
    movement: null,
    amount: "",
    category: "",
    note: "",
    loading: false,
  });

  const loadMovementCategories = async () => {
    if (!dealershipId) return;

    try {
      const { data, error } = await supabase
        .from("dealership_activity_periods")
        .select("finance_movement_categories")
        .eq("dealership_id", dealershipId)
        .maybeSingle();

      if (error) throw error;

      setCustomMovementCategories(
        Array.isArray(data?.finance_movement_categories)
          ? data.finance_movement_categories.map(normalizeMovementCategory).filter(Boolean)
          : []
      );
    } catch (error) {
      console.error("Error cargando categorías de Visión 360:", error);
      toast.error(error.message || "No se pudieron cargar las categorías financieras");
    }
  };

  const loadFinance360Month = async (monthKey) => {
    if (!dealershipId || !monthKey) return;

    const { from, to } = getMonthDateRange(monthKey);

    try {
      setIsLoadingFinance360(true);

      // Lectura completa en tandas de 1.000 (S9, PERF-12).
      const data = await fetchAllFinanceRows(
        () =>
          supabase
            .from("finance_movements")
            .select(FINANCE_360_SELECT)
            .eq("dealership_id", dealershipId)
            .gte("movement_date", from)
            .lte("movement_date", to)
            .order("movement_date", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false }),
        "Visión 360"
      );

      setFinance360Movements(data || []);
    } catch (error) {
      console.error("Error cargando Visión 360:", error);
      toast.error(error.message || "No se pudo cargar el mes seleccionado");
    } finally {
      setIsLoadingFinance360(false);
    }
  };

  useEffect(() => {
    if (!dealershipId) return;

    const month = currentMonthString();
    setFinance360Month(month);
    setFinance360Movements([]);
    setExpenseDirectionFilter("all");
    setExpenseKindFilter("all");
    setExpenseScopeFilter("all");
    setExpenseCategoryFilter("all");

    loadMovementCategories();
  }, [dealershipId]);

  useEffect(() => {
    if (!dealershipId || !finance360Month) return;
    loadFinance360Month(finance360Month);
  }, [dealershipId, finance360Month]);

  const allMovementCategories = useMemo(
    () =>
      [...new Map(
        customMovementCategories
          .map(normalizeMovementCategory)
          .filter(Boolean)
          .map((category) => [category.toLocaleLowerCase("es"), category])
      ).values()].sort((a, b) =>
        a.localeCompare(b, "es", { sensitivity: "base" })
      ),
    [customMovementCategories]
  );

  const currentMonthFinance360 = useMemo(() => {
    const monthMovements = finance360Movements;
    // Los totales solo cuentan plata que ya entró o salió; lo pendiente se ve
    // en la lista, pero no suma.
    // Las transferencias entre cajas propias tampoco suman: es la misma plata que cambia de lugar.
    const postedMovements = monthMovements.filter((m) => m.status === "posted" && m.movement_type !== "transfer");
    const incomeMovements = postedMovements.filter((m) => m.direction === "in");
    const expenseMovements = postedMovements.filter((m) => m.direction === "out");

    const sum = (rows, currency, predicate = () => true) =>
      rows
        .filter((m) => m.currency === currency && predicate(m))
        .reduce((acc, m) => acc + Number(m.amount || 0), 0);

    const totalIncomeARS = sum(incomeMovements, "ARS");
    const totalExpenseARS = sum(expenseMovements, "ARS");
    const fixedIncomeARS = sum(incomeMovements, "ARS", (m) => m.expense_kind === "fixed");
    const occasionalIncomeARS = sum(incomeMovements, "ARS", (m) => (m.expense_kind || "occasional") === "occasional");
    const fixedExpenseARS = sum(expenseMovements, "ARS", (m) => m.expense_kind === "fixed");
    const occasionalExpenseARS = sum(expenseMovements, "ARS", (m) => (m.expense_kind || "occasional") === "occasional");
    const agencyExpenseARS = sum(expenseMovements, "ARS", (m) => (m.expense_scope || "agency") === "agency");
    const personalExpenseARS = sum(expenseMovements, "ARS", (m) => m.expense_scope === "personal");
    const totalIncomeUSD = sum(incomeMovements, "USD");
    const totalExpenseUSD = sum(expenseMovements, "USD");

    return {
      monthMovements,
      totalIncomeARS,
      totalExpenseARS,
      fixedIncomeARS,
      occasionalIncomeARS,
      fixedExpenseARS,
      occasionalExpenseARS,
      agencyExpenseARS,
      personalExpenseARS,
      totalIncomeUSD,
      totalExpenseUSD,
      balanceARS: totalIncomeARS - totalExpenseARS,
      balanceUSD: totalIncomeUSD - totalExpenseUSD,
      topExpenses: expenseMovements
        .slice()
        .sort((a, b) => Number(b.amount || 0) - Number(a.amount || 0))
        .slice(0, 5),
    };
  }, [finance360Movements]);

  const finance360FilteredMovements = useMemo(() => {
    return currentMonthFinance360.monthMovements.filter((m) => {
      const directionOk =
        expenseDirectionFilter === "all" || m.direction === expenseDirectionFilter;

      const kindOk =
        expenseKindFilter === "all" ||
        (m.expense_kind || "occasional") === expenseKindFilter;

      const scopeOk =
        expenseScopeFilter === "all" ||
        (m.direction === "out" && (m.expense_scope || "agency") === expenseScopeFilter);

      const categoryOk =
        expenseCategoryFilter === "all" ||
        normalizeMovementCategory(m.category) === expenseCategoryFilter;

      return directionOk && kindOk && scopeOk && categoryOk;
    });
  }, [
    currentMonthFinance360,
    expenseDirectionFilter,
    expenseKindFilter,
    expenseScopeFilter,
    expenseCategoryFilter,
  ]);

  const finance360FilteredSummary = useMemo(() => {
    const sumBy = (direction, currency) =>
      finance360FilteredMovements
        .filter((m) => m.status === "posted" && m.movement_type !== "transfer" && m.direction === direction && m.currency === currency)
        .reduce((acc, m) => acc + Number(m.amount || 0), 0);

    const incomeARS = sumBy("in", "ARS");
    const expenseARS = sumBy("out", "ARS");
    const incomeUSD = sumBy("in", "USD");
    const expenseUSD = sumBy("out", "USD");

    const labels = [];

    if (expenseDirectionFilter === "in") labels.push("Ingresos");
    else if (expenseDirectionFilter === "out") labels.push("Egresos");

    if (expenseCategoryFilter !== "all") labels.push(expenseCategoryFilter);
    if (expenseKindFilter === "fixed") labels.push("Fijo");
    else if (expenseKindFilter === "occasional") labels.push("Ocasional");

    if (expenseScopeFilter === "agency") labels.push("Agencia");
    else if (expenseScopeFilter === "personal") labels.push("Personal");

    return {
      incomeARS,
      expenseARS,
      incomeUSD,
      expenseUSD,
      netARS: incomeARS - expenseARS,
      netUSD: incomeUSD - expenseUSD,
      count: finance360FilteredMovements.length,
      label: labels.length ? labels.join(" · ") : "Todos los movimientos del mes",
    };
  }, [
    finance360FilteredMovements,
    expenseDirectionFilter,
    expenseCategoryFilter,
    expenseKindFilter,
    expenseScopeFilter,
  ]);

  const updateMovementExpenseClassification = async (movementId, changes) => {
    try {
      const { error } = await supabase
        .from("finance_movements")
        .update(changes)
        .eq("id", movementId)
        .eq("dealership_id", dealershipId);

      if (error) throw error;

      setFinance360Movements((prev) =>
        prev.map((movement) =>
          movement.id === movementId ? { ...movement, ...changes } : movement
        )
      );

      toast.success("Clasificación actualizada");
    } catch (error) {
      console.error("Error actualizando clasificación:", error);
      toast.error(error.message || "No se pudo actualizar la clasificación");
    }
  };

  const openEditMovementModal = (movement) => {
    setEditMovementModal({
      open: true,
      movement,
      amount: String(movement.amount ?? ""),
      category: movement.category || "",
      note: "",
      loading: false,
    });
  };

  const closeEditMovementModal = () => {
    if (editMovementModal.loading) return;

    setEditMovementModal({
      open: false,
      movement: null,
      amount: "",
      category: "",
      note: "",
      loading: false,
    });
  };

  const saveMovementAmountEdit = async (event) => {
    event.preventDefault();

    const movement = editMovementModal.movement;
    const newAmount = Number(editMovementModal.amount);
    const oldAmount = Number(movement?.amount || 0);

    if (!movement) return;

    if (
      editMovementModal.amount === "" ||
      !Number.isFinite(newAmount) ||
      newAmount < 0
    ) {
      toast.warning("Ingresá un monto válido, puede ser 0 o mayor");
      return;
    }

    if (!editMovementModal.note.trim()) {
      toast.warning("Agregá una nota explicando por qué se edita el movimiento");
      return;
    }

    try {
      setEditMovementModal((prev) => ({ ...prev, loading: true }));

      const changes = {
        amount: newAmount,
        category: normalizeMovementCategory(editMovementModal.category) || null,
        original_amount: movement.original_amount || oldAmount,
        last_amount_before_edit: oldAmount,
        edited_at: new Date().toISOString(),
        edited_by: user?.id || null,
        edited_by_name: profile?.name || user?.email || "Usuario",
        edit_note: editMovementModal.note.trim(),
      };

      const { error } = await supabase
        .from("finance_movements")
        .update(changes)
        .eq("id", movement.id)
        .eq("dealership_id", dealershipId);

      if (error) throw error;

      setFinance360Movements((prev) =>
        prev.map((item) => item.id === movement.id ? { ...item, ...changes } : item)
      );

      toast.success("Movimiento editado correctamente");
      closeEditMovementModal();
    } catch (error) {
      console.error("Error editando movimiento:", error);
      toast.error(error.message || "Error editando movimiento");
      setEditMovementModal((prev) => ({ ...prev, loading: false }));
    }
  };

  return (
    <>
      <div className="fin-360">
        <div className="fin-panel fin-360-hero">
          <SectionTitle
            icon={BadgeDollarSign}
            title="Visión 360 financiera"
            description="Resumen completo del mes seleccionado: ingresos, egresos, gastos fijos, ocasionales, personales y de agencia. Las transferencias entre tus propias cajas no suman."
          />

          <div className="fin-360-monthFilter">
            <div className="fin-field">
              <label>Mes a analizar</label>
              <input
                type="month"
                value={finance360Month}
                onChange={(e) => setFinance360Month(e.target.value)}
              />
            </div>
          </div>

          <div className="fin-360-metrics">
            <div className="metric-card">
              <span>Ingresos del mes · ARS</span>
              <strong>{money(currentMonthFinance360.totalIncomeARS, "ARS")}</strong>
            </div>

            <div className="metric-card alert">
              <span>Egresos del mes · ARS</span>
              <strong>{money(currentMonthFinance360.totalExpenseARS, "ARS")}</strong>
            </div>

            <div className="metric-card">
              <span>Resultado mensual · ARS</span>
              <strong>{money(currentMonthFinance360.balanceARS, "ARS")}</strong>
            </div>

            <div className="metric-card">
              <span>Movimientos del mes</span>
              <strong>{currentMonthFinance360.monthMovements.length}</strong>
            </div>
          </div>
        </div>

        <div className="fin-grid fin-360-summary-grid">
          <div className="fin-panel">
            <SectionTitle
              icon={BadgeDollarSign}
              title="Detalle de ingresos"
              description="Cómo se componen los ingresos del mes seleccionado."
            />

            <div className="fin-360-breakdown">
              <div className="fin-360-row">
                <span>Ingresos fijos</span>
                <strong>{money(currentMonthFinance360.fixedIncomeARS, "ARS")}</strong>
              </div>

              <div className="fin-360-row">
                <span>Ingresos ocasionales</span>
                <strong>{money(currentMonthFinance360.occasionalIncomeARS, "ARS")}</strong>
              </div>
            </div>
          </div>

          <div className="fin-panel">
            <SectionTitle
              icon={Receipt}
              title="Detalle de gastos"
              description="Cómo se compone el egreso del mes seleccionado."
            />

            <div className="fin-360-breakdown">
              <div className="fin-360-row">
                <span>Gastos fijos</span>
                <strong>{money(currentMonthFinance360.fixedExpenseARS, "ARS")}</strong>
              </div>

              <div className="fin-360-row">
                <span>Gastos ocasionales</span>
                <strong>{money(currentMonthFinance360.occasionalExpenseARS, "ARS")}</strong>
              </div>

              <div className="fin-360-row">
                <span>Gastos de agencia</span>
                <strong>{money(currentMonthFinance360.agencyExpenseARS, "ARS")}</strong>
              </div>

              <div className="fin-360-row">
                <span>Gastos personales</span>
                <strong>{money(currentMonthFinance360.personalExpenseARS, "ARS")}</strong>
              </div>
            </div>
          </div>

          <div className="fin-panel">
            <SectionTitle
              icon={Wallet}
              title="Moneda extranjera"
              description="Resumen mensual de ingresos y egresos en dólares."
            />

            <div className="fin-360-breakdown">
              <div className="fin-360-row">
                <span>Ingresos USD</span>
                <strong>{money(currentMonthFinance360.totalIncomeUSD, "USD")}</strong>
              </div>

              <div className="fin-360-row">
                <span>Egresos USD</span>
                <strong>{money(currentMonthFinance360.totalExpenseUSD, "USD")}</strong>
              </div>

              <div className="fin-360-row featured">
                <span>Resultado USD</span>
                <strong>{money(currentMonthFinance360.balanceUSD, "USD")}</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="fin-grid two">
          <div className="fin-panel">
            <SectionTitle
              icon={Bell}
              title="Principales gastos del mes"
              description="Los egresos más altos registrados durante el mes seleccionado."
            />

            <div className="fin-cardList">
              {currentMonthFinance360.topExpenses.length === 0 && (
                <p className="fin-empty">No hay gastos registrados este mes.</p>
              )}

              {currentMonthFinance360.topExpenses.map((m) => (
                <div key={m.id} className="fin-itemCard">
                  <div>
                    <strong>{m.concept || "Gasto sin concepto"}</strong>
                    <p>
                      {m.entity?.name || "-"} ·{" "}
                      {(m.expense_kind || "occasional") === "fixed"
                        ? "Gasto fijo"
                        : "Gasto ocasional"}{" "}
                      ·{" "}
                      {(m.expense_scope || "agency") === "personal"
                        ? "Personal"
                        : "Agencia"}
                    </p>
                  </div>

                  <div className="fin-amount">{money(m.amount, m.currency)}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="fin-panel">
            <SectionTitle
              icon={Landmark}
              title="Lectura financiera"
              description="Indicadores rápidos para entender cómo viene el mes."
            />

            <div className="fin-360-insights">
              <div>
                <span>Participación de gastos fijos</span>
                <strong>
                  {currentMonthFinance360.totalExpenseARS > 0
                    ? `${Math.round(
                        (currentMonthFinance360.fixedExpenseARS /
                          currentMonthFinance360.totalExpenseARS) *
                          100
                      )}%`
                    : "0%"}
                </strong>
              </div>

              <div>
                <span>Participación de gastos personales</span>
                <strong>
                  {currentMonthFinance360.totalExpenseARS > 0
                    ? `${Math.round(
                        (currentMonthFinance360.personalExpenseARS /
                          currentMonthFinance360.totalExpenseARS) *
                          100
                      )}%`
                    : "0%"}
                </strong>
              </div>

              <div>
                <span>Balance del mes</span>
                <strong>
                  {currentMonthFinance360.balanceARS >= 0 ? "Positivo" : "Negativo"}
                </strong>
              </div>
            </div>
          </div>
        </div>

        <div className="fin-panel">
          <SectionTitle
            icon={Receipt}
            title="Historial 360 de movimientos"
            description={
              isLoadingFinance360
                ? "Consultando únicamente el mes seleccionado en Supabase..."
                : "Filtrá ingresos y egresos por tipo, frecuencia, destino y categoría."
            }
          />

          <div className="fin-360-filters">
            <div className="fin-field">
              <label>Tipo de movimiento</label>
              <select
                value={expenseDirectionFilter}
                onChange={(e) => setExpenseDirectionFilter(e.target.value)}
              >
                <option value="all">Ingresos y egresos</option>
                <option value="in">Ingresos</option>
                <option value="out">Egresos</option>
              </select>
            </div>

            <div className="fin-field">
              <label>Frecuencia</label>
              <select
                value={expenseKindFilter}
                onChange={(e) => setExpenseKindFilter(e.target.value)}
              >
                <option value="all">Todas</option>
                <option value="fixed">Fijos</option>
                <option value="occasional">Ocasionales</option>
              </select>
            </div>

            <div className="fin-field">
              <label>Destino</label>
              <select
                value={expenseScopeFilter}
                onChange={(e) => setExpenseScopeFilter(e.target.value)}
              >
                <option value="all">Todos</option>
                <option value="agency">Gastos de agencia</option>
                <option value="personal">Gastos personales</option>
              </select>
            </div>

            <div className="fin-filterField">
              <label>Categoría</label>
              <select
                value={expenseCategoryFilter}
                onChange={(e) => setExpenseCategoryFilter(e.target.value)}
              >
                <option value="all">Todas las categorías</option>
                {allMovementCategories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="fin-360-filterSummary">
            <div className="metric-card fin-360-filterMetric">
              <span>{finance360FilteredSummary.label}</span>

              <div className="fin-360-filterValues">
                <div>
                  <small>Ingresos</small>
                  <strong>{money(finance360FilteredSummary.incomeARS, "ARS")}</strong>
                </div>

                <div>
                  <small>Egresos</small>
                  <strong>{money(finance360FilteredSummary.expenseARS, "ARS")}</strong>
                </div>

                <div>
                  <small>Neto</small>
                  <strong>{money(finance360FilteredSummary.netARS, "ARS")}</strong>
                </div>
              </div>

              <small>
                {finance360FilteredSummary.count} movimiento(s)
                {(finance360FilteredSummary.incomeUSD > 0 ||
                  finance360FilteredSummary.expenseUSD > 0) &&
                  ` · USD neto ${money(finance360FilteredSummary.netUSD, "USD")}`}
              </small>
            </div>
          </div>

          <div className="fin-tableWrap large">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Entidad</th>
                  <th>Concepto</th>
                  <th>Tipo</th>
                  <th>Frecuencia</th>
                  <th>Destino</th>
                  <th>Monto</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>

              <tbody>
                {isLoadingFinance360 && (
                  <tr>
                    <td colSpan="9">Cargando el mes seleccionado...</td>
                  </tr>
                )}

                {!isLoadingFinance360 &&
                  finance360FilteredMovements.map((m) => (
                    <tr
                      key={m.id}
                      className={m.edited_at ? "fin-editedMovementRow" : ""}
                    >
                      <td>{formatDateAR(m.movement_date)}</td>
                      <td>{m.entity?.name || "-"}</td>
                      <td>{m.concept || "-"}</td>

                      <td>
                        <span
                          className={`status-badge ${
                            m.direction === "in" ? "good" : "bad"
                          }`}
                        >
                          {m.direction === "in" ? "Ingreso" : "Egreso"}
                        </span>
                      </td>

                      <td>
                        <select
                          className="fin-inlineSelect"
                          value={m.expense_kind || "occasional"}
                          onChange={(e) =>
                            updateMovementExpenseClassification(m.id, {
                              expense_kind: e.target.value,
                            })
                          }
                        >
                          <option value="occasional">
                            {m.direction === "in"
                              ? "Ingreso ocasional"
                              : "Gasto ocasional"}
                          </option>

                          <option value="fixed">
                            {m.direction === "in" ? "Ingreso fijo" : "Gasto fijo"}
                          </option>
                        </select>
                      </td>

                      <td>
                        {m.direction === "out" ? (
                          <select
                            className="fin-inlineSelect"
                            value={m.expense_scope || "agency"}
                            onChange={(e) =>
                              updateMovementExpenseClassification(m.id, {
                                expense_scope: e.target.value,
                              })
                            }
                          >
                            <option value="agency">Gasto agencia</option>
                            <option value="personal">Gasto personal</option>
                          </select>
                        ) : (
                          <span className="status-badge neutral">Ingreso</span>
                        )}
                      </td>

                      <td>{money(m.amount, m.currency)}</td>

                      <td>
                        <span className={`status-badge ${statusTone(m.status)}`}>
                          {getPendingSettlementText(m)}
                        </span>

                        {m.edited_at && (
                          <div className="fin-editedLabel">Editado</div>
                        )}
                      </td>

                      <td>
                        <button
                          type="button"
                          className="mini-btn fin-btn-light"
                          onClick={() => openEditMovementModal(m)}
                        >
                          Acciones
                        </button>
                      </td>
                    </tr>
                  ))}

                {!isLoadingFinance360 &&
                  finance360FilteredMovements.length === 0 && (
                    <tr>
                      <td colSpan="9">
                        No hay movimientos para los filtros seleccionados.
                      </td>
                    </tr>
                  )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {editMovementModal.open && (
        <div className="fin-modalOverlay" onClick={closeEditMovementModal}>
          <div className="fin-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Editar movimiento</h3>

            <p className="fin-modalText">
              {editMovementModal.movement?.concept || "Movimiento"} · monto actual:{" "}
              <strong>
                {money(
                  editMovementModal.movement?.amount,
                  editMovementModal.movement?.currency
                )}
              </strong>
              {" · "}categoría actual:{" "}
              <strong>
                {editMovementModal.movement?.category || "Sin categoría"}
              </strong>
            </p>

            {editMovementModal.movement?.edited_at && (
              <div className="fin-editHistoryBox">
                <strong>Edición anterior</strong>
                <p>
                  Monto original:{" "}
                  {money(
                    editMovementModal.movement?.original_amount,
                    editMovementModal.movement?.currency
                  )}
                </p>
                <p>
                  Monto anterior:{" "}
                  {money(
                    editMovementModal.movement?.last_amount_before_edit,
                    editMovementModal.movement?.currency
                  )}
                </p>
                <p>Nota: {editMovementModal.movement?.edit_note || "-"}</p>
                <p>
                  Editado por: {editMovementModal.movement?.edited_by_name || "-"}
                </p>
              </div>
            )}

            <form onSubmit={saveMovementAmountEdit} className="fin-formGrid">
              <div className="fin-field">
                <label>Nuevo monto</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  onWheel={(e) => e.currentTarget.blur()}
                  value={editMovementModal.amount}
                  onChange={(e) =>
                    setEditMovementModal((prev) => ({
                      ...prev,
                      amount: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="fin-field">
                <label>Categoría</label>
                <select
                  value={editMovementModal.category}
                  onChange={(e) =>
                    setEditMovementModal((prev) => ({
                      ...prev,
                      category: e.target.value,
                    }))
                  }
                >
                  <option value="">Sin categoría</option>
                  {allMovementCategories.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>

              <div className="fin-field full">
                <label>Nota de edición</label>
                <textarea
                  placeholder="Ej: Se cargó un cero de más, el importe correcto era..."
                  value={editMovementModal.note}
                  onChange={(e) =>
                    setEditMovementModal((prev) => ({
                      ...prev,
                      note: e.target.value,
                    }))
                  }
                />
              </div>

              <button type="submit" disabled={editMovementModal.loading}>
                {editMovementModal.loading
                  ? "Guardando..."
                  : "Guardar corrección"}
              </button>

              <button
                type="button"
                className="fin-btn-light"
                onClick={closeEditMovementModal}
                disabled={editMovementModal.loading}
              >
                Cancelar
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
