import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Landmark, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";
import { money } from "../financeHelpers";
import "./FinanceCompanyCredits.css";

/*
 * Créditos empresa: compromisos de pago que tiene la agencia (préstamos recibidos).
 * Es "Planes de pago" al revés: en vez de cobrar cuotas, la agencia las paga.
 *
 * La pantalla solo LEE las tablas finance_company_credit*. Toda escritura pasa por las
 * funciones de la migración 028 (crear, editar cuota, pagar cuota, anular), que validan
 * permisos, moneda y montos, y crean el egreso en Tesorería cuando se paga con caja o banco.
 */

const CREDITS_LIST_LIMIT = 200;

const CREDIT_SELECT = `
  id, lender_name, description, currency, credit_amount, total_amount, installments_count,
  paid_amount, balance_amount, start_date, next_due_date,
  status, notes, created_at, created_by_name
`;
const INSTALLMENT_SELECT =
  "id, credit_id, installment_number, due_date, amount, original_amount, paid_amount, status, paid_date";
const PAYMENT_SELECT = `
  id, installment_id, amount, currency, payment_date, payment_method, notes, created_by_name,
  entity:finance_entities(id, name),
  check:finance_checks(id, number, check_type)
`;

const PAYMENT_METHOD_LABELS = {
  cash: "Efectivo",
  transfer: "Transferencia",
  debit: "Débito automático",
  own_check: "Cheque propio",
  third_party_check: "Cheque de tercero",
};

function todayString() {
  const date = new Date();
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function monthEndString() {
  const date = new Date();
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return [end.getFullYear(), String(end.getMonth() + 1).padStart(2, "0"), String(end.getDate()).padStart(2, "0")].join("-");
}

// Suma meses sin "saltar" de mes (31/01 + 1 mes = 28/02 o 29/02, no 03/03).
function addMonthsClamped(dateKey, months) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const target = new Date(year, month - 1 + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return [target.getFullYear(), String(target.getMonth() + 1).padStart(2, "0"), String(target.getDate()).padStart(2, "0")].join("-");
}

function formatDateAR(value) {
  if (!value) return "-";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  if (!year || !month || !day) return String(value);
  return `${day}/${month}/${year}`;
}

const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;

function sanitizeSearch(value) {
  return String(value || "").trim().replace(/[%,()]/g, " ").replace(/\s+/g, " ");
}

function installmentLabel(installment) {
  if (installment.status === "paid") return { text: "Pagada", tone: "good" };
  if (installment.status === "cancelled") return { text: "Anulada", tone: "" };
  const overdue = installment.due_date < todayString();
  if (installment.status === "partial") return { text: overdue ? "Parcial · vencida" : "Pago parcial", tone: overdue ? "bad" : "warn" };
  return { text: overdue ? "Vencida" : "Pendiente", tone: overdue ? "bad" : "warn" };
}

const EMPTY_FORM = {
  lenderName: "",
  description: "",
  currency: "ARS",
  creditAmount: "",
  installmentsCount: "12",
  installmentAmount: "",
  firstDueDate: "",
  frequencyMonths: "1",
  notes: "",
};

const EMPTY_PAY = {
  open: false,
  credit: null,
  installment: null,
  sourceType: "entity",
  entityId: "",
  method: "transfer",
  checkSearch: "",
  checkResults: [],
  selectedCheck: null,
  amount: "",
  paymentDate: "",
  notes: "",
  loading: false,
};

export default function FinanceCompanyCredits() {
  const { dealershipId } = useDealership();
  const { user, profile } = useAuth();
  const actorName = profile?.name || user?.email || "Usuario";

  const [credits, setCredits] = useState([]);
  const [openInstallments, setOpenInstallments] = useState([]); // cuotas impagas de créditos activos (resumen)
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState("active");
  const [openCreditId, setOpenCreditId] = useState(null);
  const [installmentsByCredit, setInstallmentsByCredit] = useState({});
  const [paymentsByCredit, setPaymentsByCredit] = useState({});

  const [entities, setEntities] = useState([]);
  const entitiesLoadedRef = useRef(false);

  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, firstDueDate: addMonthsClamped(todayString(), 1) }));
  const [schedule, setSchedule] = useState([]); // [{due_date, amount}]
  const [isCreating, setIsCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  const [pay, setPay] = useState(EMPTY_PAY);
  const [editInst, setEditInst] = useState(null);
  const [auditRows, setAuditRows] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [cancelCredit, setCancelCredit] = useState(null);
  const savingRef = useRef(false);

  // ---------------------------------------------------------------- carga
  const loadEntities = async ({ force = false } = {}) => {
    if (!dealershipId) return [];
    if (!force && entitiesLoadedRef.current) return entities;
    const { data, error } = await supabase
      .from("finance_entities")
      .select("id, name, currency, entity_type, current_balance")
      .eq("dealership_id", dealershipId)
      .order("name", { ascending: true });
    if (error) {
      toast.error(error.message || "No se pudieron cargar las cajas y cuentas");
      return [];
    }
    setEntities(data || []);
    entitiesLoadedRef.current = true;
    return data || [];
  };

  const loadCredits = async () => {
    if (!dealershipId) return;
    try {
      setLoading(true);
      let query = supabase
        .from("finance_company_credits")
        .select(CREDIT_SELECT)
        .eq("dealership_id", dealershipId)
        .order("status", { ascending: true })
        .order("next_due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(CREDITS_LIST_LIMIT);
      if (statusFilter !== "all") query = query.eq("status", statusFilter);

      const [creditsRes, openRes] = await Promise.all([
        query,
        supabase
          .from("finance_company_credit_installments")
          .select("id, credit_id, due_date, amount, paid_amount, status, credit:finance_company_credits(currency, status)")
          .eq("dealership_id", dealershipId)
          .in("status", ["pending", "partial"])
          .order("due_date", { ascending: true })
          .limit(2000),
      ]);
      if (creditsRes.error) throw creditsRes.error;
      if (openRes.error) throw openRes.error;
      setCredits(creditsRes.data || []);
      setOpenInstallments(openRes.data || []);
    } catch (error) {
      console.error("Error cargando créditos:", error);
      toast.error(error.message || "No se pudieron cargar los créditos");
    } finally {
      setLoading(false);
    }
  };

  const loadCreditDetail = async (creditId) => {
    if (!dealershipId || !creditId) return;
    try {
      const [instRes, payRes] = await Promise.all([
        supabase
          .from("finance_company_credit_installments")
          .select(INSTALLMENT_SELECT)
          .eq("dealership_id", dealershipId)
          .eq("credit_id", creditId)
          .order("installment_number", { ascending: true }),
        supabase
          .from("finance_company_credit_payments")
          .select(PAYMENT_SELECT)
          .eq("dealership_id", dealershipId)
          .eq("credit_id", creditId)
          .order("payment_date", { ascending: false })
          .order("created_at", { ascending: false }),
      ]);
      if (instRes.error) throw instRes.error;
      if (payRes.error) throw payRes.error;
      setInstallmentsByCredit((prev) => ({ ...prev, [creditId]: instRes.data || [] }));
      setPaymentsByCredit((prev) => ({ ...prev, [creditId]: payRes.data || [] }));
    } catch (error) {
      console.error("Error cargando el detalle del crédito:", error);
      toast.error(error.message || "No se pudo cargar el detalle del crédito");
    }
  };

  useEffect(() => {
    setCredits([]);
    setOpenInstallments([]);
    setInstallmentsByCredit({});
    setPaymentsByCredit({});
    setOpenCreditId(null);
    entitiesLoadedRef.current = false;
    loadCredits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealershipId, statusFilter]);

  const refreshAfterChange = async (creditId) => {
    await Promise.all([loadCredits(), creditId ? loadCreditDetail(creditId) : Promise.resolve()]);
  };

  // ---------------------------------------------------------------- resumen
  const summary = useMemo(() => {
    const today = todayString();
    const monthEnd = monthEndString();
    // El resumen siempre muestra TODOS los créditos activos, sin importar el filtro de la lista.
    const result = {
      ARS: { balance: 0, overdue: 0, dueThisMonth: 0 },
      USD: { balance: 0, overdue: 0, dueThisMonth: 0 },
      overdueCount: 0,
      dueThisMonthCount: 0,
      activeCredits: new Set(),
    };
    openInstallments.forEach((row) => {
      const currency = row.credit?.currency;
      if (row.credit?.status !== "active" || !result[currency]) return;
      result.activeCredits.add(row.credit_id);
      const pending = round2(Number(row.amount || 0) - Number(row.paid_amount || 0));
      result[currency].balance += pending;
      if (row.due_date < today) {
        result[currency].overdue += pending;
        result.overdueCount += 1;
      } else if (row.due_date <= monthEnd) {
        result[currency].dueThisMonth += pending;
        result.dueThisMonthCount += 1;
      }
    });
    return result;
  }, [openInstallments]);

  const activeCount = summary.activeCredits.size;

  // ---------------------------------------------------------------- alta
  const updateForm = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  const generateSchedule = () => {
    const count = Number(form.installmentsCount);
    const amount = round2(form.installmentAmount);
    const every = Number(form.frequencyMonths) || 1;
    if (!Number.isInteger(count) || count < 1 || count > 360) {
      toast.warning("La cantidad de cuotas debe estar entre 1 y 360");
      return;
    }
    if (!amount || amount <= 0) {
      toast.warning("Ingresá el monto de la cuota");
      return;
    }
    if (!form.firstDueDate) {
      toast.warning("Elegí la fecha del primer vencimiento");
      return;
    }
    setSchedule(
      Array.from({ length: count }, (_, index) => ({
        due_date: addMonthsClamped(form.firstDueDate, index * every),
        amount: String(amount),
      }))
    );
  };

  const scheduleTotal = schedule.reduce((sum, row) => sum + round2(row.amount), 0);

  const openCreatePanel = () => {
    setShowCreate(true);
  };

  const resetCreate = () => {
    setForm({ ...EMPTY_FORM, firstDueDate: addMonthsClamped(todayString(), 1) });
    setSchedule([]);
  };

  const createCredit = async (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    if (!form.lenderName.trim()) {
      toast.warning("Indicá a quién se le debe (banco, financiera o persona)");
      return;
    }
    if (!schedule.length) {
      toast.warning("Generá las cuotas antes de guardar");
      return;
    }
    const bad = schedule.findIndex((row) => !row.due_date || !(round2(row.amount) > 0));
    if (bad >= 0) {
      toast.warning(`Revisá la cuota ${bad + 1}: fecha y monto son obligatorios`);
      return;
    }
    const creditAmount = form.creditAmount ? round2(form.creditAmount) : null;
    if (creditAmount !== null && creditAmount <= 0) {
      toast.warning("El monto del crédito debe ser mayor a cero (o dejalo vacío)");
      return;
    }

    savingRef.current = true;
    setIsCreating(true);
    try {
      const { error } = await supabase.rpc("finance_create_company_credit_v1", {
        p_dealership_id: dealershipId,
        p_lender_name: form.lenderName.trim(),
        p_description: form.description.trim() || null,
        p_currency: form.currency,
        p_credit_amount: creditAmount,
        p_notes: form.notes.trim() || null,
        p_installments: schedule.map((row) => ({ due_date: row.due_date, amount: round2(row.amount) })),
      });
      if (error) throw error;
      toast.success("Crédito cargado");
      resetCreate();
      setShowCreate(false);
      await loadCredits();
    } catch (error) {
      console.error("Error creando crédito:", error);
      toast.error(error.message || "No se pudo cargar el crédito");
    } finally {
      savingRef.current = false;
      setIsCreating(false);
    }
  };

  // ---------------------------------------------------------------- detalle
  const toggleCredit = async (credit) => {
    if (openCreditId === credit.id) {
      setOpenCreditId(null);
      return;
    }
    setOpenCreditId(credit.id);
    await loadCreditDetail(credit.id);
  };

  // ---------------------------------------------------------------- pagar cuota
  // Sin forma de pago fija: cada mes se elige caja, banco o cheque al pagar.
  const openPay = async (credit, installment) => {
    await loadEntities();
    setPay({
      ...EMPTY_PAY,
      open: true,
      credit,
      installment,
      sourceType: "entity",
      entityId: "",
      method: "transfer",
      amount: String(round2(Number(installment.amount) - Number(installment.paid_amount || 0))),
      paymentDate: todayString(),
    });
  };

  const closePay = () => {
    if (pay.loading) return;
    setPay(EMPTY_PAY);
  };

  const searchChecks = async (text) => {
    const search = sanitizeSearch(text);
    setPay((prev) => ({ ...prev, checkSearch: text, selectedCheck: null }));
    if (!search || !pay.credit) {
      setPay((prev) => ({ ...prev, checkResults: [] }));
      return;
    }
    const { data, error } = await supabase
      .from("finance_checks")
      .select("id, number, check_type, amount, currency, status, due_date, delivered_to, bank:finance_banks(id, name)")
      .eq("dealership_id", dealershipId)
      .eq("currency", pay.credit.currency)
      .ilike("number", `%${search}%`)
      // Solo cheques disponibles: ni entregados ni endosados a otro (pedido del dueño, S9).
      .in("status", ["pending", "in_portfolio"])
      .is("delivered_to", null)
      .order("due_date", { ascending: true })
      .limit(20);
    if (error) {
      toast.error(error.message || "No se pudieron buscar los cheques");
      return;
    }
    setPay((prev) => ({ ...prev, checkResults: data || [] }));
  };

  const selectCheck = (check) => {
    setPay((prev) => ({
      ...prev,
      selectedCheck: check,
      checkSearch: check.number || "",
      checkResults: [],
      amount: String(round2(check.amount)),
    }));
  };

  const registerPayment = async () => {
    if (savingRef.current || !pay.installment) return;
    const balance = round2(Number(pay.installment.amount) - Number(pay.installment.paid_amount || 0));
    const amount = round2(pay.amount);
    if (!amount || amount <= 0) {
      toast.warning("Ingresá un monto válido");
      return;
    }
    if (amount > balance) {
      toast.warning(`El pago no puede superar el saldo de la cuota (${money(balance, pay.credit.currency)})`);
      return;
    }
    const usingCheck = pay.sourceType === "check";
    if (usingCheck && !pay.selectedCheck) {
      toast.warning("Buscá y elegí el cheque que vas a entregar");
      return;
    }
    if (usingCheck && round2(pay.selectedCheck.amount) !== amount) {
      toast.warning("Con cheque, el monto debe ser igual al valor del cheque");
      return;
    }
    if (!usingCheck && !pay.entityId) {
      toast.warning("Elegí la caja o cuenta desde donde sale el dinero");
      return;
    }

    savingRef.current = true;
    setPay((prev) => ({ ...prev, loading: true }));
    try {
      const { error } = await supabase.rpc("finance_pay_company_credit_installment_v1", {
        p_installment_id: pay.installment.id,
        p_entity_id: usingCheck ? null : pay.entityId,
        p_check_id: usingCheck ? pay.selectedCheck.id : null,
        p_amount: amount,
        p_payment_date: pay.paymentDate || todayString(),
        p_payment_method: usingCheck ? null : pay.method,
        p_notes: pay.notes.trim() || null,
        p_created_by_name: actorName,
      });
      if (error) throw error;
      toast.success(`Pago registrado por ${money(amount, pay.credit.currency)}`);
      const creditId = pay.credit.id;
      setPay(EMPTY_PAY);
      entitiesLoadedRef.current = false;
      await refreshAfterChange(creditId);
    } catch (error) {
      console.error("Error pagando cuota de crédito:", error);
      toast.error(error.message || "No se pudo registrar el pago");
      setPay((prev) => ({ ...prev, loading: false }));
    } finally {
      savingRef.current = false;
    }
  };

  // ---------------------------------------------------------------- editar cuota
  const loadAudit = async (recordType, recordId) => {
    setAuditRows([]);
    setAuditLoading(true);
    try {
      const { data, error } = await supabase
        .from("finance_record_edit_audit")
        .select("id, edited_at, edited_by_name, edit_reason, before_data, after_data")
        .eq("dealership_id", dealershipId)
        .eq("record_type", recordType)
        .eq("record_id", recordId)
        .order("edited_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      setAuditRows(data || []);
    } catch (error) {
      console.error("Error cargando historial:", error);
    } finally {
      setAuditLoading(false);
    }
  };

  const openEditInstallment = (credit, installment) => {
    setEditInst({
      credit,
      installment,
      amount: String(round2(installment.amount)),
      dueDate: installment.due_date,
      reason: "",
      loading: false,
    });
    loadAudit("company_credit_installment", installment.id);
  };

  const saveEditInstallment = async (event) => {
    event.preventDefault();
    if (!editInst || savingRef.current) return;
    const amount = round2(editInst.amount);
    const paid = Number(editInst.installment.paid_amount || 0);
    if (!amount || amount <= 0) {
      toast.warning("Ingresá un monto válido");
      return;
    }
    if (amount < paid) {
      toast.warning(`No puede ser menor a lo ya pagado de la cuota (${money(paid, editInst.credit.currency)})`);
      return;
    }
    if (amount === round2(editInst.installment.amount) && editInst.dueDate === editInst.installment.due_date) {
      toast.warning("No hay cambios");
      return;
    }
    if (editInst.reason.trim().length < 8) {
      toast.warning("Explicá el motivo (mínimo 8 caracteres)");
      return;
    }
    savingRef.current = true;
    setEditInst((prev) => ({ ...prev, loading: true }));
    try {
      const { error } = await supabase.rpc("finance_edit_company_credit_installment_v1", {
        p_installment_id: editInst.installment.id,
        p_new_amount: amount,
        p_new_due_date: editInst.dueDate || null,
        p_reason: editInst.reason.trim(),
      });
      if (error) throw error;
      toast.success("Cuota actualizada");
      const creditId = editInst.credit.id;
      setEditInst(null);
      await refreshAfterChange(creditId);
    } catch (error) {
      console.error("Error editando cuota:", error);
      toast.error(error.message || "No se pudo editar la cuota");
      setEditInst((prev) => (prev ? { ...prev, loading: false } : prev));
    } finally {
      savingRef.current = false;
    }
  };

  // ---------------------------------------------------------------- anular crédito
  const confirmCancelCredit = async (event) => {
    event.preventDefault();
    if (!cancelCredit || savingRef.current) return;
    if (cancelCredit.reason.trim().length < 8) {
      toast.warning("Explicá el motivo (mínimo 8 caracteres)");
      return;
    }
    savingRef.current = true;
    setCancelCredit((prev) => ({ ...prev, loading: true }));
    try {
      const { error } = await supabase.rpc("finance_cancel_company_credit_v1", {
        p_credit_id: cancelCredit.credit.id,
        p_reason: cancelCredit.reason.trim(),
      });
      if (error) throw error;
      toast.success("Crédito anulado");
      setCancelCredit(null);
      await loadCredits();
    } catch (error) {
      console.error("Error anulando crédito:", error);
      toast.error(error.message || "No se pudo anular el crédito");
      setCancelCredit((prev) => (prev ? { ...prev, loading: false } : prev));
    } finally {
      savingRef.current = false;
    }
  };

  // ---------------------------------------------------------------- vista
  const payEntities = pay.credit ? entities.filter((e) => e.currency === pay.credit.currency) : [];

  return (
    <div className="fin-plansView fin-ccView">
      {/* Mismo bloque de resumen que "Planes de pago", pero de lo que la agencia DEBE pagar. */}
      <div className="fin-planSummary">
        <div className="fin-planSummaryIcon">
          <Landmark size={22} />
        </div>
        <div className="fin-planSummaryContent">
          <span>Saldo de créditos por pagar</span>
          <strong>{money(summary.ARS.balance, "ARS")}</strong>
          {summary.USD.balance > 0 && <strong style={{ marginTop: 6 }}>{money(summary.USD.balance, "USD")}</strong>}
          <p>
            Lo que la empresa todavía debe de <b>{activeCount}</b>{" "}
            {activeCount === 1 ? "crédito activo" : "créditos activos"}.
          </p>
        </div>
        <div className="fin-planSummaryDetails">
          <div>
            <span>Créditos activos</span>
            <strong>{activeCount}</strong>
          </div>
          <div>
            <span>Cuotas por pagar</span>
            <strong>{openInstallments.filter((row) => row.credit?.status === "active").length}</strong>
          </div>
          <div className="fin-planDueMetric">
            <span>A pagar hasta fin de mes</span>
            <strong>{money(summary.ARS.overdue + summary.ARS.dueThisMonth, "ARS")}</strong>
          </div>
        </div>
        <div className="fin-planCollectionBreakdown">
          <div>
            <span>Cuotas vencidas sin pagar</span>
            <strong>{money(summary.ARS.overdue, "ARS")}</strong>
            {summary.USD.overdue > 0 && <strong>{money(summary.USD.overdue, "USD")}</strong>}
            <small>{summary.overdueCount} cuotas vencidas</small>
          </div>
          <div>
            <span>Vencen durante este mes</span>
            <strong>{money(summary.ARS.dueThisMonth, "ARS")}</strong>
            {summary.USD.dueThisMonth > 0 && <strong>{money(summary.USD.dueThisMonth, "USD")}</strong>}
            <small>{summary.dueThisMonthCount} cuotas</small>
          </div>
        </div>
      </div>

      <div className="fin-ccToolbar">
        <div className="fin-ccFilters">
          {[
            ["active", "Activos"],
            ["paid", "Pagados"],
            ["cancelled", "Anulados"],
            ["all", "Todos"],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={statusFilter === value ? "active" : ""}
              onClick={() => setStatusFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {!showCreate && (
          <button type="button" onClick={openCreatePanel}>
            <Plus size={16} /> Nuevo crédito
          </button>
        )}
      </div>

      {showCreate && (
        <form className="fin-panel fin-ccCreate" onSubmit={createCredit}>
          <div className="fin-ccPanelHeader">
            <div>
              <h3>Nuevo crédito de la empresa</h3>
              <p>Cargá el préstamo y sus cuotas. Cargarlo no mueve dinero: las cajas bajan recién al pagar cada cuota.</p>
            </div>
            <button type="button" className="mini-btn fin-btn-light" onClick={() => setShowCreate(false)}>
              <X size={16} />
            </button>
          </div>

          <div className="fin-formGrid">
            <div className="fin-field">
              <label>¿A quién se le debe?</label>
              <input
                value={form.lenderName}
                onChange={(e) => updateForm({ lenderName: e.target.value })}
                placeholder="Banco, financiera o persona"
              />
            </div>
            <div className="fin-field">
              <label>Detalle (opcional)</label>
              <input
                value={form.description}
                onChange={(e) => updateForm({ description: e.target.value })}
                placeholder="Ej.: préstamo capital de trabajo"
              />
            </div>
            <div className="fin-field">
              <label>Moneda</label>
              <select
                value={form.currency}
                onChange={(e) => updateForm({ currency: e.target.value })}
              >
                <option value="ARS">Pesos</option>
                <option value="USD">Dólares</option>
              </select>
            </div>
            <div className="fin-field">
              <label>Monto del crédito (opcional)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                onWheel={(e) => e.currentTarget.blur()}
                value={form.creditAmount}
                onChange={(e) => updateForm({ creditAmount: e.target.value })}
                placeholder="Solo para ver, no se suma a nada"
              />
            </div>
            <div className="fin-field">
              <label>Cantidad de cuotas</label>
              <input
                type="number"
                min="1"
                max="360"
                step="1"
                onWheel={(e) => e.currentTarget.blur()}
                value={form.installmentsCount}
                onChange={(e) => updateForm({ installmentsCount: e.target.value })}
              />
            </div>
            <div className="fin-field">
              <label>Monto de cada cuota</label>
              <input
                type="number"
                min="0"
                step="0.01"
                onWheel={(e) => e.currentTarget.blur()}
                value={form.installmentAmount}
                onChange={(e) => updateForm({ installmentAmount: e.target.value })}
              />
            </div>
            <div className="fin-field">
              <label>Primer vencimiento</label>
              <input type="date" value={form.firstDueDate} onChange={(e) => updateForm({ firstDueDate: e.target.value })} />
            </div>
            <div className="fin-field">
              <label>Frecuencia</label>
              <select value={form.frequencyMonths} onChange={(e) => updateForm({ frequencyMonths: e.target.value })}>
                <option value="1">Mensual</option>
                <option value="2">Bimestral</option>
                <option value="3">Trimestral</option>
                <option value="6">Semestral</option>
                <option value="12">Anual</option>
              </select>
            </div>
            <div className="fin-field full">
              <label>Notas</label>
              <textarea
                value={form.notes}
                onChange={(e) => updateForm({ notes: e.target.value })}
                placeholder="Tasa, número de préstamo, garantía..."
              />
            </div>
            <div className="fin-field full">
              <button type="button" className="fin-btn-light" onClick={generateSchedule}>
                {schedule.length ? "Volver a generar cuotas" : "Generar cuotas"}
              </button>
              <small className="fin-helpText">
                Después de generarlas podés cambiar la fecha o el monto de cualquier cuota (por ejemplo, si alguna varía).
              </small>
            </div>
          </div>

          {schedule.length > 0 && (
            <>
              <div className="fin-tableWrap fin-ccSchedule">
                <table>
                  <thead>
                    <tr>
                      <th>Cuota</th>
                      <th>Vencimiento</th>
                      <th>Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.map((row, index) => (
                      <tr key={index}>
                        <td>{index + 1}</td>
                        <td>
                          <input
                            type="date"
                            value={row.due_date}
                            onChange={(e) =>
                              setSchedule((prev) => prev.map((r, i) => (i === index ? { ...r, due_date: e.target.value } : r)))
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            onWheel={(e) => e.currentTarget.blur()}
                            value={row.amount}
                            onChange={(e) =>
                              setSchedule((prev) => prev.map((r, i) => (i === index ? { ...r, amount: e.target.value } : r)))
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="fin-ccTotals">
                <span>Total a devolver</span>
                <strong>{money(scheduleTotal, form.currency)}</strong>
              </div>
            </>
          )}

          <div className="fin-modalActions">
            <button
              type="button"
              className="mini-btn fin-btn-light"
              onClick={() => {
                resetCreate();
                setShowCreate(false);
              }}
              disabled={isCreating}
            >
              Cancelar
            </button>
            <button type="submit" className="mini-btn" disabled={isCreating || !schedule.length}>
              {isCreating ? "Guardando..." : "Guardar crédito"}
            </button>
          </div>
        </form>
      )}

      <div className="fin-panel fin-accordionList fin-ccList">
        {loading && !credits.length && <div className="fin-empty">Cargando créditos...</div>}
        {!loading && !credits.length && (
          <div className="fin-empty">
            {statusFilter === "active"
              ? "No hay créditos activos. Usá “Nuevo crédito” para cargar uno."
              : "No hay créditos en esta lista."}
          </div>
        )}

        {credits.map((credit) => {
          const isOpen = openCreditId === credit.id;
          const installments = installmentsByCredit[credit.id] || [];
          const payments = paymentsByCredit[credit.id] || [];
          const overdue = credit.status === "active" && credit.next_due_date && credit.next_due_date < todayString();
          return (
            <div key={credit.id} className={`fin-accordionItem fin-ccItem ${credit.status === "paid" ? "fin-completedOperation" : credit.status}`}>
              <div className="fin-ccItemHeader">
                <button type="button" className="fin-accordionToggle" onClick={() => toggleCredit(credit)}>
                  <div>
                    <div className="fin-ccTitle">
                      <strong>{credit.lender_name}</strong>
                      <span
                        className={`status-badge ${
                          credit.status === "paid" ? "good" : credit.status === "cancelled" ? "" : overdue ? "bad" : "warn"
                        }`}
                      >
                        {credit.status === "paid"
                          ? "Pagado"
                          : credit.status === "cancelled"
                            ? "Anulado"
                            : overdue
                              ? "Cuota vencida"
                              : "Activo"}
                      </span>
                    </div>
                    <p>
                      {credit.description ? `${credit.description} · ` : ""}
                      Total {money(credit.total_amount, credit.currency)} · Saldo{" "}
                      <b>{money(credit.balance_amount, credit.currency)}</b> · {credit.installments_count} cuotas
                      {credit.status === "active" && credit.next_due_date
                        ? ` · Próximo vencimiento ${formatDateAR(credit.next_due_date)}`
                        : ""}
                      {Number(credit.credit_amount) > 0
                        ? ` · Monto del crédito ${money(credit.credit_amount, credit.currency)}`
                        : ""}
                    </p>
                  </div>
                  {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
              </div>

              {isOpen && (
                <div className="fin-accordionContent fin-ccDetail">
                  <div className="fin-tableWrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Cuota</th>
                          <th>Vencimiento</th>
                          <th>Monto</th>
                          <th>Pagado</th>
                          <th>Saldo</th>
                          <th>Estado</th>
                          <th>Acción</th>
                        </tr>
                      </thead>
                      <tbody>
                        {!installments.length && (
                          <tr>
                            <td colSpan="7">Cargando cuotas...</td>
                          </tr>
                        )}
                        {installments.map((inst) => {
                          const label = installmentLabel(inst);
                          const pending = round2(Number(inst.amount) - Number(inst.paid_amount || 0));
                          const editable = credit.status === "active" && ["pending", "partial"].includes(inst.status);
                          return (
                            <tr key={inst.id} className={label.tone === "bad" ? "fin-rowOverdue" : ""}>
                              <td>
                                {inst.installment_number}/{credit.installments_count}
                              </td>
                              <td>{formatDateAR(inst.due_date)}</td>
                              <td>
                                {money(inst.amount, credit.currency)}
                                {round2(inst.amount) !== round2(inst.original_amount) && (
                                  <small className="fin-ccOriginal">
                                    Original {money(inst.original_amount, credit.currency)}
                                  </small>
                                )}
                              </td>
                              <td>{money(inst.paid_amount, credit.currency)}</td>
                              <td>
                                <strong>{money(pending, credit.currency)}</strong>
                              </td>
                              <td>
                                <span className={`status-badge ${label.tone}`}>{label.text}</span>
                              </td>
                              <td>
                                {editable ? (
                                  <div className="fin-rowActions">
                                    <button type="button" className="mini-btn" onClick={() => openPay(credit, inst)}>
                                      Pagar
                                    </button>
                                    <button
                                      type="button"
                                      className="mini-btn fin-btn-light"
                                      onClick={() => openEditInstallment(credit, inst)}
                                    >
                                      Editar
                                    </button>
                                  </div>
                                ) : inst.status === "paid" ? (
                                  <span className="fin-paidInline">Pagada {formatDateAR(inst.paid_date)}</span>
                                ) : (
                                  "-"
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <h4 className="fin-subTitle">Pagos realizados</h4>
                  <div className="fin-tableWrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Fecha</th>
                          <th>Cuota</th>
                          <th>Monto</th>
                          <th>Desde</th>
                          <th>Forma</th>
                          <th>Nota</th>
                        </tr>
                      </thead>
                      <tbody>
                        {!payments.length && (
                          <tr>
                            <td colSpan="6">Todavía no hay pagos.</td>
                          </tr>
                        )}
                        {payments.map((p) => {
                          const inst = installments.find((i) => i.id === p.installment_id);
                          return (
                            <tr key={p.id}>
                              <td>{formatDateAR(p.payment_date)}</td>
                              <td>{inst ? inst.installment_number : "-"}</td>
                              <td>{money(p.amount, p.currency)}</td>
                              <td>{p.entity?.name || (p.check ? `Cheque ${p.check.number}` : "-")}</td>
                              <td>{PAYMENT_METHOD_LABELS[p.payment_method] || p.payment_method}</td>
                              <td>{p.notes || "-"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {credit.notes && <p className="fin-helpText">Notas: {credit.notes}</p>}

                  {credit.status === "active" && !payments.length && (
                    <div className="fin-ccDanger">
                      <button
                        type="button"
                        className="mini-btn danger fin-ccDangerBtn"
                        onClick={() => setCancelCredit({ credit, reason: "", loading: false })}
                      >
                        Anular crédito (cargado por error)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {credits.length >= CREDITS_LIST_LIMIT && (
          <p className="fin-helpText">Se muestran los primeros {CREDITS_LIST_LIMIT}. Usá los filtros para acotar.</p>
        )}
      </div>

      {/* ---------------- Pagar cuota ---------------- */}
      {pay.open && pay.installment && (
        <div className="fin-modalOverlay" onClick={closePay}>
          <div className="fin-modal fin-editAuditModal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Pagar cuota {pay.installment.installment_number}</h3>
                <p>
                  {pay.credit.lender_name}
                  {pay.credit.description ? ` · ${pay.credit.description}` : ""} · vence{" "}
                  {formatDateAR(pay.installment.due_date)}
                </p>
              </div>
              <button type="button" className="mini-btn fin-btn-light" disabled={pay.loading} onClick={closePay}>
                <X size={16} />
              </button>
            </div>

            <div className="fin-paymentBalanceBox">
              <span>Saldo de la cuota</span>
              <strong>
                {money(
                  round2(Number(pay.installment.amount) - Number(pay.installment.paid_amount || 0)),
                  pay.credit.currency
                )}
              </strong>
            </div>

            <div className="fin-formGrid">
              <div className="fin-field full">
                <label>¿Con qué se paga?</label>
                <div className="fin-ccFilters">
                  <button
                    type="button"
                    className={pay.sourceType === "entity" ? "active" : ""}
                    onClick={() => setPay((prev) => ({ ...prev, sourceType: "entity", selectedCheck: null }))}
                  >
                    Caja o banco
                  </button>
                  <button
                    type="button"
                    className={pay.sourceType === "check" ? "active" : ""}
                    onClick={() => setPay((prev) => ({ ...prev, sourceType: "check", entityId: "" }))}
                  >
                    Cheque
                  </button>
                </div>
              </div>

              {pay.sourceType === "entity" ? (
                <>
                  <div className="fin-field">
                    <label>Caja o cuenta</label>
                    <select
                      value={pay.entityId}
                      onChange={(e) => {
                        const entity = payEntities.find((x) => x.id === e.target.value);
                        setPay((prev) => ({
                          ...prev,
                          entityId: e.target.value,
                          method: entity?.entity_type === "cash_box" ? "cash" : prev.method === "cash" ? "transfer" : prev.method,
                        }));
                      }}
                    >
                      <option value="">Elegir...</option>
                      {payEntities.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} · {e.entity_type === "cash_box" ? "Caja" : "Banco"} · saldo {money(e.current_balance, e.currency)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="fin-field">
                    <label>Forma</label>
                    <select value={pay.method} onChange={(e) => setPay((prev) => ({ ...prev, method: e.target.value }))}>
                      <option value="cash">Efectivo</option>
                      <option value="transfer">Transferencia</option>
                      <option value="debit">Débito automático</option>
                    </select>
                  </div>
                </>
              ) : (
                <div className="fin-field full">
                  <label>Número de cheque</label>
                  <input
                    value={pay.checkSearch}
                    onChange={(e) => searchChecks(e.target.value)}
                    placeholder="Escribí el número para buscarlo"
                  />
                  {pay.checkResults.length > 0 && (
                    <div className="fin-ccCheckResults">
                      {pay.checkResults.map((check) => (
                        <button type="button" key={check.id} onClick={() => selectCheck(check)}>
                          <strong>N° {check.number}</strong> · {check.check_type === "own" ? "Propio" : "De tercero"} ·{" "}
                          {money(check.amount, check.currency)} · vence {formatDateAR(check.due_date)}
                          {check.bank?.name ? ` · ${check.bank.name}` : ""}
                          {check.delivered_to ? ` · ya entregado a ${check.delivered_to}` : ""}
                        </button>
                      ))}
                    </div>
                  )}
                  {pay.selectedCheck && (
                    <small className="fin-helpText">
                      Cheque N° {pay.selectedCheck.number} elegido. El monto del pago es el valor del cheque. Un cheque propio sigue
                      pendiente hasta que se debita de la cuenta (como en Proveedores).
                    </small>
                  )}
                </div>
              )}

              <div className="fin-field">
                <label>Monto</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  onWheel={(e) => e.currentTarget.blur()}
                  readOnly={pay.sourceType === "check"}
                  value={pay.amount}
                  onChange={(e) => setPay((prev) => ({ ...prev, amount: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Fecha de pago</label>
                <input
                  type="date"
                  value={pay.paymentDate}
                  onChange={(e) => setPay((prev) => ({ ...prev, paymentDate: e.target.value }))}
                />
              </div>
              <div className="fin-field full">
                <label>Nota</label>
                <textarea
                  value={pay.notes}
                  onChange={(e) => setPay((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Comprobante, referencia..."
                />
              </div>
              <div className="fin-modalActions fin-field full">
                <button type="button" className="mini-btn fin-btn-light" disabled={pay.loading} onClick={closePay}>
                  Cancelar
                </button>
                <button type="button" disabled={pay.loading} onClick={registerPayment}>
                  {pay.loading ? "Registrando..." : "Confirmar pago"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Editar cuota ---------------- */}
      {editInst && (
        <div className="fin-modalOverlay" onClick={() => !editInst.loading && setEditInst(null)}>
          <div className="fin-modal fin-editAuditModal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Editar cuota {editInst.installment.installment_number}</h3>
                <p>
                  {editInst.credit.lender_name}. Cambia lo que se debe de esta cuota; no mueve dinero.
                </p>
              </div>
              <button
                type="button"
                className="mini-btn fin-btn-light"
                disabled={editInst.loading}
                onClick={() => setEditInst(null)}
              >
                <X size={16} />
              </button>
            </div>
            <form className="fin-formGrid" onSubmit={saveEditInstallment}>
              <div className="fin-field">
                <label>Monto de la cuota ({editInst.credit.currency})</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  onWheel={(e) => e.currentTarget.blur()}
                  value={editInst.amount}
                  onChange={(e) => setEditInst((prev) => ({ ...prev, amount: e.target.value }))}
                />
                {Number(editInst.installment.paid_amount) > 0 && (
                  <small className="fin-helpText">
                    Ya pagado: {money(editInst.installment.paid_amount, editInst.credit.currency)}
                  </small>
                )}
              </div>
              <div className="fin-field">
                <label>Vencimiento</label>
                <input
                  type="date"
                  value={editInst.dueDate}
                  onChange={(e) => setEditInst((prev) => ({ ...prev, dueDate: e.target.value }))}
                />
              </div>
              <div className="fin-field full">
                <label>Responsable (sesión activa)</label>
                <input readOnly value={actorName} />
              </div>
              <div className="fin-field full">
                <label>Motivo obligatorio</label>
                <textarea
                  required
                  minLength={8}
                  placeholder="Ej.: el banco actualizó la cuota por tasa variable..."
                  value={editInst.reason}
                  onChange={(e) => setEditInst((prev) => ({ ...prev, reason: e.target.value }))}
                />
              </div>
              <div className="fin-modalActions fin-field full">
                <button
                  type="button"
                  className="mini-btn fin-btn-light"
                  disabled={editInst.loading}
                  onClick={() => setEditInst(null)}
                >
                  Cancelar
                </button>
                <button type="submit" disabled={editInst.loading}>
                  {editInst.loading ? "Guardando..." : "Guardar cambios"}
                </button>
              </div>
            </form>
            <div className="fin-auditHistory">
              <h4>Historial de cambios de la cuota</h4>
              {auditLoading ? (
                <p>Cargando...</p>
              ) : auditRows.length ? (
                auditRows.map((row) => (
                  <div key={row.id} className="fin-auditHistoryItem">
                    <strong>
                      {row.edited_by_name} · {new Date(row.edited_at).toLocaleString("es-AR")}
                    </strong>
                    <p>{row.edit_reason}</p>
                    <small>
                      Monto {money(row.before_data?.amount, row.before_data?.currency || "ARS")} →{" "}
                      {money(row.after_data?.amount, row.after_data?.currency || "ARS")} · Vence{" "}
                      {formatDateAR(row.before_data?.due_date)} → {formatDateAR(row.after_data?.due_date)}
                    </small>
                  </div>
                ))
              ) : (
                <p>Sin cambios anteriores.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- Anular crédito ---------------- */}
      {cancelCredit && (
        <div className="fin-modalOverlay" onClick={() => !cancelCredit.loading && setCancelCredit(null)}>
          <div className="fin-modal fin-editAuditModal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Anular crédito</h3>
                <p>
                  {cancelCredit.credit.lender_name} · {money(cancelCredit.credit.total_amount, cancelCredit.credit.currency)}.
                  Solo para créditos cargados por error y sin pagos. No se borra: queda en la lista «Anulados».
                </p>
              </div>
            </div>
            <form className="fin-formGrid" onSubmit={confirmCancelCredit}>
              <div className="fin-field full">
                <label>Motivo obligatorio</label>
                <textarea
                  required
                  minLength={8}
                  value={cancelCredit.reason}
                  onChange={(e) => setCancelCredit((prev) => ({ ...prev, reason: e.target.value }))}
                />
              </div>
              <div className="fin-modalActions fin-field full">
                <button
                  type="button"
                  className="mini-btn fin-btn-light"
                  disabled={cancelCredit.loading}
                  onClick={() => setCancelCredit(null)}
                >
                  Volver
                </button>
                <button type="submit" className="mini-btn danger fin-ccDangerBtn" disabled={cancelCredit.loading}>
                  {cancelCredit.loading ? "Anulando..." : "Anular crédito"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
