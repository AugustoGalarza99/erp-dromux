import {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Bell,
  Landmark,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";

import {
  getCheckStatusLabel,
  money,
} from "../financeHelpers";

import SaleCreditsPanel from "./SaleCreditsPanel";
import PendingClosingsNotice from "./PendingClosingsNotice";
import CashShortageNotice from "./CashShortageNotice";

const DUE_ALERT_DAYS = 3;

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

function addDaysToDateKey(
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

function currentMonthEndKey() {
  const date = new Date();

  return [
    date.getFullYear(),
    String(
      date.getMonth() + 1
    ).padStart(2, "0"),
    String(
      new Date(
        date.getFullYear(),
        date.getMonth() + 1,
        0
      ).getDate()
    ).padStart(2, "0"),
  ].join("-");
}

function formatDateAR(value) {
  if (!value) return "-";

  const [year, month, day] =
    String(value)
      .slice(0, 10)
      .split("-");

  if (!year || !month || !day) {
    return String(value);
  }

  return `${day}/${month}/${year}`;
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

const ENTITY_SELECT = `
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
`;

const OPEN_CHECK_SELECT = `
  id,
  check_type,
  number,
  bank_id,
  amount,
  currency,
  status,
  due_date,
  bank:finance_banks(
    id,
    name
  )
`;

const DUE_INSTALLMENT_SELECT = `
  id,
  plan_id,
  installment_number,
  due_date,
  total_amount,
  paid_amount,
  status,
  plan:finance_payment_plans(
    id,
    plan_name,
    customer:finance_customers(
      id,
      full_name
    )
  )
`;

const DELIVERY_PLAN_SELECT = `
  id,
  plan_name,
  plan_type,
  status,
  total_amount,
  balance_amount,
  next_due_date,
  customer:finance_customers(
    id,
    full_name
  )
`;

const PENDING_MOVEMENT_SELECT = `
  id,
  entity_id,
  direction,
  settlement_status,
  due_date,
  concept,
  amount,
  currency,
  entity:finance_entities(
    id,
    name
  )
`;

export default function FinanceDashboard() {
  const { dealershipId } =
    useDealership();

  const [entities, setEntities] =
    useState([]);

  const [openChecks, setOpenChecks] =
    useState([]);

  const [
    settledChecksCount,
    setSettledChecksCount,
  ] = useState(0);

  const [
    dueInstallments,
    setDueInstallments,
  ] = useState([]);

  const [
    dueDeliveryPlans,
    setDueDeliveryPlans,
  ] = useState([]);

  const [
    pendingMovements,
    setPendingMovements,
  ] = useState([]);

  const [isLoading, setIsLoading] =
    useState(false);

  const loadDashboard = async () => {
    if (!dealershipId) return;

    const today =
      todayString();

    const alertUntil =
      addDaysToDateKey(
        today,
        DUE_ALERT_DAYS
      );

    try {
      setIsLoading(true);

      /*
       * Este Dashboard reemplaza el viejo loadAll().
       *
       * Sólo consulta:
       * - saldos de entidades,
       * - cheques todavía abiertos,
       * - count de cheques ya cerrados,
       * - cuotas próximas/vencidas,
       * - planes con entregas próximos/vencidos,
       * - movimientos pendientes próximos/vencidos.
       *
       * No trae proveedores, cuentas corrientes, clientes completos,
       * pagos históricos, logs ni movimientos ya liquidados.
       */
      const [
        entitiesRes,
        openChecksRes,
        settledChecksRes,
        installmentsRes,
        deliveryPlansRes,
        pendingMovementsRes,
      ] = await Promise.all([
        supabase
          .from("finance_entities")
          .select(ENTITY_SELECT)
          .eq(
            "dealership_id",
            dealershipId
          )
          .order("name", {
            ascending: true,
          }),

        supabase
          .from("finance_checks")
          .select(
            OPEN_CHECK_SELECT
          )
          .eq(
            "dealership_id",
            dealershipId
          )
          .not(
            "status",
            "in",
            '("cleared","paid","cancelled","rejected","endorsed")'
          )
          .order("due_date", {
            ascending: true,
          }),

        supabase
          .from("finance_checks")
          .select("id", {
            count: "exact",
            head: true,
          })
          .eq(
            "dealership_id",
            dealershipId
          )
          .in("status", [
            "cleared",
            "paid",
          ]),

        supabase
          .from(
            "finance_installments"
          )
          .select(
            DUE_INSTALLMENT_SELECT
          )
          .eq(
            "dealership_id",
            dealershipId
          )
          .neq(
            "status",
            "paid"
          )
          .lte(
            "due_date",
            alertUntil
          )
          .order("due_date", {
            ascending: true,
          }),

        supabase
          .from(
            "finance_payment_plans"
          )
          .select(
            DELIVERY_PLAN_SELECT
          )
          .eq(
            "dealership_id",
            dealershipId
          )
          .eq(
            "plan_type",
            "deliveries"
          )
          .eq(
            "status",
            "active"
          )
          .gt(
            "balance_amount",
            0
          )
          .lte(
            "next_due_date",
            alertUntil
          )
          .order(
            "next_due_date",
            {
              ascending: true,
            }
          ),

        supabase
          .from(
            "finance_movements"
          )
          .select(
            PENDING_MOVEMENT_SELECT
          )
          .eq(
            "dealership_id",
            dealershipId
          )
          .eq(
            "settlement_status",
            "pending"
          )
          .lte(
            "due_date",
            alertUntil
          )
          .order("due_date", {
            ascending: true,
          }),
      ]);

      if (entitiesRes.error) {
        throw entitiesRes.error;
      }

      if (openChecksRes.error) {
        throw openChecksRes.error;
      }

      if (settledChecksRes.error) {
        throw settledChecksRes.error;
      }

      if (installmentsRes.error) {
        throw installmentsRes.error;
      }

      if (deliveryPlansRes.error) {
        throw deliveryPlansRes.error;
      }

      if (pendingMovementsRes.error) {
        throw pendingMovementsRes.error;
      }

      setEntities(
        entitiesRes.data || []
      );

      setOpenChecks(
        openChecksRes.data || []
      );

      setSettledChecksCount(
        settledChecksRes.count || 0
      );

      setDueInstallments(
        installmentsRes.data || []
      );

      setDueDeliveryPlans(
        deliveryPlansRes.data || []
      );

      setPendingMovements(
        pendingMovementsRes.data ||
          []
      );
    } catch (error) {
      console.error(
        "Error cargando resumen de Tesorería:",
        error
      );

      toast.error(
        error.message ||
          "No se pudo cargar el resumen de Tesorería"
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!dealershipId) return;

    setEntities([]);
    setOpenChecks([]);
    setSettledChecksCount(0);
    setDueInstallments([]);
    setDueDeliveryPlans([]);
    setPendingMovements([]);

    loadDashboard();
  }, [dealershipId]);

  const arsTotal = useMemo(
    () =>
      entities
        .filter(
          (entity) =>
            entity.currency ===
            "ARS"
        )
        .reduce(
          (total, entity) =>
            total +
            Number(
              entity.current_balance ||
                0
            ),
          0
        ),
    [entities]
  );

  const usdTotal = useMemo(
    () =>
      entities
        .filter(
          (entity) =>
            entity.currency ===
            "USD"
        )
        .reduce(
          (total, entity) =>
            total +
            Number(
              entity.current_balance ||
                0
            ),
          0
        ),
    [entities]
  );

  const thirdPartyPortfolioChecks =
    useMemo(
      () =>
        openChecks.filter(
          (check) =>
            check.check_type ===
              "third_party" &&
            ![
              "delivered",
              "endorsed",
              "cleared",
              "paid",
              "cancelled",
              "rejected",
            ].includes(
              check.status
            )
        ),
      [openChecks]
    );

  const checks30DaysLimit =
    useMemo(
      () =>
        addDaysToDateKey(
          todayString(),
          30
        ),
      []
    );

  const checks60DaysLimit =
    useMemo(
      () =>
        addDaysToDateKey(
          todayString(),
          60
        ),
      []
    );

  const checksAvailableUntil30Days =
    useMemo(
      () =>
        thirdPartyPortfolioChecks.filter(
          (check) =>
            check.due_date &&
            check.due_date <=
              checks30DaysLimit
        ),
      [
        thirdPartyPortfolioChecks,
        checks30DaysLimit,
      ]
    );

  const checksAvailableUntil60Days =
    useMemo(
      () =>
        thirdPartyPortfolioChecks.filter(
          (check) =>
            check.due_date &&
            check.due_date <=
              checks60DaysLimit
        ),
      [
        thirdPartyPortfolioChecks,
        checks60DaysLimit,
      ]
    );

  const summarizeCheckMoney = (
    rows
  ) => ({
    ARS: rows
      .filter(
        (check) =>
          check.currency ===
          "ARS"
      )
      .reduce(
        (total, check) =>
          total +
          Number(
            check.amount || 0
          ),
        0
      ),

    USD: rows
      .filter(
        (check) =>
          check.currency ===
          "USD"
      )
      .reduce(
        (total, check) =>
          total +
          Number(
            check.amount || 0
          ),
        0
      ),
  });

  const checks30DaysMoney =
    useMemo(
      () =>
        summarizeCheckMoney(
          checksAvailableUntil30Days
        ),
      [
        checksAvailableUntil30Days,
      ]
    );

  const checks60DaysMoney =
    useMemo(
      () =>
        summarizeCheckMoney(
          checksAvailableUntil60Days
        ),
      [
        checksAvailableUntil60Days,
      ]
    );

  const totalPortfolioCheckMoney =
    useMemo(
      () =>
        summarizeCheckMoney(
          thirdPartyPortfolioChecks
        ),
      [thirdPartyPortfolioChecks]
    );

  const ownChecksToCover =
    useMemo(() => {
      const monthEnd =
        currentMonthEndKey();

      return openChecks.filter(
        (check) =>
          check.check_type ===
            "own" &&
          check.due_date &&
          check.due_date <=
            monthEnd &&
          ![
            "paid",
            "cancelled",
            "rejected",
          ].includes(
            check.status
          )
      );
    }, [openChecks]);

  const ownChecksToCoverPesosAmount =
    useMemo(
      () =>
        ownChecksToCover
          .filter(
            (check) =>
              check.currency ===
              "ARS"
          )
          .reduce(
            (total, check) =>
              total +
              Number(
                check.amount ||
                  0
              ),
            0
          ),
      [ownChecksToCover]
    );

  const ownChecksToCoverUsdAmount =
    useMemo(
      () =>
        ownChecksToCover
          .filter(
            (check) =>
              check.currency ===
              "USD"
          )
          .reduce(
            (total, check) =>
              total +
              Number(
                check.amount ||
                  0
              ),
            0
          ),
      [ownChecksToCover]
    );

  const dueChecks = useMemo(() => {
    const alertUntil =
      addDaysToDateKey(
        todayString(),
        DUE_ALERT_DAYS
      );

    return openChecks.filter(
      (check) =>
        check.due_date &&
        check.due_date <=
          alertUntil
    );
  }, [openChecks]);

  const hasAlerts =
    dueInstallments.length > 0 ||
    dueDeliveryPlans.length > 0 ||
    dueChecks.length > 0 ||
    pendingMovements.length > 0;

  return (
    <div className="fin-dashboardView">
      <CashShortageNotice dealershipId={dealershipId} />
      <PendingClosingsNotice dealershipId={dealershipId} />

      <div className="fin-v2-metrics">
        <div className="metric-card">
          <span>
            Saldo total pesos
          </span>

          <strong>
            {money(
              arsTotal,
              "ARS"
            )}
          </strong>
        </div>

        <div className="metric-card">
          <span>
            Saldo total dólares
          </span>

          <strong>
            {money(
              usdTotal,
              "USD"
            )}
          </strong>
        </div>

        <div className="metric-card fin-checkMetric">
          <span>
            Cheques disponibles hasta
            30 días
          </span>

          <strong>
            {money(
              checks30DaysMoney.ARS,
              "ARS"
            )}
          </strong>

          <small>
            {
              checksAvailableUntil30Days.length
            }{" "}
            cheque(s) ·{" "}
            {money(
              checks30DaysMoney.USD,
              "USD"
            )}
          </small>
        </div>

        <div className="metric-card fin-checkMetric">
          <span>
            Cheques disponibles hasta
            60 días
          </span>

          <strong>
            {money(
              checks60DaysMoney.ARS,
              "ARS"
            )}
          </strong>

          <small>
            {
              checksAvailableUntil60Days.length
            }{" "}
            cheque(s) ·{" "}
            {money(
              checks60DaysMoney.USD,
              "USD"
            )}
          </small>
        </div>

        <div className="metric-card fin-checkMetric">
          <span>
            Total disponible en
            cheques
          </span>

          <strong>
            {money(
              totalPortfolioCheckMoney.ARS,
              "ARS"
            )}
          </strong>

          <small>
            {
              thirdPartyPortfolioChecks.length
            }{" "}
            cheque(s) en cartera ·{" "}
            {money(
              totalPortfolioCheckMoney.USD,
              "USD"
            )}
          </small>
        </div>

        <div className="metric-card alert">
          <span>
            Cuotas próximas /
            vencidas
          </span>

          <strong>
            {
              dueInstallments.length
            }
          </strong>
        </div>

        <div className="metric-card alert">
          <span>
            Cheques propios a cubrir
            hasta fin de mes · pesos
          </span>

          <strong>
            {money(
              ownChecksToCoverPesosAmount,
              "ARS"
            )}
          </strong>
        </div>

        <div className="metric-card alert">
          <span>
            Cheques propios a cubrir
            hasta fin de mes · USD
          </span>

          <strong>
            {money(
              ownChecksToCoverUsdAmount,
              "USD"
            )}
          </strong>
        </div>

        <div className="metric-card alert">
          <span>
            Movimientos pendientes
          </span>

          <strong>
            {
              pendingMovements.length
            }
          </strong>
        </div>
      </div>

      <SaleCreditsPanel
        dealershipId={dealershipId}
        entities={entities}
        onChanged={loadDashboard}
      />

      <div className="fin-grid two">
        <div className="fin-panel">
          <SectionTitle
            icon={Bell}
            title="Alertas"
            description={`Elementos vencidos o con vencimiento dentro de los próximos ${DUE_ALERT_DAYS} días.`}
          />

          <div className="fin-cardList">
            {isLoading && (
              <p className="fin-empty">
                Cargando alertas...
              </p>
            )}

            {!isLoading &&
              !hasAlerts && (
                <p className="fin-empty">
                  No hay alertas
                  pendientes por el
                  momento.
                </p>
              )}

            {!isLoading &&
              dueInstallments.map(
                (installment) => (
                  <div
                    key={
                      installment.id
                    }
                    className="fin-itemCard warn"
                  >
                    <div>
                      <strong>
                        {installment
                          .plan
                          ?.plan_name ||
                          "Plan"}
                      </strong>

                      <p>
                        Cuota #
                        {
                          installment.installment_number
                        }{" "}
                        · vencimiento{" "}
                        {formatDateAR(
                          installment.due_date
                        )}
                      </p>
                    </div>

                    <div className="fin-amount">
                      {money(
                        Number(
                          installment.total_amount ||
                            0
                        ) -
                          Number(
                            installment.paid_amount ||
                              0
                          )
                      )}
                    </div>
                  </div>
                )
              )}

            {!isLoading &&
              dueDeliveryPlans.map(
                (plan) => (
                  <div
                    key={plan.id}
                    className="fin-itemCard warn"
                  >
                    <div>
                      <strong>
                        {plan.plan_name ||
                          "Plan con entregas"}
                      </strong>

                      <p>
                        {plan.customer
                          ?.full_name ||
                          "Cliente"}{" "}
                        · vencimiento{" "}
                        {formatDateAR(
                          plan.next_due_date
                        )}{" "}
                        · saldo pendiente{" "}
                        {money(
                          plan.balance_amount ||
                            plan.total_amount
                        )}
                      </p>
                    </div>

                    <div className="fin-amount">
                      {money(
                        plan.balance_amount ||
                          plan.total_amount
                      )}
                    </div>
                  </div>
                )
              )}

            {!isLoading &&
              dueChecks.map(
                (check) => (
                  <div
                    key={check.id}
                    className="fin-itemCard warn"
                  >
                    <div>
                      <strong>
                        Cheque{" "}
                        {check.number}
                      </strong>

                      <p>
                        {check.check_type ===
                        "own"
                          ? "Propio a cubrir"
                          : "Tercero a cobrar"}{" "}
                        ·{" "}
                        {check.bank
                          ?.name ||
                          "Sin banco"}{" "}
                        · vence{" "}
                        {formatDateAR(
                          check.due_date
                        )}{" "}
                        ·{" "}
                        {getCheckStatusLabel(
                          check.status
                        )}
                      </p>
                    </div>

                    <div className="fin-amount">
                      {money(
                        check.amount,
                        check.currency
                      )}
                    </div>
                  </div>
                )
              )}

            {!isLoading &&
              settledChecksCount >
                0 && (
                <div className="fin-itemCard warn">
                  <div>
                    <strong>
                      Cheques cobrados /
                      pagados acumulados
                    </strong>

                    <p>
                      Hay{" "}
                      {
                        settledChecksCount
                      }{" "}
                      cheque(s) ya
                      cobrados o pagados.
                      La limpieza
                      automática se
                      encarga de los
                      registros antiguos.
                    </p>
                  </div>

                  <div className="fin-amount">
                    {
                      settledChecksCount
                    }
                  </div>
                </div>
              )}

            {!isLoading &&
              pendingMovements.map(
                (movement) => (
                  <div
                    key={movement.id}
                    className="fin-itemCard warn"
                  >
                    <div>
                      <strong>
                        {movement.direction ===
                        "in"
                          ? "Pendiente de cobro"
                          : "Pendiente de pago"}
                      </strong>

                      <p>
                        {movement.concept} ·{" "}
                        {movement.entity
                          ?.name ||
                          "-"}{" "}
                        · vence{" "}
                        {formatDateAR(
                          movement.due_date
                        )}
                      </p>
                    </div>

                    <div className="fin-amount">
                      {money(
                        movement.amount,
                        movement.currency
                      )}
                    </div>
                  </div>
                )
              )}
          </div>
        </div>

        <div className="fin-panel">
          <SectionTitle
            icon={Landmark}
            title="Entidades financieras"
            description="Bancos, cuentas y cajas con saldo actualizado por movimientos posteados."
          />

          <div className="fin-cardList">
            {isLoading && (
              <p className="fin-empty">
                Cargando entidades...
              </p>
            )}

            {!isLoading &&
              entities.length ===
                0 && (
                <p className="fin-empty">
                  No hay cajas o cuentas
                  creadas.
                </p>
              )}

            {!isLoading &&
              entities.map(
                (entity) => (
                  <div
                    key={
                      entity.id
                    }
                    className="fin-itemCard"
                  >
                    <div>
                      <strong>
                        {entity.name}
                      </strong>

                      <p>
                        {entity.entity_type ===
                        "cash_box"
                          ? "Caja física / operativa"
                          : "Cuenta bancaria"}

                        {entity.bank?.name
                          ? ` · ${entity.bank.name}`
                          : ""}
                      </p>
                    </div>

                    <div
                      className={`fin-amount ${
                        Number(
                          entity.current_balance ||
                            0
                        ) < 0
                          ? "fin-negativeAmount"
                          : ""
                      }`}
                    >
                      {money(
                        entity.current_balance,
                        entity.currency
                      )}
                    </div>
                  </div>
                )
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
