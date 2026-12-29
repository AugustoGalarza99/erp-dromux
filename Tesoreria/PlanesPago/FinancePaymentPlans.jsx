import { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeDollarSign,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";
import {
  EMPTY_CUSTOMER,
  EMPTY_PLAN,
  addMonths,
  getInstallmentStatusLabel,
  money,
  statusTone,
  getCheckStatusLabel,
} from "../financeHelpers";
import PlanCheckPaymentModal from "./PlanCheckPaymentModal";

const PLANS_LIST_LIMIT = 40;
const CHECK_PENDING = ["pending", "in_portfolio", "to_deposit", "deposited"];

function todayString() {
  const date = new Date();
  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - offset * 60 * 1000);
  return localDate.toISOString().slice(0, 10);
}

function formatDateAR(value) {
  if (!value) return "-";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  if (!year || !month || !day) return String(value);
  return `${day}/${month}/${year}`;
}

function currencyLabel(currency) {
  if (currency === "ARS") return "Pesos";
  if (currency === "USD") return "Dólares";
  return currency || "-";
}

function sanitizeSupabaseSearch(value) {
  return String(value || "")
    .trim()
    .replace(/[%,()]/g, " ")
    .replace(/\s+/g, " ");
}

function SectionTitle({ icon: Icon, title, description }) {
  return (
    <div className="fin-sectionTitle">
      <div className="fin-sectionIcon">
        <Icon size={18} />
      </div>
      <div>
        <h3>{title}</h3>
        {description && <p>{description}</p>}
      </div>
    </div>
  );
}

function InstallmentRow({ installment, currency = "ARS", checks = [], entities, onNeedEntities, onPay, onPayCheck, onEdit }) {
  const [entityId, setEntityId] = useState("");

  return (
    <tr>
      <td>{installment.installment_number}</td>
      <td>{formatDateAR(installment.due_date)}</td>
      <td>
        <div className="fin-installmentAmountCell">
          <strong>{money(installment.total_amount, currency)}</strong>
          {installment.custom_amount && (
            <span className="fin-customAmountBadge">Personalizada</span>
          )}
        </div>
      </td>
      <td>
        <span className={`status-badge ${statusTone(installment.status)}`}>
          {getInstallmentStatusLabel(installment.status)}
        </span>
        {checks.length > 0 && (
          <div className="fin-helpText">
            {checks.some((row) => row.check?.status === "rejected")
              ? "Cheque rechazado (ver Cuentas corrientes)"
              : checks.some((row) => CHECK_PENDING.includes(row.check?.status))
                ? "Con cheque · por cobrar"
                : "Con cheque"}
          </div>
        )}
      </td>
      <td>
        {installment.status !== "paid" ? (
          <select
            value={entityId}
            onFocus={onNeedEntities}
            onChange={(e) => setEntityId(e.target.value)}
          >
            <option value="">Seleccionar caja / cuenta</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.name} · {currencyLabel(entity.currency)} · {money(entity.current_balance, entity.currency)}
              </option>
            ))}
          </select>
        ) : (
          <span className="fin-paidInline">
            {checks.some((row) => CHECK_PENDING.includes(row.check?.status)) ? "Cheque por cobrar" : "Cobrada"}
          </span>
        )}
      </td>
      <td>
        {installment.status !== "paid" && (
          <div className="inline-actions inline-actions-wrap">
            <button
              type="button"
              className="mini-btn fin-btn-light"
              onClick={() => onEdit(installment)}
            >
              Editar monto
            </button>
            <button
              type="button"
              className="mini-btn"
              onClick={() => {
                if (!entityId) {
                  toast.warning("Seleccioná primero la caja o cuenta donde ingresó el dinero");
                  return;
                }

                onPay(installment, entityId);
              }}
            >
              Cobrar cuota
            </button>
            {currency === "ARS" && (
              <button type="button" className="mini-btn fin-btn-light" onClick={() => onPayCheck(installment)}>
                Cobrar con cheque
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}

function PlanChecksTable({ payments, onVoid }) {
  const byCheck = new Map();
  payments.filter((payment) => payment.check_number).forEach((payment) => {
    const key = payment.check_id || `${payment.check_number}-${payment.payment_date}`;
    const current = byCheck.get(key) || { ...payment, total: 0 };
    current.total += Number(payment.amount || 0);
    byCheck.set(key, current);
  });
  if (!byCheck.size) return null;

  return (
    <div className="fin-tableWrap">
      <table>
        <thead><tr><th>Cheque</th><th>Recibido</th><th>Importe</th><th>Vence</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          {[...byCheck.values()].map((row) => (
            <tr key={row.id}>
              <td>N° {row.check_number}</td>
              <td>{formatDateAR(row.payment_date)}</td>
              <td>{money(row.total)}</td>
              <td>{formatDateAR(row.check?.due_date)}</td>
              <td>{row.voided_at ? "Cobro anulado" : row.check ? getCheckStatusLabel(row.check.status) : "Ya no está en Cheques"}</td>
              <td>
                {!row.voided_at && ["pending", "in_portfolio", "to_deposit"].includes(row.check?.status) && (
                  <button type="button" className="mini-btn fin-btn-light" onClick={() => onVoid(row)}>Anular cobro</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PLAN_LIST_SELECT = `
  id,
  dealership_id,
  customer_id,
  related_sale_id,
  vehicle_id,
  plan_name,
  plan_type,
  currency,
  financed_amount,
  interest_percent,
  installments_count,
  first_due_date,
  next_due_date,
  frequency,
  total_amount,
  installment_amount,
  paid_amount,
  balance_amount,
  status,
  notes,
  created_at,
  updated_at,
  customer:finance_customers(id, full_name)
`;

const INSTALLMENT_SUMMARY_SELECT = `
  id,
  plan_id,
  due_date,
  total_amount,
  paid_amount,
  status
`;

const INSTALLMENT_DETAIL_SELECT = `
  id,
  dealership_id,
  plan_id,
  installment_number,
  due_date,
  principal_amount,
  interest_amount,
  total_amount,
  paid_amount,
  status,
  paid_date,
  custom_amount,
  notes,
  created_at,
  updated_at
`;

const PLAN_PAYMENT_SELECT = `
  id,
  dealership_id,
  plan_id,
  entity_id,
  amount,
  payment_date,
  notes,
  movement_id,
  created_by,
  created_by_name,
  created_at,
  installment_id,
  check_id,
  check_number,
  voided_at,
  entity:finance_entities(id, name, currency),
  check:finance_checks(id, number, amount, due_date, status)
`;

export default function FinancePaymentPlans() {
  const { dealershipId } = useDealership();
  const { user, profile } = useAuth();

  const [plans, setPlans] = useState([]);
  const [summaryInstallments, setSummaryInstallments] = useState([]);
  const [installmentsByPlan, setInstallmentsByPlan] = useState({});
  const [paymentsByPlan, setPaymentsByPlan] = useState({});
  const [entities, setEntities] = useState([]);

  const [customerSearch, setCustomerSearch] = useState("");
  const [isSearchingPlans, setIsSearchingPlans] = useState(false);
  const [openPlanId, setOpenPlanId] = useState(null);

  const [customerForm, setCustomerForm] = useState(EMPTY_CUSTOMER);
  const [planForm, setPlanForm] = useState({ ...EMPTY_PLAN, currency: "ARS" });
  const [planCustomerSearch, setPlanCustomerSearch] = useState("");
  const [isPlanCustomerSearchOpen, setIsPlanCustomerSearchOpen] = useState(false);
  const [planCustomerResults, setPlanCustomerResults] = useState([]);
  const [isSearchingPlanCustomers, setIsSearchingPlanCustomers] = useState(false);
  const [selectedPlanCustomer, setSelectedPlanCustomer] = useState(null);
  const planCustomerSearchRef = useRef(null);

  const [editingInstallment, setEditingInstallment] = useState(null);
  const [installmentPayment, setInstallmentPayment] = useState(null);
  const [paymentParts, setPaymentParts] = useState([]);
  const [changeEntityId, setChangeEntityId] = useState("");
  const [changeRate, setChangeRate] = useState("");
  const [checkPayment, setCheckPayment] = useState(null);
  const [pendingCheckPlans, setPendingCheckPlans] = useState(new Set());
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [deliveryPaymentModal, setDeliveryPaymentModal] = useState({
    open: false,
    plan: null,
    entity_id: "",
    amount: "",
    payment_date: todayString(),
    next_due_date: "",
    notes: "",
    loading: false,
  });

  const entitiesLoadedRef = useRef(false);
  const loadedInstallmentsRef = useRef(new Set());
  const loadedPaymentsRef = useRef(new Set());

  const loadSummaryInstallments = async (planRows) => {
    const planIds = (planRows || [])
      .filter((plan) => plan.plan_type !== "deliveries")
      .map((plan) => plan.id);

    if (!planIds.length) {
      setSummaryInstallments([]);
      return [];
    }

    const { data, error } = await supabase
      .from("finance_installments")
      .select(INSTALLMENT_SUMMARY_SELECT)
      .eq("dealership_id", dealershipId)
      .in("plan_id", planIds)
      .order("due_date", { ascending: true });

    if (error) throw error;

    const rows = data || [];
    setSummaryInstallments(rows);
    return rows;
  };

  // Planes que todavía tienen cheques sin cobrar: no se recomienda eliminarlos
  const loadPendingChecks = async (planRows) => {
    const planIds = (planRows || []).map((plan) => plan.id);
    if (!planIds.length) return setPendingCheckPlans(new Set());

    const { data, error } = await supabase
      .from("finance_plan_payments")
      .select("plan_id, check:finance_checks!inner(status)")
      .eq("dealership_id", dealershipId)
      .in("plan_id", planIds)
      .is("voided_at", null)
      .in("check.status", CHECK_PENDING);

    if (error) return console.error("Error revisando cheques de planes:", error);
    setPendingCheckPlans(new Set((data || []).map((row) => row.plan_id)));
  };

  const loadPlans = async (rawSearch = "") => {
    if (!dealershipId) return [];

    const search = sanitizeSupabaseSearch(rawSearch);

    try {
      setIsSearchingPlans(true);
      let customerIds = [];

      if (search) {
        const { data: customers, error: customerError } = await supabase
          .from("finance_customers")
          .select("id")
          .eq("dealership_id", dealershipId)
          .ilike("full_name", `%${search}%`)
          .limit(50);

        if (customerError) throw customerError;
        customerIds = (customers || []).map((customer) => customer.id);
      }

      let query = supabase
        .from("finance_payment_plans")
        .select(PLAN_LIST_SELECT)
        .eq("dealership_id", dealershipId)
        .order("created_at", { ascending: false })
        .limit(PLANS_LIST_LIMIT);

      if (search) {
        const filters = [`plan_name.ilike.%${search}%`];
        customerIds.forEach((id) => filters.push(`customer_id.eq.${id}`));
        query = query.or(filters.join(","));
      }

      const { data, error } = await query;
      if (error) throw error;

      const rows = data || [];
      setPlans(rows);
      await loadSummaryInstallments(rows);
      await loadPendingChecks(rows);
      return rows;
    } catch (error) {
      console.error("Error cargando planes:", error);
      toast.error(error.message || "Error cargando planes y cuotas");
      return [];
    } finally {
      setIsSearchingPlans(false);
    }
  };

  const loadPlanInstallments = async (planId, { force = false } = {}) => {
    if (!dealershipId || !planId) return [];
    if (!force && loadedInstallmentsRef.current.has(planId)) {
      return installmentsByPlan[planId] || [];
    }

    try {
      const { data, error } = await supabase
        .from("finance_installments")
        .select(INSTALLMENT_DETAIL_SELECT)
        .eq("dealership_id", dealershipId)
        .eq("plan_id", planId)
        .order("due_date", { ascending: true });

      if (error) throw error;
      const rows = data || [];

      setInstallmentsByPlan((prev) => ({ ...prev, [planId]: rows }));
      loadedInstallmentsRef.current.add(planId);
      return rows;
    } catch (error) {
      console.error("Error cargando cuotas:", error);
      toast.error(error.message || "No se pudieron cargar las cuotas");
      return [];
    }
  };

  const loadPlanPayments = async (planId, { force = false } = {}) => {
    if (!dealershipId || !planId) return [];
    if (!force && loadedPaymentsRef.current.has(planId)) {
      return paymentsByPlan[planId] || [];
    }

    try {
      const { data, error } = await supabase
        .from("finance_plan_payments")
        .select(PLAN_PAYMENT_SELECT)
        .eq("dealership_id", dealershipId)
        .eq("plan_id", planId)
        .order("payment_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;
      const rows = data || [];

      setPaymentsByPlan((prev) => ({ ...prev, [planId]: rows }));
      loadedPaymentsRef.current.add(planId);
      return rows;
    } catch (error) {
      console.error("Error cargando entregas del plan:", error);
      toast.error(error.message || "No se pudieron cargar las entregas del plan");
      return [];
    }
  };

  const loadEntities = async ({ force = false } = {}) => {
    if (!dealershipId) return [];
    if (!force && entitiesLoadedRef.current) return entities;

    try {
      const { data, error } = await supabase
        .from("finance_entities")
        .select("id, name, currency, current_balance, entity_type")
        .eq("dealership_id", dealershipId)
        .order("name", { ascending: true });

      if (error) throw error;
      const rows = data || [];
      setEntities(rows);
      entitiesLoadedRef.current = true;
      return rows;
    } catch (error) {
      console.error("Error cargando cajas y cuentas:", error);
      toast.error(error.message || "No se pudieron cargar las cajas y cuentas");
      return [];
    }
  };

  const searchPlanCustomers = async (rawSearch = "") => {
    if (!dealershipId) return;
    const search = sanitizeSupabaseSearch(rawSearch);

    try {
      setIsSearchingPlanCustomers(true);

      let query = supabase
        .from("finance_customers")
        .select("id, full_name, document_number, phone, email")
        .eq("dealership_id", dealershipId)
        .order("full_name", { ascending: true })
        .limit(search ? 10 : 8);

      if (search) {
        query = query.or(
          [
            `full_name.ilike.%${search}%`,
            `document_number.ilike.%${search}%`,
            `phone.ilike.%${search}%`,
            `email.ilike.%${search}%`,
          ].join(",")
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      setPlanCustomerResults(data || []);
    } catch (error) {
      console.error("Error buscando clientes:", error);
      toast.error(error.message || "No se pudieron buscar los clientes");
    } finally {
      setIsSearchingPlanCustomers(false);
    }
  };

  useEffect(() => {
    if (!dealershipId) return;

    loadedInstallmentsRef.current = new Set();
    loadedPaymentsRef.current = new Set();
    entitiesLoadedRef.current = false;

    setPlans([]);
    setSummaryInstallments([]);
    setInstallmentsByPlan({});
    setPaymentsByPlan({});
    setEntities([]);
    setCustomerSearch("");
    setOpenPlanId(null);
    setCustomerForm(EMPTY_CUSTOMER);
    setPlanForm({ ...EMPTY_PLAN, currency: "ARS" });
    setPlanCustomerSearch("");
    setPlanCustomerResults([]);
    setSelectedPlanCustomer(null);

    loadPlans("");
  }, [dealershipId]);

  useEffect(() => {
    const handleOutside = (event) => {
      if (
        planCustomerSearchRef.current &&
        !planCustomerSearchRef.current.contains(event.target)
      ) {
        setIsPlanCustomerSearchOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    if (!isPlanCustomerSearchOpen) return;

    const timeoutId = window.setTimeout(
      () => searchPlanCustomers(planCustomerSearch),
      250
    );

    return () => window.clearTimeout(timeoutId);
  }, [planCustomerSearch, isPlanCustomerSearchOpen, dealershipId]);

  const handleTogglePlan = async (plan) => {
    if (openPlanId === plan.id) {
      setOpenPlanId(null);
      return;
    }

    setOpenPlanId(plan.id);

    if (plan.plan_type === "deliveries") {
      await loadPlanPayments(plan.id);
    } else {
      await Promise.all([loadPlanInstallments(plan.id), loadPlanPayments(plan.id)]);
    }
  };

  const reloadPlan = (plan) =>
    Promise.all([
      loadPlans(customerSearch),
      loadPlanPayments(plan.id, { force: true }),
      plan.plan_type === "deliveries" ? Promise.resolve() : loadPlanInstallments(plan.id, { force: true }),
    ]);

  const openCheckPayment = async (plan, installmentId = null) => {
    const rows = plan.plan_type === "deliveries" ? [] : await loadPlanInstallments(plan.id, { force: true });
    setCheckPayment({ plan, installments: rows, fromInstallmentId: installmentId });
  };

  const voidCheckPayment = (plan, payment) => {
    toast("¿Anular el cobro con cheque?", {
      description: `El cheque ${payment.check_number || ""} queda anulado y las cuotas recuperan su saldo. Usalo solo si lo cargaste por error.`,
      action: {
        label: "Anular",
        onClick: async () => {
          const { error } = await supabase.rpc("finance_void_plan_check_v1", {
            p_check_id: payment.check_id,
            p_reason: "Cargado por error",
          });
          if (error) return toast.error(error.message || "No se pudo anular el cobro");
          toast.success("Cobro anulado");
          await reloadPlan(plan);
        },
      },
      cancel: { label: "Cancelar" },
    });
  };

  const createCustomer = async (event) => {
    event.preventDefault();

    if (!customerForm.full_name.trim()) {
      toast.warning("Ingresá el nombre del cliente");
      return;
    }

    try {
      const { data, error } = await supabase
        .from("finance_customers")
        .insert({
          dealership_id: dealershipId,
          full_name: customerForm.full_name.trim(),
          document_number: customerForm.document_number?.trim() || null,
          phone: customerForm.phone?.trim() || null,
          email: customerForm.email?.trim() || null,
          address: customerForm.address?.trim() || null,
          notes: customerForm.notes?.trim() || null,
        })
        .select("id, full_name, document_number, phone, email")
        .single();

      if (error) throw error;

      toast.success("Cliente financiero creado");
      setCustomerForm(EMPTY_CUSTOMER);

      if (data) {
        setPlanCustomerResults((prev) => [
          data,
          ...prev.filter((customer) => customer.id !== data.id),
        ]);
        setSelectedPlanCustomer(data);
        setPlanForm((prev) => ({ ...prev, customer_id: data.id }));
        setPlanCustomerSearch(data.full_name);
      }
    } catch (error) {
      console.error("Error creando cliente financiero:", error);
      toast.error(error.message || "Error creando cliente financiero");
    }
  };

  const createPlan = async (event) => {
    event.preventDefault();

    if (!planForm.customer_id || !planForm.financed_amount || !planForm.first_due_date) {
      toast.warning("Completá cliente, monto y fecha de vencimiento");
      return;
    }

    const selectedPlanType = planForm.plan_type || "installments";

    if (selectedPlanType === "installments" && !planForm.installments_count) {
      toast.warning("Completá la cantidad de cuotas");
      return;
    }

    try {
      const financed = Number(planForm.financed_amount);
      const interestPercent = Number(planForm.interest_percent || 0);
      const totalAmount = Number(
        (financed + (financed * interestPercent) / 100).toFixed(2)
      );
      const isDeliveryPlan = selectedPlanType === "deliveries";
      const count = isDeliveryPlan ? 1 : Number(planForm.installments_count);
      const installmentAmount = isDeliveryPlan
        ? totalAmount
        : Number((totalAmount / count).toFixed(2));

      const { data: insertedPlan, error: planError } = await supabase
        .from("finance_payment_plans")
        .insert({
          dealership_id: dealershipId,
          customer_id: planForm.customer_id,
          plan_name:
            planForm.plan_name?.trim() ||
            (isDeliveryPlan ? "Plan con entregas" : "Financiación propia"),
          plan_type: selectedPlanType,
          currency: selectedPlanType === "deliveries" ? "ARS" : (planForm.currency || "ARS"),
          financed_amount: financed,
          interest_percent: interestPercent,
          installments_count: count,
          first_due_date: planForm.first_due_date,
          next_due_date: planForm.next_due_date || planForm.first_due_date,
          frequency: "monthly",
          total_amount: totalAmount,
          installment_amount: installmentAmount,
          paid_amount: 0,
          balance_amount: totalAmount,
          status: "active",
          notes: planForm.notes?.trim() || null,
        })
        .select()
        .single();

      if (planError || !insertedPlan) {
        throw planError || new Error("No se pudo crear el plan");
      }

      if (!isDeliveryPlan) {
        const installmentsPayload = Array.from({ length: count }).map((_, index) => ({
          dealership_id: dealershipId,
          plan_id: insertedPlan.id,
          installment_number: index + 1,
          due_date: addMonths(planForm.first_due_date, index),
          principal_amount: Number((financed / count).toFixed(2)),
          interest_amount: Number(
            (((financed * interestPercent) / 100) / count).toFixed(2)
          ),
          total_amount: installmentAmount,
          paid_amount: 0,
          status: "pending",
        }));

        const { error: installmentsError } = await supabase
          .from("finance_installments")
          .insert(installmentsPayload);

        if (installmentsError) throw installmentsError;
      }

      toast.success(isDeliveryPlan ? "Plan con entregas creado" : "Plan y cuotas creados");

      setPlanForm({ ...EMPTY_PLAN, currency: "ARS" });
      setPlanCustomerSearch("");
      setSelectedPlanCustomer(null);
      setIsPlanCustomerSearchOpen(false);

      await loadPlans(customerSearch);
    } catch (error) {
      console.error("Error creando plan:", error);
      toast.error(error.message || "Error creando plan");
    }
  };

  const updateInstallmentAmount = async () => {
    if (!editingInstallment?.id) return;

    const nextAmount = Number(editingInstallment.total_amount || 0);

    if (nextAmount <= 0) {
      toast.warning("Ingresá un monto válido");
      return;
    }

    try {
      const { error } = await supabase
        .from("finance_installments")
        .update({
          total_amount: nextAmount,
          principal_amount: nextAmount,
          custom_amount: true,
        })
        .eq("id", editingInstallment.id)
        .eq("dealership_id", dealershipId);

      if (error) throw error;

      const planId = editingInstallment.plan_id;
      toast.success("Monto de cuota actualizado");
      setEditingInstallment(null);

      await Promise.all([
        loadPlans(customerSearch),
        loadPlanInstallments(planId, { force: true }),
      ]);
    } catch (error) {
      console.error("Error editando cuota:", error);
      toast.error(error.message || "Error editando cuota");
    }
  };

  const openDeliveryPayment = async (plan) => {
    await loadEntities();

    setDeliveryPaymentModal({
      open: true,
      plan,
      entity_id: "",
      amount: "",
      payment_date: todayString(),
      next_due_date: plan.next_due_date || "",
      notes: "",
      loading: false,
    });
  };

  const closeDeliveryPayment = () => {
    if (deliveryPaymentModal.loading) return;

    setDeliveryPaymentModal({
      open: false,
      plan: null,
      entity_id: "",
      amount: "",
      payment_date: todayString(),
      next_due_date: "",
      notes: "",
      loading: false,
    });
  };

  const confirmDeliveryPayment = async () => {
    const plan = deliveryPaymentModal.plan;
    const amount = Number(deliveryPaymentModal.amount || 0);

    if (!plan) return;

    if (!deliveryPaymentModal.entity_id) {
      toast.warning("Seleccioná caja o cuenta donde ingresó el dinero");
      return;
    }

    if (amount <= 0) {
      toast.warning("Ingresá un monto válido");
      return;
    }

    if (amount > Number(plan.balance_amount ?? plan.total_amount ?? 0)) {
      toast.warning("La entrega no puede superar el saldo pendiente del plan");
      return;
    }

    setDeliveryPaymentModal((prev) => ({ ...prev, loading: true }));

    try {
      const newPaidAmount = Number(plan.paid_amount || 0) + amount;
      const newBalance = Math.max(Number(plan.total_amount || 0) - newPaidAmount, 0);
      const nextStatus = newBalance <= 0 ? "completed" : "active";

      const { data: movement, error: movementError } = await supabase
        .from("finance_movements")
        .insert({
          dealership_id: dealershipId,
          entity_id: deliveryPaymentModal.entity_id,
          movement_type: "income",
          direction: "in",
          status: "posted",
          settlement_status: "settled",
          settlement_label: "cobro",
          affects_balance: true,
          settled_at: deliveryPaymentModal.payment_date,
          concept: `Entrega plan: ${plan.plan_name}`,
          category: "plan con entregas",
          amount,
          currency: "ARS",
          movement_date: deliveryPaymentModal.payment_date,
          counterpart_name: plan.customer?.full_name || null,
          counterpart_type: "cliente",
          reference: plan.id,
          source_module: "payment_plans",
          source_table: "finance_payment_plans",
          source_id: plan.id,
          created_by: user?.id || null,
          created_by_name: profile?.name || user?.email || "Usuario",
        })
        .select("id")
        .single();

      if (movementError) throw movementError;

      const { error: paymentError } = await supabase
        .from("finance_plan_payments")
        .insert({
          dealership_id: dealershipId,
          plan_id: plan.id,
          entity_id: deliveryPaymentModal.entity_id,
          amount,
          payment_date: deliveryPaymentModal.payment_date,
          notes: deliveryPaymentModal.notes?.trim() || null,
          movement_id: movement?.id || null,
          created_by: user?.id || null,
          created_by_name: profile?.name || user?.email || "Usuario",
        });

      if (paymentError) throw paymentError;

      const { error: planError } = await supabase
        .from("finance_payment_plans")
        .update({
          paid_amount: newPaidAmount,
          balance_amount: newBalance,
          next_due_date:
            deliveryPaymentModal.next_due_date || plan.next_due_date,
          status: nextStatus,
        })
        .eq("id", plan.id)
        .eq("dealership_id", dealershipId);

      if (planError) throw planError;

      toast.success("Entrega registrada correctamente");
      closeDeliveryPayment();

      await Promise.all([
        loadPlans(customerSearch),
        loadPlanPayments(plan.id, { force: true }),
        entitiesLoadedRef.current
          ? loadEntities({ force: true })
          : Promise.resolve(),
      ]);
    } catch (error) {
      console.error("Error registrando entrega:", error);
      toast.error(error.message || "Error registrando entrega");
      setDeliveryPaymentModal((prev) => ({ ...prev, loading: false }));
    }
  };

  const deletePlan = (plan) => {
    toast("¿Eliminar plan de pago?", {
      description: `Se eliminará "${plan.plan_name}" y todas sus cuotas. Esta acción no se puede deshacer.${pendingCheckPlans.has(plan.id) ? " OJO: tiene cheques sin cobrar. Si lo eliminás, se pierde la relación con el plan." : ""}`,
      action: {
        label: "Eliminar",
        onClick: async () => {
          try {
            const { error: installmentsError } = await supabase
              .from("finance_installments")
              .delete()
              .eq("plan_id", plan.id)
              .eq("dealership_id", dealershipId);

            if (installmentsError) throw installmentsError;

            const { error: planError } = await supabase
              .from("finance_payment_plans")
              .delete()
              .eq("id", plan.id)
              .eq("dealership_id", dealershipId);

            if (planError) throw planError;

            if (openPlanId === plan.id) setOpenPlanId(null);
            loadedInstallmentsRef.current.delete(plan.id);
            loadedPaymentsRef.current.delete(plan.id);

            setInstallmentsByPlan((prev) => {
              const next = { ...prev };
              delete next[plan.id];
              return next;
            });

            setPaymentsByPlan((prev) => {
              const next = { ...prev };
              delete next[plan.id];
              return next;
            });

            toast.success("Plan de pago eliminado");
            await loadPlans(customerSearch);
          } catch (error) {
            console.error("Error eliminando plan:", error);
            toast.error(error.message || "Error eliminando plan");
          }
        },
      },
      cancel: { label: "Cancelar" },
    });
  };

  const markInstallmentPaid = (installment, entityId) => {
    const entity = entities.find((item) => item.id === entityId);
    if (!entity) return toast.warning("Seleccioná una caja o cuenta válida");
    const plan = plans.find((item) => item.id === installment.plan_id);
    setInstallmentPayment({ installment, currency: plan?.currency || "ARS" });
    setPaymentParts([{ entity_id: entity.id, amount: "", rate: entity.currency === (plan?.currency || "ARS") ? "1" : "" }]);
    setChangeEntityId("");
    setChangeRate("");
  };

  const updatePaymentPart = (index, patch) => setPaymentParts((prev) =>
    prev.map((part, i) => i === index ? { ...part, ...patch } : part));

  const paymentCurrency = installmentPayment?.currency || "ARS";
  const paymentGross = paymentParts.reduce((total, part) => {
    const entity = entities.find((item) => item.id === part.entity_id);
    const amount = Number(part.amount);
    const rate = Number(part.rate);
    if (!entity || !Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0) return total;
    const converted = entity.currency === paymentCurrency ? amount
      : paymentCurrency === "ARS" ? amount * rate : amount / rate;
    return total + converted;
  }, 0);
  const paymentDue = installmentPayment
    ? Math.max(0, Number(installmentPayment.installment.total_amount) - Number(installmentPayment.installment.paid_amount || 0)) : 0;
  const paymentExcess = Math.max(0, paymentGross - paymentDue);
  const paymentChange = paymentCurrency === "ARS" ? paymentExcess
    : Math.round(paymentExcess * Number(changeRate || 0) * 100) / 100;
  const paymentApplied = Math.min(paymentDue, Math.round(paymentGross * 100) / 100);

  const confirmInstallmentPayment = async () => {
    if (!installmentPayment || paymentSaving) return;
    if (!paymentParts.length || paymentParts.some((part) => {
      const entity = entities.find((item) => item.id === part.entity_id);
      const amount = Number(part.amount);
      const rate = Number(part.rate);
      return !entity || !Number.isFinite(amount) || amount <= 0 || Math.abs(Math.round(amount * 100) - amount * 100) > 0.000001
        || !Number.isFinite(rate) || rate <= 0 || (entity.currency === paymentCurrency && rate !== 1);
    })) return toast.warning("Revisá cajas, importes (máximo dos decimales) y cotizaciones");
    if (paymentExcess > 0 && paymentCurrency === "USD" && !(Number(changeRate) > 0)) return toast.warning("Indicá cotización ARS/USD para el vuelto");
    if (paymentExcess > 0 && !changeEntityId) return toast.warning("Seleccioná una caja ARS para entregar el vuelto");
    setPaymentSaving(true);
    try {
      const { data, error } = await supabase.rpc("pay_finance_installment_mixed_v2", {
        p_installment_id: installmentPayment.installment.id,
        p_paid_date: todayString(),
        p_payments: paymentParts.map((part) => ({
          entity_id: part.entity_id,
          amount: Number(part.amount).toFixed(2),
          rate: String(Number(part.rate)),
        })),
        p_change_entity_id: paymentChange > 0 ? changeEntityId : null,
        p_created_by_name: profile?.name || user?.email || "Usuario",
        p_change_rate: paymentCurrency === "USD" && paymentExcess > 0 ? Number(changeRate) : null,
      });
      if (error) throw error;
      toast.success(data?.status === "partial" ? "Pago parcial registrado" : "Cuota pagada y cajas actualizadas");
      const planId = installmentPayment.installment.plan_id;
      setInstallmentPayment(null);
      await Promise.all([loadPlans(customerSearch), loadPlanInstallments(planId, { force: true }), loadEntities({ force: true })]);
    } catch (error) {
      console.error("Error cobrando cuota:", error);
      toast.error(error.message || "No se pudo registrar el cobro");
    } finally { setPaymentSaving(false); }
  };

  const searchPlans = async (event) => {
    event.preventDefault();
    setOpenPlanId(null);
    await loadPlans(customerSearch);
  };

  const clearPlanSearch = async () => {
    setCustomerSearch("");
    setOpenPlanId(null);
    await loadPlans("");
  };

  const financedPendingSummary = useMemo(() => {
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth();
    const monthEnd = new Date(currentYear, currentMonth + 1, 0);
    const monthEndKey = [
      monthEnd.getFullYear(),
      String(monthEnd.getMonth() + 1).padStart(2, "0"),
      String(monthEnd.getDate()).padStart(2, "0"),
    ].join("-");

    let totalPending = 0;
    let totalPendingUSD = 0;
    let dueUntilMonthEnd = 0;
    let overdueAmount = 0;
    let currentMonthAmount = 0;
    let activePlansCount = 0;
    let pendingInstallmentsCount = 0;
    let dueInstallmentsCount = 0;
    let overdueInstallmentsCount = 0;

    plans.forEach((plan) => {
      if (plan.status !== "active") return;

      const isDeliveryPlan = plan.plan_type === "deliveries";
      let planPending = 0;

      if (isDeliveryPlan) {
        const balance = Number(plan.balance_amount ?? plan.total_amount ?? 0);
        planPending = Math.max(balance, 0);

        if (planPending > 0 && plan.next_due_date && plan.next_due_date <= monthEndKey) {
          if ((plan.currency || "ARS") === "ARS") dueUntilMonthEnd += planPending;
          const dueDate = new Date(`${plan.next_due_date}T00:00:00`);
          const isPreviousMonth =
            dueDate.getFullYear() < currentYear ||
            (dueDate.getFullYear() === currentYear && dueDate.getMonth() < currentMonth);

          if ((plan.currency || "ARS") === "ARS") { if (isPreviousMonth) overdueAmount += planPending; else currentMonthAmount += planPending; }
        }
      } else {
        const planInstallments = summaryInstallments.filter(
          (installment) => installment.plan_id === plan.id
        );
        const pendingInstallments = planInstallments.filter(
          (installment) => installment.status !== "paid"
        );

        pendingInstallmentsCount += pendingInstallments.length;

        pendingInstallments.forEach((installment) => {
          const pendingAmount = Math.max(
            Number(installment.total_amount || 0) -
              Number(installment.paid_amount || 0),
            0
          );

          planPending += pendingAmount;

          if (
            pendingAmount > 0 &&
            installment.due_date &&
            installment.due_date <= monthEndKey
          ) {
            if ((plan.currency || "ARS") === "ARS") dueUntilMonthEnd += pendingAmount;
            dueInstallmentsCount += 1;
            const dueDate = new Date(`${installment.due_date}T00:00:00`);
            const isPreviousMonth =
              dueDate.getFullYear() < currentYear ||
              (dueDate.getFullYear() === currentYear && dueDate.getMonth() < currentMonth);

            if (isPreviousMonth) {
              if ((plan.currency || "ARS") === "ARS") overdueAmount += pendingAmount;
              overdueInstallmentsCount += 1;
            } else {
              if ((plan.currency || "ARS") === "ARS") currentMonthAmount += pendingAmount;
            }
          }
        });
      }

      if (planPending > 0) {
        activePlansCount += 1;
        if ((plan.currency || "ARS") === "USD") totalPendingUSD += planPending;
        else totalPending += planPending;
      }
    });

    return {
      totalPending,
      totalPendingUSD,
      dueUntilMonthEnd,
      overdueAmount,
      currentMonthAmount,
      activePlansCount,
      pendingInstallmentsCount,
      dueInstallmentsCount,
      overdueInstallmentsCount,
    };
  }, [plans, summaryInstallments]);

  return (
    <>
      <div className="fin-plansView">
        <div className="fin-planSummary">
          <div className="fin-planSummaryIcon">
            <BadgeDollarSign size={22} />
          </div>

          <div className="fin-planSummaryContent">
            <span>Capital pendiente de cobro</span>
            <strong>{money(financedPendingSummary.totalPending, "ARS")}</strong>
            <strong style={{ marginTop: 6 }}>{money(financedPendingSummary.totalPendingUSD, "USD")}</strong>
            <p>
              Dinero que todavía falta cobrar de{" "}
              <b>{financedPendingSummary.activePlansCount}</b>{" "}
              {financedPendingSummary.activePlansCount === 1 ? "plan activo" : "planes activos"}.
            </p>
          </div>

          <div className="fin-planSummaryDetails">
            <div>
              <span>Planes activos</span>
              <strong>{financedPendingSummary.activePlansCount}</strong>
            </div>
            <div>
              <span>Cuotas pendientes</span>
              <strong>{financedPendingSummary.pendingInstallmentsCount}</strong>
            </div>
            <div className="fin-planDueMetric">
              <span>A cobrar hasta fin de mes</span>
              <strong>{money(financedPendingSummary.dueUntilMonthEnd, "ARS")}</strong>
            </div>
          </div>

          <div className="fin-planCollectionBreakdown">
            <div>
              <span>Vencido de meses anteriores</span>
              <strong>{money(financedPendingSummary.overdueAmount, "ARS")}</strong>
              <small>{financedPendingSummary.overdueInstallmentsCount} cuotas vencidas</small>
            </div>
            <div>
              <span>Vence durante este mes</span>
              <strong>{money(financedPendingSummary.currentMonthAmount, "ARS")}</strong>
              <small>Importe previsto dentro del mes actual</small>
            </div>
          </div>
        </div>

        <div className="fin-verticalView fin-plansContent">
          <div className="fin-panel fin-createPanel">
            <SectionTitle
              icon={CreditCard}
              title="Cliente financiero y plan"
              description="Primero creás al cliente, después su plan de financiación. El sistema genera automáticamente las cuotas."
            />

            <form onSubmit={createCustomer} className="fin-formGrid fin-blockBottom">
              <div className="fin-field"><label>Nombre completo</label><input value={customerForm.full_name} onChange={(e) => setCustomerForm({ ...customerForm, full_name: e.target.value })} /></div>
              <div className="fin-field"><label>Documento</label><input value={customerForm.document_number} onChange={(e) => setCustomerForm({ ...customerForm, document_number: e.target.value })} /></div>
              <div className="fin-field"><label>Teléfono</label><input value={customerForm.phone} onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })} /></div>
              <div className="fin-field"><label>Email</label><input value={customerForm.email} onChange={(e) => setCustomerForm({ ...customerForm, email: e.target.value })} /></div>
              <div className="fin-field full"><label>Dirección</label><input value={customerForm.address} onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })} /></div>
              <div className="fin-field full"><label>Notas</label><textarea value={customerForm.notes} onChange={(e) => setCustomerForm({ ...customerForm, notes: e.target.value })} /></div>
              <button type="submit">Guardar cliente</button>
            </form>

            <form onSubmit={createPlan} className="fin-formGrid">
              <div className="fin-field">
                <label>Cliente</label>
                <div className="fin-customerCombobox" ref={planCustomerSearchRef}>
                  <div className="fin-customerSearchInput">
                    <Search size={18} />
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder="Buscar por nombre, documento, teléfono"
                      value={
                        isPlanCustomerSearchOpen
                          ? planCustomerSearch
                          : selectedPlanCustomer?.full_name || planCustomerSearch
                      }
                      onFocus={() => {
                        setPlanCustomerSearch(selectedPlanCustomer?.full_name || "");
                        setIsPlanCustomerSearchOpen(true);
                      }}
                      onChange={(e) => {
                        setPlanCustomerSearch(e.target.value);
                        setPlanForm((prev) => ({ ...prev, customer_id: "" }));
                        setSelectedPlanCustomer(null);
                        setIsPlanCustomerSearchOpen(true);
                      }}
                    />
                    {(planForm.customer_id || planCustomerSearch) && (
                      <button
                        type="button"
                        className="fin-customerClear"
                        aria-label="Limpiar cliente"
                        onClick={() => {
                          setPlanCustomerSearch("");
                          setPlanForm((prev) => ({ ...prev, customer_id: "" }));
                          setSelectedPlanCustomer(null);
                          setIsPlanCustomerSearchOpen(true);
                        }}
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>

                  {isPlanCustomerSearchOpen && (
                    <div className="fin-customerResults">
                      {isSearchingPlanCustomers ? (
                        <div className="fin-customerNoResults">Buscando clientes...</div>
                      ) : planCustomerResults.length > 0 ? (
                        planCustomerResults.map((customer) => (
                          <button
                            type="button"
                            key={customer.id}
                            className={`fin-customerOption ${planForm.customer_id === customer.id ? "selected" : ""}`}
                            onClick={() => {
                              setPlanForm((prev) => ({ ...prev, customer_id: customer.id }));
                              setSelectedPlanCustomer(customer);
                              setPlanCustomerSearch(customer.full_name);
                              setIsPlanCustomerSearchOpen(false);
                            }}
                          >
                            <strong>{customer.full_name}</strong>
                            <span>
                              {[
                                customer.document_number && `Doc. ${customer.document_number}`,
                                customer.phone,
                                customer.email,
                              ].filter(Boolean).join(" · ") || "Sin datos adicionales"}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="fin-customerNoResults">No se encontraron clientes</div>
                      )}
                    </div>
                  )}
                </div>

                {selectedPlanCustomer && (
                  <span className="fin-selectedCustomer">
                    Cliente seleccionado: <strong>{selectedPlanCustomer.full_name}</strong>
                  </span>
                )}
              </div>

              <div className="fin-field"><label>Nombre del plan</label><input placeholder="Ej: Financiación Peugeot 208" value={planForm.plan_name} onChange={(e) => setPlanForm({ ...planForm, plan_name: e.target.value })} /></div>
              <div className="fin-field">
                <label>Tipo de plan</label>
                <select
                  value={planForm.plan_type || "installments"}
                  onChange={(e) =>
                    setPlanForm({
                      ...planForm,
                      plan_type: e.target.value,
                      installments_count: e.target.value === "deliveries" ? "" : planForm.installments_count,
                    })
                  }
                >
                  <option value="installments">Plan por cuotas</option>
                  <option value="deliveries">Plan con entregas</option>
                </select>
                <span className="fin-helpText">En entregas se registra cada pago parcial y se actualiza el saldo adeudado.</span>
              </div>
              {(planForm.plan_type || "installments") === "installments" && (
                <div className="fin-field">
                  <label>Moneda del plan</label>
                  <select
                    value={planForm.currency || "ARS"}
                    onChange={(e) => setPlanForm((prev) => ({ ...prev, currency: e.target.value }))}
                  >
                    <option value="ARS">Pesos argentinos (ARS)</option>
                    <option value="USD">Dólares estadounidenses (USD)</option>
                  </select>
                  <span className="fin-helpText">La deuda y todas las cuotas se expresarán en esta moneda. Los cobros pueden recibirse en ARS o USD.</span>
                </div>
              )}
              <div className="fin-field"><label>Monto financiado ({(planForm.plan_type || "installments") === "deliveries" ? "ARS" : (planForm.currency || "ARS")})</label><input type="number" onWheel={(e) => e.currentTarget.blur()} value={planForm.financed_amount} onChange={(e) => setPlanForm({ ...planForm, financed_amount: e.target.value })} /></div>
              <div className="fin-field"><label>Interés %</label><input type="number" onWheel={(e) => e.currentTarget.blur()} value={planForm.interest_percent} onChange={(e) => setPlanForm({ ...planForm, interest_percent: e.target.value })} /></div>
              {(planForm.plan_type || "installments") !== "deliveries" && (
                <div className="fin-field"><label>Cantidad de cuotas</label><input type="number" onWheel={(e) => e.currentTarget.blur()} value={planForm.installments_count} onChange={(e) => setPlanForm({ ...planForm, installments_count: e.target.value })} /></div>
              )}
              <div className="fin-field">
                <label>{(planForm.plan_type || "installments") === "deliveries" ? "Primer vencimiento / compromiso" : "Primer vencimiento"}</label>
                <input type="date" value={planForm.first_due_date} onChange={(e) => setPlanForm({ ...planForm, first_due_date: e.target.value, next_due_date: planForm.next_due_date || e.target.value })} />
              </div>
              {(planForm.plan_type || "installments") === "deliveries" && (
                <div className="fin-field"><label>Próximo vencimiento</label><input type="date" value={planForm.next_due_date || planForm.first_due_date || ""} onChange={(e) => setPlanForm({ ...planForm, next_due_date: e.target.value })} /></div>
              )}
              <div className="fin-field full"><label>Notas</label><textarea value={planForm.notes} onChange={(e) => setPlanForm({ ...planForm, notes: e.target.value })} /></div>
              <button type="submit">{(planForm.plan_type || "installments") === "deliveries" ? "Crear plan con entregas" : "Crear plan y cuotas"}</button>
            </form>
          </div>

          <div className="fin-panel fin-listPanel">
            <SectionTitle
              icon={CreditCard}
              title="Planes y cuotas"
              description="Buscá por cliente y desplegá cada plan para ver todas sus cuotas. Al cobrar una cuota, se registra también el ingreso financiero"
            />

            <form className="fin-searchActions" onSubmit={searchPlans}>
              <input placeholder="Buscar cliente o plan" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} />
              <button type="submit" className="mini-btn" disabled={isSearchingPlans}>{isSearchingPlans ? "Buscando..." : "Buscar"}</button>
              {customerSearch && <button type="button" className="mini-btn fin-btn-light" onClick={clearPlanSearch}>Limpiar</button>}
            </form>

            <div className="fin-accordionList">
              {plans.length === 0 && <p className="fin-empty">No hay planes para mostrar.</p>}

              {plans.map((plan) => {
                const isOpen = openPlanId === plan.id;
                const isDeliveryPlan = plan.plan_type === "deliveries";
                const displayBalance = plan.balance_amount ?? plan.total_amount;
                const summaryRows = summaryInstallments.filter((row) => row.plan_id === plan.id);
                const planPaid =
                  plan.status === "completed" ||
                  (isDeliveryPlan && Number(displayBalance || 0) <= 0) ||
                  (!isDeliveryPlan && summaryRows.length > 0 && summaryRows.every((row) => row.status === "paid"));
                const planInstallments = installmentsByPlan[plan.id] || [];
                const planPayments = paymentsByPlan[plan.id] || [];

                return (
                  <div key={plan.id} className={`fin-accordionItem ${planPaid ? "fin-completedOperation" : ""}`}>
                    <div className="fin-planHeaderRow">
                      <button type="button" className="fin-accordionToggle" onClick={() => handleTogglePlan(plan)}>
                        <div>
                          <div className="fin-planTitleWithStatus">
                            {planPaid && <span className="fin-completedDot" />}
                            <strong>{plan.customer?.full_name || "Cliente"}</strong>
                            {planPaid && <span className="fin-completedLabel">Pago completo</span>}
                          </div>
                          <p>
                            {plan.plan_name} · {money(plan.total_amount, plan.currency || "ARS")} ·{" "}
                            {isDeliveryPlan
                              ? `Saldo ${money(displayBalance, plan.currency || "ARS")} · Próximo vencimiento ${formatDateAR(plan.next_due_date)}`
                              : summaryRows.length > 0
                                ? `${plan.installments_count} cuotas · Saldo ${money(
                                    summaryRows
                                      .filter((row) => row.status !== "cancelled")
                                      .reduce((sum, row) => sum + Math.max(Number(row.total_amount || 0) - Number(row.paid_amount || 0), 0), 0),
                                    plan.currency || "ARS",
                                  )}`
                                : `${plan.installments_count} cuotas`}
                          </p>
                        </div>
                        {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                      </button>

                      <button type="button" className="mini-btn danger" onClick={() => deletePlan(plan)}>
                        <Trash2 size={14} /> Eliminar
                      </button>
                    </div>

                    {planPaid && !pendingCheckPlans.has(plan.id) && (
                      <div className="fin-cleanupRecommendation">
                        <span className="fin-completedDot" />
                        <div>
                          <strong>Plan completamente pagado</strong>
                          <p>La operación ya está saldada. Se recomienda eliminar el plan y, si el cliente no tiene otras cuentas o planes activos, eliminar también su ficha para mantener el sistema limpio.</p>
                        </div>
                      </div>
                    )}

                    {isOpen && (
                      <div className="fin-accordionContent">
                        {isDeliveryPlan ? (
                          <div className="fin-deliveryPlanBox">
                            <div className="fin-planSummaryGrid">
                              <div><span>Total plan</span><strong>{money(plan.total_amount, plan.currency || "ARS")}</strong></div>
                              <div><span>Pagado</span><strong>{money(plan.paid_amount || 0, plan.currency || "ARS")}</strong></div>
                              <div><span>Saldo</span><strong>{money(displayBalance, plan.currency || "ARS")}</strong></div>
                              <div><span>Próximo vencimiento</span><strong>{formatDateAR(plan.next_due_date)}</strong></div>
                            </div>

                            {plan.status !== "completed" ? (
                              <div className="inline-actions inline-actions-wrap">
                                <button type="button" className="mini-btn" onClick={() => openDeliveryPayment(plan)}>Registrar entrega</button>
                                <button type="button" className="mini-btn fin-btn-light" onClick={() => openCheckPayment(plan)}>Cobrar con cheque</button>
                              </div>
                            ) : (
                              <span className="status-badge good">Plan cancelado</span>
                            )}

                            <div className="fin-tableWrap">
                              <table>
                                <thead><tr><th>Fecha</th><th>Monto</th><th>Entidad</th><th>Notas</th></tr></thead>
                                <tbody>
                                  {planPayments.filter((payment) => !payment.check_number).length === 0 && <tr><td colSpan="4">Sin entregas en efectivo o transferencia.</td></tr>}
                                  {planPayments.filter((payment) => !payment.check_number).map((payment) => (
                                    <tr key={payment.id}>
                                      <td>{formatDateAR(payment.payment_date)}</td>
                                      <td>{money(payment.amount)}</td>
                                      <td>{payment.entity?.name || "-"}</td>
                                      <td>{payment.notes || "-"}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <PlanChecksTable payments={planPayments} onVoid={(payment) => voidCheckPayment(plan, payment)} />
                          </div>
                        ) : (
                          <>
                          <div className="fin-tableWrap">
                            <table>
                              <thead><tr><th>#</th><th>Vence</th><th>Monto</th><th>Estado</th><th>Pago en</th><th></th></tr></thead>
                              <tbody>
                                {planInstallments.map((installment) => (
                                  <InstallmentRow
                                    key={installment.id}
                                    installment={installment}
                                    currency={plan.currency || "ARS"}
                                    checks={planPayments.filter((payment) => payment.installment_id === installment.id && payment.check_number && !payment.voided_at)}
                                    onPayCheck={(row) => openCheckPayment(plan, row.id)}
                                    entities={entities}
                                    onNeedEntities={loadEntities}
                                    onPay={markInstallmentPaid}
                                    onEdit={setEditingInstallment}
                                  />
                                ))}
                                {planInstallments.length === 0 && <tr><td colSpan="6">No hay cuotas para mostrar.</td></tr>}
                              </tbody>
                            </table>
                          </div>
                          <PlanChecksTable payments={planPayments} onVoid={(payment) => voidCheckPayment(plan, payment)} />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {installmentPayment && (
        <div className="fin-modalOverlay" onClick={() => !paymentSaving && setInstallmentPayment(null)}>
          <div className="fin-modal" style={{ maxWidth: 650, width: "min(96vw, 650px)", maxHeight: "90vh", overflowY: "auto" }} onClick={(event) => event.stopPropagation()}>
            <div className="fin-modalHeader">
              <div><h3>Cobrar cuota #{installmentPayment.installment.installment_number}</h3><p>Podés combinar pesos y dólares, registrar pagos parciales o dar vuelto.</p></div>
              <button type="button" className="mini-btn fin-btn-light" disabled={paymentSaving} onClick={() => setInstallmentPayment(null)}>Cerrar</button>
            </div>
            <p><strong>Saldo pendiente: {money(paymentDue, paymentCurrency)}</strong></p>
            {paymentParts.map((part, index) => {
              const selected = entities.find((item) => item.id === part.entity_id);
              return (
                <div key={index} style={{ border: "1px solid #dce2ed", borderRadius: 12, padding: 12, marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <strong>Forma de pago {index + 1}</strong>
                    {paymentParts.length > 1 && <button type="button" className="mini-btn fin-btn-light" disabled={paymentSaving} onClick={() => setPaymentParts((prev) => prev.filter((_, i) => i !== index))}>Quitar</button>}
                  </div>
                  <div className="fin-formGrid">
                    <div className="fin-field"><label>Caja / cuenta de ingreso</label>
                      <select value={part.entity_id} onChange={(event) => {
                        const entity = entities.find((item) => item.id === event.target.value);
                        updatePaymentPart(index, { entity_id: event.target.value, rate: entity?.currency === paymentCurrency ? "1" : "" });
                      }}>
                        <option value="">Seleccionar caja</option>
                        {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name} ({entity.currency})</option>)}
                      </select>
                    </div>
                    <div className="fin-field"><label>Importe recibido ({selected?.currency || "moneda"})</label>
                      <input type="number" min="0" step="0.01" value={part.amount} onChange={(event) => updatePaymentPart(index, { amount: event.target.value })}/>
                    </div>
                    {selected && selected.currency !== paymentCurrency && <div className="fin-field"><label>Cotización ARS por USD</label>
                      <input type="number" min="0" step="any" value={part.rate} onChange={(event) => updatePaymentPart(index, { rate: event.target.value })}/>
                    </div>}
                    <div className="fin-field"><label>Equivalente en {paymentCurrency}</label><strong>{money(selected?.currency === paymentCurrency ? Number(part.amount) || 0 : paymentCurrency === "ARS" ? (Number(part.amount) || 0) * (Number(part.rate) || 0) : (Number(part.amount) || 0) / (Number(part.rate) || 1), paymentCurrency)}</strong></div>
                  </div>
                </div>
              );
            })}
            <button type="button" className="mini-btn fin-btn-light" disabled={paymentSaving || paymentParts.length >= 10} onClick={() => setPaymentParts((prev) => [...prev, { entity_id: "", amount: "", rate: "1" }])}>+ Agregar otra forma de pago</button>
            <div style={{ marginTop: 16, display: "grid", gap: 6 }}>
              <div>Total recibido equivalente: <strong>{money(paymentGross, paymentCurrency)}</strong></div>
              <div>Aplicado a la cuota: <strong>{money(paymentApplied, paymentCurrency)}</strong></div>
              <div>Saldo que quedará pendiente: <strong>{money(Math.max(0, paymentDue - paymentApplied), paymentCurrency)}</strong></div>
              {paymentExcess > 0 && <>
                 {paymentCurrency === "USD" && <div className="fin-field"><label>Cotización ARS/USD para el vuelto</label><input type="number" min="0" step="any" value={changeRate} onChange={(e) => setChangeRate(e.target.value)} /></div>}
                <div>Vuelto a entregar: <strong>{money(paymentChange)} ARS</strong></div>
                <div className="fin-field"><label>Caja ARS desde la que se entrega el vuelto</label>
                  <select value={changeEntityId} onChange={(event) => setChangeEntityId(event.target.value)}>
                    <option value="">Seleccionar caja para vuelto</option>
                    {entities.filter((entity) => entity.currency === "ARS").map((entity) =>
                      <option key={entity.id} value={entity.id}>{entity.name} · {money(entity.current_balance)}</option>)}
                  </select>
                </div>
              </>}
              <strong>{paymentGross >= paymentDue ? "La cuota quedará pagada" : "Se registrará un pago parcial"}</strong>
            </div>
            <button type="button" className="mini-btn" style={{ marginTop: 16 }} disabled={paymentSaving || paymentGross <= 0} onClick={confirmInstallmentPayment}>
              {paymentSaving ? "Registrando..." : "Confirmar cobro y movimientos de caja"}
            </button>
          </div>
        </div>
      )}

      {checkPayment && (
        <PlanCheckPaymentModal
          plan={checkPayment.plan}
          installments={checkPayment.installments}
          fromInstallmentId={checkPayment.fromInstallmentId}
          dealershipId={dealershipId}
          onClose={() => setCheckPayment(null)}
          onSaved={async () => {
            const { plan } = checkPayment;
            setCheckPayment(null);
            await reloadPlan(plan);
          }}
        />
      )}

      {editingInstallment && (
        <div className="fin-modalOverlay" onClick={() => setEditingInstallment(null)}>
          <div className="fin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Editar monto de cuota</h3>
                <p>Modificá solo esta cuota. Las demás cuotas del plan no se alteran.</p>
              </div>
              <button type="button" className="mini-btn fin-btn-light" onClick={() => setEditingInstallment(null)}>Cerrar</button>
            </div>
            <div className="fin-formGrid">
              <div className="fin-field">
                <label>Nuevo monto</label>
                <input type="number" onWheel={(e) => e.currentTarget.blur()} value={editingInstallment.total_amount || ""} onChange={(e) => setEditingInstallment({ ...editingInstallment, total_amount: e.target.value })} />
              </div>
              <button type="button" onClick={updateInstallmentAmount}>Guardar monto</button>
            </div>
          </div>
        </div>
      )}

      {deliveryPaymentModal.open && (
        <div className="fin-modalOverlay" onClick={closeDeliveryPayment}>
          <div className="fin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Registrar entrega</h3>
                <p>La entrega impacta en caja/banco y actualiza el saldo adeudado del plan.</p>
              </div>
              <button type="button" className="mini-btn fin-btn-light" disabled={deliveryPaymentModal.loading} onClick={closeDeliveryPayment}>Cerrar</button>
            </div>

            <div className="fin-formGrid">
              <div className="fin-field">
                <label>Caja / cuenta</label>
                <select value={deliveryPaymentModal.entity_id} onChange={(e) => setDeliveryPaymentModal((prev) => ({ ...prev, entity_id: e.target.value }))}>
                  <option value="">Seleccionar entidad</option>
                  {entities.filter((entity) => entity.currency === "ARS").map((entity) => (
                    <option key={entity.id} value={entity.id}>
                      {entity.name} · {currencyLabel(entity.currency)} · {money(entity.current_balance, entity.currency)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fin-field"><label>Monto entregado</label><input type="number" onWheel={(e) => e.currentTarget.blur()} value={deliveryPaymentModal.amount} onChange={(e) => setDeliveryPaymentModal((prev) => ({ ...prev, amount: e.target.value }))} /></div>
              <div className="fin-field"><label>Fecha de entrega</label><input type="date" value={deliveryPaymentModal.payment_date} onChange={(e) => setDeliveryPaymentModal((prev) => ({ ...prev, payment_date: e.target.value }))} /></div>
              <div className="fin-field"><label>Próximo vencimiento</label><input type="date" value={deliveryPaymentModal.next_due_date || ""} onChange={(e) => setDeliveryPaymentModal((prev) => ({ ...prev, next_due_date: e.target.value }))} /></div>
              <div className="fin-field full"><label>Notas</label><textarea value={deliveryPaymentModal.notes} onChange={(e) => setDeliveryPaymentModal((prev) => ({ ...prev, notes: e.target.value }))} /></div>
              <button type="button" disabled={deliveryPaymentModal.loading} onClick={confirmDeliveryPayment}>{deliveryPaymentModal.loading ? "Guardando..." : "Registrar entrega"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
