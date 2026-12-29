import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowRightLeft,
  Receipt,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";

import {
  EMPTY_MOVEMENT,
  EMPTY_TRANSFER,
  fetchAllFinanceRows,
  getDefaultDirectionByType,
  getDefaultSettlementLabel,
  getPendingSettlementText,
  isMovementPending,
  money,
  statusTone,
} from "../financeHelpers";

function currencyLabel(currency) {
  return currency === "ARS"
    ? "Pesos"
    : currency === "USD"
      ? "Dólares"
      : currency || "-";
}

function todayString() {
  const date = new Date();
  const offset = date.getTimezoneOffset();

  const localDate = new Date(
    date.getTime() -
      offset * 60 * 1000
  );

  return localDate
    .toISOString()
    .slice(0, 10);
}

function addDaysToLocalDateKey(
  dateKey,
  days
) {
  const [year, month, day] =
    String(dateKey)
      .split("-")
      .map(Number);

  const date = new Date(
    year,
    month - 1,
    day
  );

  date.setDate(
    date.getDate() + days
  );

  return [
    date.getFullYear(),
    String(
      date.getMonth() + 1
    ).padStart(2, "0"),
    String(
      date.getDate()
    ).padStart(2, "0"),
  ].join("-");
}

function getLast30DaysRange() {
  const to = todayString();

  return {
    from: addDaysToLocalDateKey(
      to,
      -29
    ),
    to,
  };
}

function formatDateAR(value) {
  if (!value) return "-";

  const datePart = String(
    value
  ).slice(0, 10);

  const [year, month, day] =
    datePart.split("-");

  if (!year || !month || !day) {
    return String(value);
  }

  return `${day}/${month}/${year}`;
}

function normalizeMovementCategory(
  value
) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ");
}

function getExpenseKindLabel(
  value,
  direction = "out"
) {
  const isIncome =
    direction === "in";

  if (value === "fixed") {
    return isIncome
      ? "Ingreso fijo"
      : "Gasto fijo";
  }

  return isIncome
    ? "Ingreso ocasional"
    : "Gasto ocasional";
}

function getExpenseScopeLabel(value) {
  const labels = {
    agency: "Gasto agencia",
    personal: "Gasto personal",
  };

  return (
    labels[value] ||
    "Gasto agencia"
  );
}

function SectionTitle({
  icon: Icon,
  title,
  description,
}) {
  return (
    <div className="fin-sectionTitle">
      <div className="fin-sectionIcon">
        <Icon size={18} />
      </div>

      <div>
        <h3>{title}</h3>

        {description && (
          <p>{description}</p>
        )}
      </div>
    </div>
  );
}

const MOVEMENT_HISTORY_SELECT = `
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
  transfer_pair_id,
  entity:finance_entities(
    id,
    name,
    entity_type,
    currency,
    current_balance,
    bank_id,
    bank:finance_banks(
      id,
      name,
      short_name
    )
  ),
  customer:finance_customers(
    id,
    full_name
  )
`;

const MOVEMENT_LOG_SELECT = `
  id,
  dealership_id,
  movement_id,
  action,
  payload,
  created_by,
  created_by_name,
  created_at
`;

const ENTITY_SELECT = `
  id,
  dealership_id,
  name,
  entity_type,
  currency,
  current_balance,
  bank_id,
  bank:finance_banks(
    id,
    name,
    short_name
  )
`;

const CUSTOMER_SELECT = `
  id,
  full_name
`;

const LOGS_LIST_LIMIT = 40;

export default function FinanceMovements() {
  const { dealershipId } =
    useDealership();

  const { user, profile } =
    useAuth();

  const [entities, setEntities] =
    useState([]);

  const [customers, setCustomers] =
    useState([]);

  const [movements, setMovements] =
    useState([]);

  const [logs, setLogs] =
    useState([]);

  const [movementForm, setMovementForm] =
    useState(EMPTY_MOVEMENT);

  const [transferForm, setTransferForm] =
    useState(EMPTY_TRANSFER);

  const [
    isCreatingMovement,
    setIsCreatingMovement,
  ] = useState(false);

  const [movementSearch, setMovementSearch] =
    useState("");

  const [
    movementExpenseKindFilter,
    setMovementExpenseKindFilter,
  ] = useState("all");

  const [
    movementExpenseScopeFilter,
    setMovementExpenseScopeFilter,
  ] = useState("all");

  const [
    movementCategoryFilter,
    setMovementCategoryFilter,
  ] = useState("all");

  const [
    customMovementCategories,
    setCustomMovementCategories,
  ] = useState([]);

  const [
    newMovementCategory,
    setNewMovementCategory,
  ] = useState("");

  const [
    savingMovementCategory,
    setSavingMovementCategory,
  ] = useState(false);

  const [
    financeActivityStartDay,
    setFinanceActivityStartDay,
  ] = useState(1);

  const [
    isLoadingHistory,
    setIsLoadingHistory,
  ] = useState(false);

  const [
    historyDateRange,
    setHistoryDateRange,
  ] = useState(() =>
    getLast30DaysRange()
  );

  const [
    historyDateDraft,
    setHistoryDateDraft,
  ] = useState(() =>
    getLast30DaysRange()
  );

  const [
    settleMovementModal,
    setSettleMovementModal,
  ] = useState({
    open: false,
    movement: null,
    entityId: "",
    settlementDate: todayString(),
    loading: false,
  });

  // Clientes no se necesitan para entrar a Movimientos.
  // Se cargan recién cuando el usuario abre el selector "Cliente relacionado".
  const customersLoadedRef =
    useRef(false);

  const allMovementCategories =
    useMemo(() => {
      return [
        ...new Map(
          customMovementCategories
            .map(
              normalizeMovementCategory
            )
            .filter(Boolean)
            .map((category) => [
              category.toLocaleLowerCase(
                "es"
              ),
              category,
            ])
        ).values(),
      ].sort((a, b) =>
        a.localeCompare(b, "es", {
          sensitivity: "base",
        })
      );
    }, [
      customMovementCategories,
    ]);

  const selectedMovementEntity =
    useMemo(
      () =>
        entities.find(
          (entity) =>
            entity.id ===
            movementForm.entity_id
        ) || null,
      [
        entities,
        movementForm.entity_id,
      ]
    );

  const loadEntities = async () => {
    if (!dealershipId) {
      return [];
    }

    try {
      const { data, error } =
        await supabase
          .from("finance_entities")
          .select(ENTITY_SELECT)
          .eq(
            "dealership_id",
            dealershipId
          )
          .order("name", {
            ascending: true,
          });

      if (error) throw error;

      const rows = data || [];
      setEntities(rows);

      return rows;
    } catch (error) {
      console.error(
        "Error cargando cajas y cuentas:",
        error
      );

      toast.error(
        error.message ||
          "No se pudieron cargar las cajas y cuentas"
      );

      return [];
    }
  };

  const loadMovementConfig =
    async () => {
      if (!dealershipId) return;

      try {
        const { data, error } =
          await supabase
            .from(
              "dealership_activity_periods"
            )
            .select(`
              start_day,
              finance_movement_categories
            `)
            .eq(
              "dealership_id",
              dealershipId
            )
            .maybeSingle();

        if (error) throw error;

        const storedCategories =
          Array.isArray(
            data?.finance_movement_categories
          )
            ? data.finance_movement_categories
                .map(
                  normalizeMovementCategory
                )
                .filter(Boolean)
            : [];

        setCustomMovementCategories(
          storedCategories
        );

        setFinanceActivityStartDay(
          data?.start_day || 1
        );
      } catch (error) {
        console.error(
          "Error cargando configuración financiera:",
          error
        );

        toast.error(
          error.message ||
            "No se pudo cargar la configuración de movimientos"
        );
      }
    };

  const loadCustomers = async () => {
    if (
      !dealershipId ||
      customersLoadedRef.current
    ) {
      return customers;
    }

    try {
      const { data, error } =
        await supabase
          .from("finance_customers")
          .select(CUSTOMER_SELECT)
          .eq(
            "dealership_id",
            dealershipId
          )
          .order("full_name", {
            ascending: true,
          });

      if (error) throw error;

      const rows = data || [];

      setCustomers(rows);
      customersLoadedRef.current =
        true;

      return rows;
    } catch (error) {
      console.error(
        "Error cargando clientes financieros:",
        error
      );

      toast.error(
        error.message ||
          "No se pudieron cargar los clientes"
      );

      return [];
    }
  };

  const loadMovementHistory =
    async (
      fromDate,
      toDate,
      {
        refreshEntities = false,
      } = {}
    ) => {
      if (
        !dealershipId ||
        !fromDate ||
        !toDate
      ) {
        return;
      }

      if (fromDate > toDate) {
        toast.warning(
          "La fecha desde no puede ser posterior a la fecha hasta"
        );

        return;
      }

      try {
        setIsLoadingHistory(true);

        // El rango se aplica en Supabase.
        // No descargamos movimientos históricos fuera de lo solicitado.
        const logsToExclusive =
          addDaysToLocalDateKey(
            toDate,
            1
          );

        const [
          movementsRes,
          logsRes,
          entitiesRes,
        ] = await Promise.all([
          // Lectura completa en tandas de 1.000 (S9, PERF-12): antes un rango
          // amplio se cortaba en 1.000 movimientos sin avisar.
          fetchAllFinanceRows(
            () =>
              supabase
                .from("finance_movements")
                .select(MOVEMENT_HISTORY_SELECT)
                .eq("dealership_id", dealershipId)
                .gte("movement_date", fromDate)
                .lte("movement_date", toDate)
                .order("movement_date", { ascending: false })
                .order("created_at", { ascending: false })
                .order("id", { ascending: false }),
            "Movimientos"
          ).then(
            (data) => ({ data, error: null }),
            (error) => ({ data: null, error })
          ),

          supabase
            .from(
              "finance_movement_logs"
            )
            .select(
              MOVEMENT_LOG_SELECT
            )
            .eq(
              "dealership_id",
              dealershipId
            )
            .gte(
              "created_at",
              `${fromDate}T00:00:00`
            )
            .lt(
              "created_at",
              `${logsToExclusive}T00:00:00`
            )
            .order("created_at", {
              ascending: false,
            })
            .limit(
              LOGS_LIST_LIMIT
            ),

          refreshEntities
            ? supabase
                .from(
                  "finance_entities"
                )
                .select(
                  ENTITY_SELECT
                )
                .eq(
                  "dealership_id",
                  dealershipId
                )
                .order("name", {
                  ascending: true,
                })
            : Promise.resolve({
                data: null,
                error: null,
              }),
        ]);

        if (
          movementsRes.error
        ) {
          throw movementsRes.error;
        }

        if (logsRes.error) {
          throw logsRes.error;
        }

        if (
          entitiesRes.error
        ) {
          throw entitiesRes.error;
        }

        setMovements(
          movementsRes.data || []
        );

        setLogs(
          logsRes.data || []
        );

        if (
          refreshEntities &&
          entitiesRes.data
        ) {
          setEntities(
            entitiesRes.data
          );
        }
      } catch (error) {
        console.error(
          "Error cargando historial financiero:",
          error
        );

        toast.error(
          error.message ||
            "No se pudo cargar el historial"
        );
      } finally {
        setIsLoadingHistory(false);
      }
    };

  useEffect(() => {
    if (!dealershipId) return;

    customersLoadedRef.current =
      false;

    setCustomers([]);
    setEntities([]);
    setMovements([]);
    setLogs([]);

    setMovementForm(
      EMPTY_MOVEMENT
    );

    setTransferForm(
      EMPTY_TRANSFER
    );

    setMovementSearch("");
    setMovementExpenseKindFilter(
      "all"
    );
    setMovementExpenseScopeFilter(
      "all"
    );
    setMovementCategoryFilter(
      "all"
    );

    const nextRange =
      getLast30DaysRange();

    setHistoryDateRange(
      nextRange
    );

    setHistoryDateDraft(
      nextRange
    );

    // Sólo lo necesario para esta pestaña:
    // entidades + configuración + últimos 30 días de movimientos/logs.
    Promise.all([
      loadEntities(),
      loadMovementConfig(),
      loadMovementHistory(
        nextRange.from,
        nextRange.to
      ),
    ]);
  }, [dealershipId]);

  const addMovementCategory =
    async () => {
      const category =
        normalizeMovementCategory(
          newMovementCategory
        );

      if (!category) {
        toast.warning(
          "Escribí un nombre para la categoría"
        );

        return;
      }

      const existing =
        allMovementCategories.find(
          (item) =>
            item.toLocaleLowerCase(
              "es"
            ) ===
            category.toLocaleLowerCase(
              "es"
            )
        );

      if (existing) {
        setMovementForm(
          (prev) => ({
            ...prev,
            category: existing,
          })
        );

        setNewMovementCategory(
          ""
        );

        toast.info(
          "La categoría ya existe y quedó seleccionada"
        );

        return;
      }

      const nextCategories = [
        ...customMovementCategories,
        category,
      ];

      try {
        setSavingMovementCategory(
          true
        );

        const { error } =
          await supabase
            .from(
              "dealership_activity_periods"
            )
            .upsert(
              {
                dealership_id:
                  dealershipId,

                start_day:
                  financeActivityStartDay ||
                  1,

                finance_movement_categories:
                  nextCategories,
              },
              {
                onConflict:
                  "dealership_id",
              }
            );

        if (error) throw error;

        setCustomMovementCategories(
          nextCategories
        );

        setMovementForm(
          (prev) => ({
            ...prev,
            category,
          })
        );

        setNewMovementCategory(
          ""
        );

        toast.success(
          `Categoría "${category}" agregada`
        );
      } catch (error) {
        console.error(
          "Error guardando categoría financiera:",
          error
        );

        toast.error(
          error.message ||
            "No se pudo guardar la categoría"
        );
      } finally {
        setSavingMovementCategory(
          false
        );
      }
    };

  const createMovement =
    async (event) => {
      event.preventDefault();

      if (
        isCreatingMovement
      ) {
        return;
      }

      if (
        !movementForm.entity_id ||
        !movementForm.concept.trim() ||
        !movementForm.amount
      ) {
        toast.warning(
          "Completá entidad, concepto e importe"
        );

        return;
      }

      try {
        setIsCreatingMovement(
          true
        );

        const isSettled =
          movementForm.settlement_status ===
          "settled";

        const { error } =
          await supabase
            .from(
              "finance_movements"
            )
            .insert({
              dealership_id:
                dealershipId,

              entity_id:
                movementForm.entity_id,

              movement_type:
                movementForm.movement_type,

              direction:
                movementForm.direction,

              status: isSettled
                ? "posted"
                : "pending",

              settlement_status:
                movementForm.settlement_status,

              settlement_label:
                movementForm.settlement_label,

              affects_balance:
                isSettled,

              due_date:
                movementForm.due_date ||
                null,

              settled_at: isSettled
                ? movementForm.settled_at ||
                  movementForm.movement_date
                : null,

              concept:
                movementForm.concept.trim(),

              category:
                movementForm.category?.trim() ||
                null,

              expense_kind:
                movementForm.expense_kind ||
                "occasional",

              expense_scope:
                movementForm.direction ===
                "out"
                  ? movementForm.expense_scope ||
                    "agency"
                  : null,

              amount: Number(
                movementForm.amount
              ),

              currency:
                movementForm.currency,

              movement_date:
                isSettled
                  ? movementForm.settled_at ||
                    movementForm.movement_date
                  : movementForm.movement_date,

              counterpart_name:
                movementForm.counterpart_name?.trim() ||
                null,

              counterpart_type:
                movementForm.counterpart_type?.trim() ||
                null,

              reference:
                movementForm.reference?.trim() ||
                null,

              source_module:
                movementForm.source_module?.trim() ||
                "manual",

              source_table:
                movementForm.source_table?.trim() ||
                null,

              source_id:
                movementForm.source_id ||
                null,

              vehicle_id:
                movementForm.vehicle_id ||
                null,

              customer_id:
                movementForm.customer_id ||
                null,

              created_by:
                user?.id || null,

              created_by_name:
                profile?.name ||
                user?.email ||
                "Usuario",
            });

        if (error) throw error;

        toast.success(
          isSettled
            ? "Movimiento registrado e impactado en saldo"
            : "Movimiento pendiente registrado"
        );

        setMovementForm(
          EMPTY_MOVEMENT
        );

        // Refrescamos sólo esta pestaña y las entidades cuyo saldo pudo cambiar.
        await loadMovementHistory(
          historyDateRange.from,
          historyDateRange.to,
          {
            refreshEntities:
              isSettled,
          }
        );
      } catch (error) {
        console.error(
          "Error registrando movimiento:",
          error
        );

        toast.error(
          error.message ||
            "Error registrando movimiento"
        );
      } finally {
        setIsCreatingMovement(
          false
        );
      }
    };

  const createTransfer =
    async (event) => {
      event.preventDefault();

      if (
        !transferForm.from_entity_id ||
        !transferForm.to_entity_id ||
        !transferForm.amount
      ) {
        toast.warning(
          "Completá origen, destino e importe"
        );

        return;
      }

      if (
        transferForm.from_entity_id ===
        transferForm.to_entity_id
      ) {
        toast.warning(
          "Origen y destino no pueden ser iguales"
        );

        return;
      }

      const origin =
        entities.find(
          (entity) =>
            entity.id ===
            transferForm.from_entity_id
        );

      const destination =
        entities.find(
          (entity) =>
            entity.id ===
            transferForm.to_entity_id
        );

      if (
        !origin ||
        !destination
      ) {
        toast.warning(
          "No se encontró la entidad de origen o destino"
        );

        return;
      }

      if (
        origin.currency !==
          transferForm.currency ||
        destination.currency !==
          transferForm.currency
      ) {
        toast.warning(
          "Origen, destino y transferencia deben utilizar la misma moneda"
        );

        return;
      }

      try {
        const pairId =
          crypto.randomUUID();

        const basePayload = {
          dealership_id:
            dealershipId,

          movement_type:
            "transfer",

          status: "posted",

          settlement_status:
            "settled",

          settlement_label:
            "transferencia",

          affects_balance: true,

          amount: Number(
            transferForm.amount
          ),

          currency:
            transferForm.currency,

          movement_date:
            transferForm.movement_date,

          settled_at:
            transferForm.movement_date,

          reference:
            transferForm.reference?.trim() ||
            null,

          transfer_pair_id:
            pairId,

          created_by:
            user?.id || null,

          created_by_name:
            profile?.name ||
            user?.email ||
            "Usuario",

          source_module:
            "treasury_transfer",
        };

        const payload = [
          {
            ...basePayload,

            entity_id:
              transferForm.from_entity_id,

            direction: "out",

            concept:
              transferForm.concept?.trim() ||
              `Transferencia a ${
                destination?.name ||
                "destino"
              }`,

            counterpart_name:
              destination?.name ||
              null,

            counterpart_type:
              destination?.entity_type ||
              null,
          },

          {
            ...basePayload,

            entity_id:
              transferForm.to_entity_id,

            direction: "in",

            concept:
              transferForm.concept?.trim() ||
              `Transferencia desde ${
                origin?.name ||
                "origen"
              }`,

            counterpart_name:
              origin?.name ||
              null,

            counterpart_type:
              origin?.entity_type ||
              null,
          },
        ];

        const { error } =
          await supabase
            .from(
              "finance_movements"
            )
            .insert(payload);

        if (error) throw error;

        toast.success(
          "Transferencia registrada en origen y destino"
        );

        setTransferForm(
          EMPTY_TRANSFER
        );

        await loadMovementHistory(
          historyDateRange.from,
          historyDateRange.to,
          {
            refreshEntities: true,
          }
        );
      } catch (error) {
        console.error(
          "Error registrando transferencia:",
          error
        );

        toast.error(
          error.message ||
            "Error registrando transferencia"
        );
      }
    };

  const applyHistoryDateRange =
    async () => {
      if (
        !historyDateDraft.from ||
        !historyDateDraft.to
      ) {
        toast.warning(
          "Seleccioná fecha desde y fecha hasta"
        );

        return;
      }

      if (
        historyDateDraft.from >
        historyDateDraft.to
      ) {
        toast.warning(
          "La fecha desde no puede ser posterior a la fecha hasta"
        );

        return;
      }

      const nextRange = {
        from:
          historyDateDraft.from,

        to:
          historyDateDraft.to,
      };

      setHistoryDateRange(
        nextRange
      );

      await loadMovementHistory(
        nextRange.from,
        nextRange.to
      );
    };

  const resetHistoryToLast30Days =
    async () => {
      const nextRange =
        getLast30DaysRange();

      setHistoryDateDraft(
        nextRange
      );

      setHistoryDateRange(
        nextRange
      );

      await loadMovementHistory(
        nextRange.from,
        nextRange.to
      );
    };

  const openSettleMovementModal =
    (movement) => {
      setSettleMovementModal({
        open: true,
        movement,

        entityId:
          movement.entity_id ||
          "",

        settlementDate:
          todayString(),

        loading: false,
      });
    };

  const closeSettleMovementModal =
    () => {
      if (
        settleMovementModal.loading
      ) {
        return;
      }

      setSettleMovementModal({
        open: false,
        movement: null,
        entityId: "",
        settlementDate:
          todayString(),
        loading: false,
      });
    };

  const settlePendingMovement =
    async () => {
      const movement =
        settleMovementModal.movement;

      if (!movement) return;

      const selectedEntity =
        entities.find(
          (entity) =>
            entity.id ===
            settleMovementModal.entityId
        );

      if (!selectedEntity) {
        toast.warning(
          movement.direction ===
          "in"
            ? "Seleccioná la caja o cuenta donde ingresó el dinero"
            : "Seleccioná la caja o cuenta desde donde se realizará el pago"
        );

        return;
      }

      if (
        movement.currency &&
        selectedEntity.currency &&
        movement.currency !==
          selectedEntity.currency
      ) {
        toast.warning(
          `La cuenta seleccionada es ${selectedEntity.currency} y el movimiento está en ${movement.currency}`
        );

        return;
      }

      if (
        !settleMovementModal.settlementDate
      ) {
        toast.warning(
          "Seleccioná la fecha real del pago o cobro"
        );

        return;
      }

      try {
        setSettleMovementModal(
          (prev) => ({
            ...prev,
            loading: true,
          })
        );

        const { error } =
          await supabase
            .from(
              "finance_movements"
            )
            .update({
              entity_id:
                selectedEntity.id,

              status: "posted",

              settlement_status:
                "settled",

              affects_balance: true,

              settled_at:
                settleMovementModal.settlementDate,

              movement_date:
                settleMovementModal.settlementDate,
            })
            .eq(
              "id",
              movement.id
            )
            .eq(
              "dealership_id",
              dealershipId
            );

        if (error) throw error;

        toast.success(
          movement.direction ===
          "in"
            ? `Movimiento cobrado en ${selectedEntity.name}`
            : `Movimiento pagado desde ${selectedEntity.name}`
        );

        closeSettleMovementModal();

        await loadMovementHistory(
          historyDateRange.from,
          historyDateRange.to,
          {
            refreshEntities: true,
          }
        );
      } catch (error) {
        console.error(
          "Error liquidando movimiento:",
          error
        );

        toast.error(
          error.message ||
            "Error actualizando movimiento"
        );

        setSettleMovementModal(
          (prev) => ({
            ...prev,
            loading: false,
          })
        );
      }
    };

  const filteredMovements =
    useMemo(() => {
      const query =
        movementSearch
          .toLowerCase()
          .trim();

      return movements.filter(
        (movement) => {
          const type =
            movement.direction ===
            "in"
              ? "ingreso"
              : "egreso";

          const expenseKind =
            movement.expense_kind ||
            "occasional";

          const expenseScope =
            movement.expense_scope ||
            "agency";

          if (
            movementExpenseKindFilter !==
              "all" &&
            expenseKind !==
              movementExpenseKindFilter
          ) {
            return false;
          }

          if (
            movementExpenseScopeFilter !==
              "all" &&
            expenseScope !==
              movementExpenseScopeFilter
          ) {
            return false;
          }

          if (
            movementCategoryFilter !==
              "all" &&
            normalizeMovementCategory(
              movement.category
            ) !==
              movementCategoryFilter
          ) {
            return false;
          }

          if (!query) {
            return true;
          }

          return `${movement.concept || ""} ${
            movement.counterpart_name ||
            ""
          } ${
            movement.entity?.name ||
            ""
          } ${
            movement.customer?.full_name ||
            ""
          } ${
            movement.category || ""
          } ${getExpenseKindLabel(
            expenseKind,
            movement.direction
          )} ${getExpenseScopeLabel(
            expenseScope
          )} ${type} ${
            movement.direction || ""
          }`
            .toLowerCase()
            .includes(query);
        }
      );
    }, [
      movements,
      movementSearch,
      movementExpenseKindFilter,
      movementExpenseScopeFilter,
      movementCategoryFilter,
    ]);

  return (
    <>
      <div className="fin-movements-layout">
        <div className="fin-panel">
          <SectionTitle
            icon={Receipt}
            title="Movimiento manual"
            description="Ingreso, egreso o ajuste. Se usa cuando el hecho financiero no nace automáticamente de otro módulo."
          />

          <form
            onSubmit={createMovement}
            className="fin-formGrid"
          >
            <div className="fin-field">
              <label>
                Cuenta o caja
              </label>

              <select
                value={
                  movementForm.entity_id
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    entity_id:
                      event.target
                        .value,
                  })
                }
              >
                <option value="">
                  Seleccionar entidad
                </option>

                {entities.map(
                  (entity) => (
                    <option
                      key={entity.id}
                      value={entity.id}
                    >
                      {entity.name} ·{" "}
                      {currencyLabel(
                        entity.currency
                      )}{" "}
                      ·{" "}
                      {money(
                        Number(
                          entity.current_balance ||
                            0
                        ),
                        entity.currency
                      )}
                    </option>
                  )
                )}
              </select>

              {selectedMovementEntity && (
                <div
                  style={{
                    marginTop: "8px",
                    padding:
                      "10px 12px",
                    borderRadius:
                      "10px",

                    background:
                      Number(
                        selectedMovementEntity.current_balance ||
                          0
                      ) < 0
                        ? "#fff1f2"
                        : "#f8fafc",

                    border:
                      Number(
                        selectedMovementEntity.current_balance ||
                          0
                      ) < 0
                        ? "1px solid #fecdd3"
                        : "1px solid #e2e8f0",

                    display: "flex",
                    alignItems:
                      "center",
                    justifyContent:
                      "space-between",
                    gap: "12px",
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    style={{
                      fontSize:
                        "0.8rem",
                      color:
                        "#64748b",
                      fontWeight: 700,
                    }}
                  >
                    Saldo actual de{" "}
                    {
                      selectedMovementEntity.name
                    }
                  </span>

                  <strong
                    style={{
                      fontSize:
                        "0.95rem",

                      color:
                        Number(
                          selectedMovementEntity.current_balance ||
                            0
                        ) < 0
                          ? "#dc2626"
                          : "#0f172a",
                    }}
                  >
                    {money(
                      Number(
                        selectedMovementEntity.current_balance ||
                          0
                      ),
                      selectedMovementEntity.currency
                    )}
                  </strong>
                </div>
              )}
            </div>

            <div className="fin-field">
              <label>
                Tipo de movimiento
              </label>

              <select
                value={
                  movementForm.movement_type
                }
                onChange={(event) => {
                  const nextType =
                    event.target.value;

                  const nextDirection =
                    getDefaultDirectionByType(
                      nextType
                    );

                  const nextSettlementLabel =
                    getDefaultSettlementLabel(
                      nextType
                    );

                  setMovementForm(
                    (prev) => ({
                      ...prev,

                      movement_type:
                        nextType,

                      direction:
                        nextDirection,

                      expense_scope:
                        nextDirection ===
                        "out"
                          ? prev.expense_scope ||
                            "agency"
                          : null,

                      settlement_label:
                        nextSettlementLabel,

                      due_date:
                        prev.due_date ||
                        prev.movement_date ||
                        todayString(),

                      settled_at:
                        prev.settlement_status ===
                        "settled"
                          ? prev.settled_at ||
                            prev.movement_date ||
                            todayString()
                          : null,
                    })
                  );
                }}
              >
                <option value="income">
                  Ingreso
                </option>

                <option value="expense">
                  Egreso
                </option>

                <option value="adjustment">
                  Ajuste
                </option>
              </select>
            </div>

            <div className="fin-field">
              <label>
                Dirección del dinero
              </label>

              <select
                value={
                  movementForm.direction
                }
                onChange={(event) => {
                  const nextDirection =
                    event.target.value;

                  setMovementForm(
                    (prev) => ({
                      ...prev,

                      direction:
                        nextDirection,

                      expense_scope:
                        nextDirection ===
                        "out"
                          ? prev.expense_scope ||
                            "agency"
                          : null,
                    })
                  );
                }}
              >
                <option value="in">
                  Entra dinero
                </option>

                <option value="out">
                  Sale dinero
                </option>
              </select>
            </div>

            <div className="fin-field">
              <label>
                {movementForm.direction ===
                "in"
                  ? "Estado del cobro"
                  : "Estado del pago"}
              </label>

              <select
                value={
                  movementForm.settlement_status
                }
                onChange={(event) => {
                  const nextStatus =
                    event.target.value;

                  setMovementForm(
                    (prev) => ({
                      ...prev,

                      settlement_status:
                        nextStatus,

                      affects_balance:
                        nextStatus ===
                        "settled",

                      settled_at:
                        nextStatus ===
                        "settled"
                          ? prev.settled_at ||
                            prev.movement_date ||
                            todayString()
                          : null,
                    })
                  );
                }}
              >
                {movementForm.direction ===
                "in" ? (
                  <>
                    <option value="settled">
                      Cobró
                    </option>

                    <option value="pending">
                      No cobró
                    </option>
                  </>
                ) : (
                  <>
                    <option value="settled">
                      Pagó
                    </option>

                    <option value="pending">
                      No pagó
                    </option>
                  </>
                )}
              </select>
            </div>

            <div className="fin-field">
              <label>
                {movementForm.direction ===
                "in"
                  ? "Fecha de cobro"
                  : "Fecha de pago"}
              </label>

              <input
                type="date"
                value={
                  movementForm.due_date ||
                  ""
                }
                onChange={(event) =>
                  setMovementForm(
                    (prev) => ({
                      ...prev,

                      due_date:
                        event.target
                          .value,
                    })
                  )
                }
              />
            </div>

            {movementForm.settlement_status ===
              "settled" && (
              <div className="fin-field">
                <label>
                  {movementForm.direction ===
                  "in"
                    ? "Fecha real de cobro"
                    : "Fecha real de pago"}
                </label>

                <input
                  type="date"
                  value={
                    movementForm.settled_at ||
                    ""
                  }
                  onChange={(event) =>
                    setMovementForm(
                      (prev) => ({
                        ...prev,

                        settled_at:
                          event.target
                            .value,
                      })
                    )
                  }
                />
              </div>
            )}

            <div className="fin-field full">
              <label>
                Concepto
              </label>

              <input
                placeholder="Ej: Pago a gestoría, Cobro de seña, Ajuste de caja"
                value={
                  movementForm.concept
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    concept:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Categoría
              </label>

              <select
                value={
                  movementForm.category ||
                  ""
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    category:
                      event.target
                        .value,
                  })
                }
              >
                <option value="">
                  Sin categoría
                </option>

                {allMovementCategories.map(
                  (category) => (
                    <option
                      key={category}
                      value={category}
                    >
                      {category}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="fin-field full fin-categoryCreator">
              <label>
                Crear nueva categoría
              </label>

              <div className="fin-categoryCreatorRow">
                <input
                  placeholder="Ej: Seguros, Publicidad, Repuestos..."
                  value={
                    newMovementCategory
                  }
                  onChange={(event) =>
                    setNewMovementCategory(
                      event.target
                        .value
                    )
                  }
                  onKeyDown={(
                    event
                  ) => {
                    if (
                      event.key ===
                      "Enter"
                    ) {
                      event.preventDefault();

                      addMovementCategory();
                    }
                  }}
                />

                <button
                  type="button"
                  className="mini-btn"
                  onClick={
                    addMovementCategory
                  }
                  disabled={
                    savingMovementCategory
                  }
                >
                  {savingMovementCategory
                    ? "Guardando..."
                    : "Agregar categoría"}
                </button>
              </div>

              <span className="fin-helpText">
                Se guarda para esta
                concesionaria y queda
                disponible en filtros y
                futuros movimientos.
              </span>
            </div>

            <div className="fin-field">
              <label>
                Frecuencia del movimiento
              </label>

              <select
                value={
                  movementForm.expense_kind ||
                  "occasional"
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    expense_kind:
                      event.target
                        .value,
                  })
                }
              >
                <option value="occasional">
                  Ocasional
                </option>

                <option value="fixed">
                  Fijo
                </option>
              </select>
            </div>

            {movementForm.direction ===
              "out" && (
              <div className="fin-field">
                <label>
                  Destino del gasto
                </label>

                <select
                  value={
                    movementForm.expense_scope ||
                    "agency"
                  }
                  onChange={(event) =>
                    setMovementForm({
                      ...movementForm,

                      expense_scope:
                        event.target
                          .value,
                    })
                  }
                >
                  <option value="agency">
                    Gasto agencia
                  </option>

                  <option value="personal">
                    Gasto personal
                  </option>
                </select>
              </div>
            )}

            <div className="fin-field">
              <label>
                Importe
              </label>

              <input
                type="number"
                placeholder="0"
                onWheel={(e) => e.currentTarget.blur()}
                value={
                  movementForm.amount
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    amount:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Moneda
              </label>

              <select
                value={
                  movementForm.currency
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    currency:
                      event.target
                        .value,
                  })
                }
              >
                <option value="ARS">
                  Pesos
                </option>

                <option value="USD">
                  USD
                </option>
              </select>
            </div>

            <div className="fin-field">
              <label>
                Fecha efectiva
              </label>

              <input
                type="date"
                value={
                  movementForm.movement_date
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    movement_date:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Contraparte
              </label>

              <input
                placeholder="A quién se le pagó o de quién se cobró"
                value={
                  movementForm.counterpart_name
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    counterpart_name:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Tipo de contraparte
              </label>

              <input
                placeholder="cliente, proveedor, banco, empleado..."
                value={
                  movementForm.counterpart_type
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    counterpart_type:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Referencia
              </label>

              <input
                placeholder="N° recibo, transferencia, comprobante"
                value={
                  movementForm.reference
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    reference:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Módulo origen
              </label>

              <input
                placeholder="manual, ventas, compras, financiacion..."
                value={
                  movementForm.source_module
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    source_module:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Cliente relacionado
              </label>

              <select
                value={
                  movementForm.customer_id
                }
                onFocus={
                  loadCustomers
                }
                onChange={(event) =>
                  setMovementForm({
                    ...movementForm,

                    customer_id:
                      event.target
                        .value,
                  })
                }
              >
                <option value="">
                  Sin cliente
                </option>

                {customers.map(
                  (customer) => (
                    <option
                      key={
                        customer.id
                      }
                      value={
                        customer.id
                      }
                    >
                      {
                        customer.full_name
                      }
                    </option>
                  )
                )}
              </select>
            </div>

            <button
              type="submit"
              disabled={
                isCreatingMovement
              }
            >
              {isCreatingMovement
                ? "Registrando..."
                : "Registrar movimiento"}
            </button>
          </form>

          <SectionTitle
            icon={ArrowRightLeft}
            title="Transferencia entre entidades"
            description="Crea automáticamente un egreso en origen y un ingreso en destino, ambos enlazados."
          />

          <form
            onSubmit={createTransfer}
            className="fin-formGrid fin-sepTop"
          >
            <div className="fin-field">
              <label>
                Sale desde
              </label>

              <select
                value={
                  transferForm.from_entity_id
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    from_entity_id:
                      event.target
                        .value,
                  })
                }
              >
                <option value="">
                  Entidad origen
                </option>

                {entities.map(
                  (entity) => (
                    <option
                      key={entity.id}
                      value={entity.id}
                    >
                      {entity.name} ·{" "}
                      {currencyLabel(
                        entity.currency
                      )}{" "}
                      ·{" "}
                      {money(
                        Number(
                          entity.current_balance ||
                            0
                        ),
                        entity.currency
                      )}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="fin-field">
              <label>
                Entra en
              </label>

              <select
                value={
                  transferForm.to_entity_id
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    to_entity_id:
                      event.target
                        .value,
                  })
                }
              >
                <option value="">
                  Entidad destino
                </option>

                {entities.map(
                  (entity) => (
                    <option
                      key={entity.id}
                      value={entity.id}
                    >
                      {entity.name} ·{" "}
                      {currencyLabel(
                        entity.currency
                      )}{" "}
                      ·{" "}
                      {money(
                        Number(
                          entity.current_balance ||
                            0
                        ),
                        entity.currency
                      )}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="fin-field">
              <label>
                Importe
              </label>

              <input
                type="number"
                placeholder="0"
                onWheel={(e) => e.currentTarget.blur()}
                value={
                  transferForm.amount
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    amount:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Moneda
              </label>

              <select
                value={
                  transferForm.currency
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    currency:
                      event.target
                        .value,
                  })
                }
              >
                <option value="ARS">
                  Pesos
                </option>

                <option value="USD">
                  USD
                </option>
              </select>
            </div>

            <div className="fin-field">
              <label>
                Fecha efectiva
              </label>

              <input
                type="date"
                value={
                  transferForm.movement_date
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    movement_date:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field">
              <label>
                Referencia
              </label>

              <input
                placeholder="Ej: transferencia interna tesorería"
                value={
                  transferForm.reference
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    reference:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <div className="fin-field full">
              <label>
                Concepto
              </label>

              <input
                placeholder="Opcional, si no se genera uno automático"
                value={
                  transferForm.concept
                }
                onChange={(event) =>
                  setTransferForm({
                    ...transferForm,

                    concept:
                      event.target
                        .value,
                  })
                }
              />
            </div>

            <button type="submit">
              Registrar transferencia
            </button>
          </form>
        </div>

        <div className="fin-panel">
          <SectionTitle
            icon={Receipt}
            title="Historial de movimientos"
            description="Buscador rápido y log de auditoría para saber qué pasó con el dinero y quién lo registró."
          />

          <div className="fin-formGrid fin-blockBottom">
            <div className="fin-field">
              <label>Desde</label>

              <input
                type="date"
                value={
                  historyDateDraft.from
                }
                onChange={(event) =>
                  setHistoryDateDraft(
                    (prev) => ({
                      ...prev,

                      from:
                        event.target
                          .value,
                    })
                  )
                }
              />
            </div>

            <div className="fin-field">
              <label>Hasta</label>

              <input
                type="date"
                value={
                  historyDateDraft.to
                }
                onChange={(event) =>
                  setHistoryDateDraft(
                    (prev) => ({
                      ...prev,

                      to:
                        event.target
                          .value,
                    })
                  )
                }
              />
            </div>

            <button
              type="button"
              onClick={
                applyHistoryDateRange
              }
              disabled={
                isLoadingHistory
              }
            >
              {isLoadingHistory
                ? "Cargando..."
                : "Aplicar rango"}
            </button>

            <button
              type="button"
              className="fin-btn-light"
              onClick={
                resetHistoryToLast30Days
              }
              disabled={
                isLoadingHistory
              }
            >
              Últimos 30 días
            </button>
          </div>

          <div className="fin-movementFilters">
            <div className="fin-searchBox">
              <input
                placeholder="Buscar dentro del rango cargado..."
                value={
                  movementSearch
                }
                onChange={(event) =>
                  setMovementSearch(
                    event.target
                      .value
                  )
                }
              />
            </div>

            <select
              value={
                movementExpenseScopeFilter
              }
              onChange={(event) =>
                setMovementExpenseScopeFilter(
                  event.target
                    .value
                )
              }
            >
              <option value="all">
                Todos los gastos
              </option>

              <option value="agency">
                Gastos agencia
              </option>

              <option value="personal">
                Gastos personales
              </option>
            </select>

            <select
              value={
                movementExpenseKindFilter
              }
              onChange={(event) =>
                setMovementExpenseKindFilter(
                  event.target
                    .value
                )
              }
            >
              <option value="all">
                Todas las frecuencias
              </option>

              <option value="fixed">
                Movimientos fijos
              </option>

              <option value="occasional">
                Movimientos ocasionales
              </option>
            </select>

            <select
              value={
                movementCategoryFilter
              }
              onChange={(event) =>
                setMovementCategoryFilter(
                  event.target
                    .value
                )
              }
            >
              <option value="all">
                Todas las categorías
              </option>

              {allMovementCategories.map(
                (category) => (
                  <option
                    key={category}
                    value={category}
                  >
                    {category}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="fin-tableWrap large">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Entidad</th>
                  <th>Concepto</th>
                  <th>Tipo</th>
                  <th>
                    Clasificación
                  </th>
                  <th>Monto</th>
                  <th>Cliente</th>
                  <th>
                    Contraparte
                  </th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>

              <tbody>
                {isLoadingHistory && (
                  <tr>
                    <td colSpan="10">
                      Cargando movimientos
                      del rango
                      solicitado...
                    </td>
                  </tr>
                )}

                {!isLoadingHistory &&
                  filteredMovements.length ===
                    0 && (
                    <tr>
                      <td colSpan="10">
                        No hay movimientos
                        en el rango
                        solicitado.
                      </td>
                    </tr>
                  )}

                {!isLoadingHistory &&
                  filteredMovements.map(
                    (movement) => (
                      <tr
                        key={
                          movement.id
                        }
                      >
                        <td>
                          {formatDateAR(
                            movement.movement_date
                          )}
                        </td>

                        <td>
                          {movement
                            .entity
                            ?.name ||
                            "-"}
                        </td>

                        <td>
                          {
                            movement.concept
                          }
                        </td>

                        <td>
                          {movement.direction ===
                          "in"
                            ? "Ingreso"
                            : "Egreso"}
                        </td>

                        <td>
                          <div className="fin-expenseTags">
                            {movement.direction ===
                              "out" && (
                              <span>
                                {getExpenseScopeLabel(
                                  movement.expense_scope
                                )}
                              </span>
                            )}

                            <span>
                              {getExpenseKindLabel(
                                movement.expense_kind,
                                movement.direction
                              )}
                            </span>
                          </div>
                        </td>

                        <td>
                          {money(
                            movement.amount,
                            movement.currency
                          )}
                        </td>

                        <td>
                          {movement
                            .customer
                            ?.full_name ||
                            "-"}
                        </td>

                        <td>
                          {movement.counterpart_name ||
                            "-"}
                        </td>

                        <td>
                          <span
                            className={`status-badge ${statusTone(
                              movement.status
                            )}`}
                          >
                            {getPendingSettlementText(
                              movement
                            )}
                          </span>
                        </td>

                        <td>
                          {isMovementPending(
                            movement
                          ) ? (
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() =>
                                openSettleMovementModal(
                                  movement
                                )
                              }
                            >
                              {movement.direction ===
                              "in"
                                ? "Marcar cobrado"
                                : "Marcar pagado"}
                            </button>
                          ) : (
                            <span className="fin-paidInline">
                              {getPendingSettlementText(
                                movement
                              )}
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  )}
              </tbody>
            </table>
          </div>

          <h4 className="fin-subTitle">
            Log de auditoría
          </h4>

          <div className="fin-tableWrap fin-log-tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Acción</th>
                  <th>
                    Movimiento
                  </th>
                  <th>Usuario</th>
                </tr>
              </thead>

              <tbody>
                {isLoadingHistory && (
                  <tr>
                    <td colSpan="4">
                      Cargando logs del
                      rango solicitado...
                    </td>
                  </tr>
                )}

                {!isLoadingHistory &&
                  logs.length === 0 && (
                    <tr>
                      <td colSpan="4">
                        No hay logs en el
                        rango solicitado.
                      </td>
                    </tr>
                  )}

                {!isLoadingHistory &&
                  logs.map((log) => (
                    <tr key={log.id}>
                      <td>
                        {new Date(
                          log.created_at
                        ).toLocaleString(
                          "es-AR"
                        )}
                      </td>

                      <td>
                        <span
                          className={`status-badge ${statusTone(
                            log.action ===
                              "deleted"
                              ? "cancelled"
                              : "posted"
                          )}`}
                        >
                          {log.action}
                        </span>
                      </td>

                      <td>
                        {log.payload
                          ?.concept ||
                          log.payload
                            ?.new
                            ?.concept ||
                          log.payload
                            ?.old
                            ?.concept ||
                          "Movimiento"}
                      </td>

                      <td>
                        {log.created_by_name ||
                          "-"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {settleMovementModal.open &&
        settleMovementModal.movement && (
          <div
            className="fin-modalOverlay"
            onClick={
              closeSettleMovementModal
            }
          >
            <div
              className="fin-modal fin-settleMovementModal"
              onClick={(event) =>
                event.stopPropagation()
              }
            >
              <div className="fin-modalHeader">
                <div>
                  <h3>
                    {settleMovementModal
                      .movement
                      .direction ===
                    "in"
                      ? "Confirmar cobro del movimiento"
                      : "Confirmar pago del movimiento"}
                  </h3>

                  <p>
                    Confirmá o cambiá
                    la cuenta antes de
                    impactar el saldo.
                  </p>
                </div>

                <button
                  type="button"
                  className="fin-modalClose"
                  onClick={
                    closeSettleMovementModal
                  }
                  disabled={
                    settleMovementModal.loading
                  }
                >
                  <X size={20} />
                </button>
              </div>

              <div className="fin-settleSummary">
                <div>
                  <span>
                    Concepto
                  </span>

                  <strong>
                    {settleMovementModal
                      .movement
                      .concept ||
                      "Movimiento"}
                  </strong>
                </div>

                <div>
                  <span>Monto</span>

                  <strong>
                    {money(
                      settleMovementModal
                        .movement
                        .amount,

                      settleMovementModal
                        .movement
                        .currency
                    )}
                  </strong>
                </div>

                <div>
                  <span>
                    Cuenta asignada
                    originalmente
                  </span>

                  <strong>
                    {settleMovementModal
                      .movement
                      .entity?.name ||
                      "Sin cuenta"}
                  </strong>
                </div>
              </div>

              <div className="fin-formGrid">
                <div className="fin-field full">
                  <label>
                    {settleMovementModal
                      .movement
                      .direction ===
                    "in"
                      ? "Caja o cuenta donde ingresó el dinero"
                      : "Caja o cuenta desde donde saldrá el pago"}
                  </label>

                  <select
                    value={
                      settleMovementModal.entityId
                    }
                    onChange={(
                      event
                    ) =>
                      setSettleMovementModal(
                        (prev) => ({
                          ...prev,

                          entityId:
                            event
                              .target
                              .value,
                        })
                      )
                    }
                    disabled={
                      settleMovementModal.loading
                    }
                  >
                    <option value="">
                      Seleccionar caja o
                      cuenta
                    </option>

                    {entities
                      .filter(
                        (entity) =>
                          !settleMovementModal
                            .movement
                            .currency ||
                          entity.currency ===
                            settleMovementModal
                              .movement
                              .currency
                      )
                      .map(
                        (entity) => (
                          <option
                            key={
                              entity.id
                            }
                            value={
                              entity.id
                            }
                          >
                            {entity.name} ·{" "}
                            {currencyLabel(
                              entity.currency
                            )}{" "}
                            ·{" "}
                            {money(
                              Number(
                                entity.current_balance ||
                                  0
                              ),
                              entity.currency
                            )}
                          </option>
                        )
                      )}
                  </select>
                </div>

                <div className="fin-field full">
                  <label>
                    {settleMovementModal
                      .movement
                      .direction ===
                    "in"
                      ? "Fecha real del cobro"
                      : "Fecha real del pago"}
                  </label>

                  <input
                    type="date"
                    value={
                      settleMovementModal.settlementDate
                    }
                    onChange={(
                      event
                    ) =>
                      setSettleMovementModal(
                        (prev) => ({
                          ...prev,

                          settlementDate:
                            event
                              .target
                              .value,
                        })
                      )
                    }
                    disabled={
                      settleMovementModal.loading
                    }
                  />
                </div>
              </div>

              <div className="fin-modalActions">
                <button
                  type="button"
                  className="fin-btn-light"
                  onClick={
                    closeSettleMovementModal
                  }
                  disabled={
                    settleMovementModal.loading
                  }
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  onClick={
                    settlePendingMovement
                  }
                  disabled={
                    settleMovementModal.loading
                  }
                >
                  {settleMovementModal.loading
                    ? "Guardando..."
                    : settleMovementModal
                          .movement
                          .direction ===
                        "in"
                      ? "Confirmar cobro"
                      : "Confirmar pago"}
                </button>
              </div>
            </div>
          </div>
        )}
    </>
  );
}
