import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, BadgeDollarSign, Eye, History, MoreVertical, Pencil, Repeat, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";
import { EMPTY_CHECK, money, statusTone, getCheckStatusLabel } from "../financeHelpers";
import CheckAlerts from "./CheckAlerts";
import CheckTimeline from "./CheckTimeline";
import RejectCheckModal from "./RejectCheckModal";
import ReplaceCheckModal from "./ReplaceCheckModal";
import { FORMAT_LABELS, OWN_FINISHED, THIRD_OPEN, DUE_DATE_MIN, buildCheckAlerts, dueDateMax, dueDateProblem, formatDateAR, todayAR } from "./checkUtils";
import "./FinanceChecks.css";

const CHECKS_LIST_LIMIT = 1000;
const todayString = () => {
  const d = new Date();
  const o = d.getTimezoneOffset();
  return new Date(d.getTime() - o * 60000).toISOString().slice(0, 10);
};
const currencyLabel = (c) => (c === "ARS" ? "Pesos" : c);
const sanitize = (v) =>
  String(v || "")
    .trim()
    .replace(/[%,()]/g, " ")
    .replace(/\s+/g, " ");
const getCheckKindLabel = (t) => (t === "own" ? "Cheque propio" : "Cheque de tercero");
const normalizeCheckTypeSearch = (v) => {
  const q = String(v || "")
    .toLowerCase()
    .trim();
  if (["propio", "propios", "cheque propio", "cheques propios"].includes(q)) return "own";
  if (["tercero", "terceros", "cheque tercero", "cheques terceros", "de tercero", "de terceros"].includes(q))
    return "third_party";
  return "";
};
const getCheckDateLabels = (t) =>
  t === "own"
    ? {
        issue: "Fecha de emisión",
        issueHelp: "Día en que emitiste el cheque.",
        due: "Fecha en que debe pagarse",
        dueHelp: "Día límite para cubrir el cheque. Se avisará desde 2 días antes.",
        payment: "Fecha de pago",
        paymentHelp: "Se completa al marcarlo como pagado.",
        entity: "Cuenta bancaria emisora",
        entityHelp: "Cuenta desde la que se debitará cuando lo marques como pagado.",
        bank: "Banco emisor",
      }
    : {
        issue: "Fecha que ingresó",
        issueHelp: "Día en que el cheque entró a la concesionaria.",
        due: "Fecha de pago / vencimiento",
        dueHelp: "Día desde el cual puede cobrarse o presentarse.",
        payment: "Fecha de cobro / pago",
        paymentHelp: "Opcional. Día en que quedó realmente acreditado.",
        entity: "Entidad asociada",
        entityHelp: "Caja o cuenta donde ingresará el dinero al cobrarlo.",
        bank: "Banco del cheque",
      };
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

export default function FinanceChecks() {
  const { dealershipId } = useDealership();
  const { user, profile } = useAuth();
  const [checks, setChecks] = useState([]),
    [banks, setBanks] = useState([]),
    [entities, setEntities] = useState([]);
  const [checkForm, setCheckForm] = useState(EMPTY_CHECK);
  const [checkSearch, setCheckSearch] = useState("");
  const [checkTypeFilter, setCheckTypeFilter] = useState("all");
  const [checkDueFrom, setCheckDueFrom] = useState("");
  const [checkDueTo, setCheckDueTo] = useState("");
  const [isSearchingChecks, setIsSearchingChecks] = useState(false);
  const [selectedCheck, setSelectedCheck] = useState(null);
  const [openCheckMenuId, setOpenCheckMenuId] = useState(null);
  const [checkMenuPosition, setCheckMenuPosition] = useState({ top: 0, left: 0 });
  const checkMenuRef = useRef(null);
  const checkMenuButtonRefs = useRef({});
  const [repeatCheckModal, setRepeatCheckModal] = useState({ open: false, savedForm: null });
  const [deliverCheckModal, setDeliverCheckModal] = useState({
    open: false,
    check: null,
    deliveredTo: "",
    loading: false,
  });
  const [checkToCash, setCheckToCash] = useState(null),
    [cashCheckEntityId, setCashCheckEntityId] = useState(""),
    [cashCheckDate, setCashCheckDate] = useState(todayString()),
    [cashCheckInterestPercent, setCashCheckInterestPercent] = useState("0"),
    [cashCheckNetAmount, setCashCheckNetAmount] = useState(""),
    [isCashingCheck, setIsCashingCheck] = useState(false);
  const [editCheck, setEditCheck] = useState(null);
  const [rejectModal, setRejectModal] = useState(null); // cheque que se está por rechazar
  const [replaceModal, setReplaceModal] = useState(null); // { check, accountId }
  const [timelineKey, setTimelineKey] = useState(0);
  const [alertRows, setAlertRows] = useState({ own: [], third: [] });
  const [checkAudit, setCheckAudit] = useState([]);
  const [checkAuditLoading, setCheckAuditLoading] = useState(false);
  const editCheckSavingRef = useRef(false);
  const checkEditLinked = (c) =>
    Boolean(c?.linked_movement_id) || ["cleared", "paid", "cancelled", "rejected", "endorsed"].includes(c?.status);
  const loadCheckAudit = async (checkId) => {
    if (!checkId || !dealershipId) return;
    setCheckAuditLoading(true);
    try {
      const { data, error } = await supabase
        .from("finance_record_edit_audit")
        .select("id,edited_at,edited_by_name,edit_reason,before_data,after_data")
        .eq("dealership_id", dealershipId)
        .eq("record_type", "check")
        .eq("record_id", checkId)
        .order("edited_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      setCheckAudit(data || []);
    } catch (e) {
      console.error(e);
      toast.error("No se pudo cargar el historial de ediciones");
    } finally {
      setCheckAuditLoading(false);
    }
  };
  const openEditCheck = (check) => {
    setOpenCheckMenuId(null);
    setEditCheck({
      id: check.id,
      original: check,
      number: check.number || "",
      amount: String(check.amount ?? ""),
      currency: check.currency || "ARS",
      bank_id: check.bank_id || "",
      entity_id: check.entity_id || "",
      issuer_name: check.issuer_name || "",
      issuer_document: check.issuer_document || "",
      holder_name: check.holder_name || "",
      received_date: check.received_date || "",
      due_date: check.due_date || "",
      deposit_date: check.deposit_date || "",
      concept: check.concept || "",
      notes: check.notes || "",
      reason: "",
      loading: false,
    });
    loadCheckAudit(check.id);
  };
  const saveEditedCheck = async (e) => {
    e.preventDefault();
    if (!editCheck || editCheckSavingRef.current) return;
    if (editCheck.reason.trim().length < 8) {
      toast.warning("Explicá el motivo (mínimo 8 caracteres)");
      return;
    }
    if (!editCheck.number.trim() || Number(editCheck.amount) <= 0 || !editCheck.due_date) {
      toast.warning("Completá número, monto y vencimiento");
      return;
    }
    const editDueProblem = dueDateProblem(editCheck.due_date);
    if (editDueProblem) {
      toast.warning(editDueProblem);
      return;
    }
    const keys = [
      "number",
      "amount",
      "currency",
      "bank_id",
      "entity_id",
      "issuer_name",
      "issuer_document",
      "holder_name",
      "received_date",
      "due_date",
      "deposit_date",
      "concept",
      "notes",
    ];
    if (
      !Number.isFinite(Number(editCheck.amount)) ||
      Number(editCheck.amount) <= 0 ||
      Math.abs(Number(editCheck.amount) * 100 - Math.round(Number(editCheck.amount) * 100)) > 1e-7
    ) {
      toast.warning("Monto inválido, hasta dos decimales");
      return;
    }
    const patch = {};
    keys.forEach((k) => {
      const next =
        k === "amount" ? Number(editCheck.amount) : k === "number" ? editCheck.number.trim() : (editCheck[k] ?? "");
      const original = editCheck.original?.[k];
      const changed =
        k === "amount" ? Number(next) !== Number(original) : String(next ?? "") !== String(original ?? "");
      if (changed) patch[k] = next;
    });
    if (!Object.keys(patch).length) {
      toast.warning("No modificaste ningún campo");
      return;
    }
    editCheckSavingRef.current = true;
    setEditCheck((prev) => ({ ...prev, loading: true }));
    try {
      const { error } = await supabase.rpc("finance_edit_check_v1", {
        p_check_id: editCheck.id,
        p_patch: patch,
        p_reason: editCheck.reason.trim(),
      });
      if (error) throw error;
      toast.success("Cheque actualizado y edición auditada");
      setEditCheck(null);
      setSelectedCheck(null);
      await refresh();
    } catch (err) {
      console.error(err);
      toast.error(err.message || "No se pudo editar el cheque");
      setEditCheck((prev) => ({ ...prev, loading: false }));
    } finally {
      editCheckSavingRef.current = false;
    }
  };
  const auditDiff = (entry) =>
    Object.entries(entry.after_data || {})
      .filter(([key, val]) => JSON.stringify(entry.before_data?.[key] ?? null) !== JSON.stringify(val))
      .map(([key, val]) => `${key}: ${String(entry.before_data?.[key] ?? "-")} → ${String(val ?? "-")}`)
      .join(" · ");
  const bankAccountEntities = useMemo(() => entities.filter((e) => e.entity_type === "bank_account"), [entities]);
  const labels = getCheckDateLabels(checkForm.check_type);

  const loadCatalogs = async () => {
    if (!dealershipId) return;
    const [b, e] = await Promise.all([
      supabase.from("finance_banks").select("id,name,short_name").eq("dealership_id", dealershipId).order("name"),
      supabase
        .from("finance_entities")
        .select("id,name,currency,current_balance,entity_type,bank_id")
        .eq("dealership_id", dealershipId)
        .order("name"),
    ]);
    if (b.error) throw b.error;
    if (e.error) throw e.error;
    setBanks(b.data || []);
    setEntities(e.data || []);
  };
  const loadChecks = async (
    rawSearch = "",
    typeFilter = checkTypeFilter,
    dueFrom = checkDueFrom,
    dueTo = checkDueTo,
  ) => {
    if (!dealershipId) return;
    const search = sanitize(rawSearch),
      searchType = normalizeCheckTypeSearch(search),
      finalType = searchType || typeFilter;
    try {
      setIsSearchingChecks(true);
      let q = supabase
        .from("finance_checks")
        .select(`*, bank:finance_banks(id,name), entity:finance_entities(id,name,currency)`)
        .eq("dealership_id", dealershipId)
        .order("due_date", { ascending: true })
        .limit(CHECKS_LIST_LIMIT);
      if (finalType && finalType !== "all") q = q.eq("check_type", finalType);
      if (dueFrom) q = q.gte("due_date", dueFrom);
      if (dueTo) q = q.lte("due_date", dueTo);
      if (search && !searchType) {
        const p = `%${search}%`;
        q = q.or(`number.ilike.${p},issuer_name.ilike.${p},holder_name.ilike.${p},concept.ilike.${p}`);
      }
      const { data, error } = await q;
      if (error) throw error;
      setChecks(data || []);
    } catch (e) {
      console.error(e);
      toast.error(e.message || "Error cargando cheques");
    } finally {
      setIsSearchingChecks(false);
    }
  };
  // Avisos: se leen aparte para que no dependan de los filtros de la lista.
  const loadAlerts = async () => {
    if (!dealershipId) return;
    const today = todayAR();
    const select = "*, bank:finance_banks(id,name), entity:finance_entities(id,name,currency)";
    try {
      const [own, third] = await Promise.all([
        supabase
          .from("finance_checks")
          .select(select)
          .eq("dealership_id", dealershipId)
          .eq("check_type", "own")
          .not("status", "in", `(${OWN_FINISHED.join(",")})`)
          .lt("due_date", today)
          .order("due_date", { ascending: true })
          .limit(CHECKS_LIST_LIMIT),
        supabase
          .from("finance_checks")
          .select(select)
          .eq("dealership_id", dealershipId)
          .eq("check_type", "third_party")
          .in("status", THIRD_OPEN)
          .lte("due_date", today)
          .order("due_date", { ascending: true })
          .limit(CHECKS_LIST_LIMIT),
      ]);
      if (own.error) throw own.error;
      if (third.error) throw third.error;
      setAlertRows({ own: own.data || [], third: third.data || [] });
    } catch (e) {
      console.error(e);
    }
  };
  const alerts = useMemo(() => buildCheckAlerts(alertRows.own, alertRows.third, todayAR()), [alertRows]);
  useEffect(() => {
    if (!dealershipId) return;
    setChecks([]);
    setBanks([]);
    setEntities([]);
    setCheckForm(EMPTY_CHECK);
    setAlertRows({ own: [], third: [] });
    loadChecks("", "all", "", "");
    loadAlerts();
    loadCatalogs().catch((e) => toast.error(e.message || "Error cargando bancos y cuentas"));
  }, [dealershipId]);

  const positionCheckMenu = (checkId) => {
    const button = checkMenuButtonRefs.current[checkId];
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const estimatedWidth = 214,
      estimatedHeight = 270,
      gap = 8;
    const safeLeft = Math.min(window.innerWidth - estimatedWidth - 12, Math.max(12, rect.right - estimatedWidth));
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpwards = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    setCheckMenuPosition({
      top: openUpwards ? Math.max(12, rect.top - estimatedHeight - gap) : rect.bottom + gap,
      left: safeLeft,
    });
  };
  const toggleCheckMenu = (checkId) => {
    if (openCheckMenuId === checkId) {
      setOpenCheckMenuId(null);
      return;
    }
    positionCheckMenu(checkId);
    setOpenCheckMenuId(checkId);
  };
  useEffect(() => {
    const handleClickOutside = (event) => {
      const clickedMenu = checkMenuRef.current?.contains(event.target);
      const clickedButton = Object.values(checkMenuButtonRefs.current).some(
        (button) => button && button.contains(event.target),
      );
      if (!clickedMenu && !clickedButton) setOpenCheckMenuId(null);
    };
    const handlePosition = () => {
      if (openCheckMenuId) positionCheckMenu(openCheckMenuId);
    };
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", handlePosition);
    window.addEventListener("scroll", handlePosition, true);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", handlePosition);
      window.removeEventListener("scroll", handlePosition, true);
    };
  }, [openCheckMenuId]);
  const refresh = () =>
    Promise.all([loadChecks(checkSearch, checkTypeFilter, checkDueFrom, checkDueTo), loadCatalogs(), loadAlerts()]);

  const createCheck = async (e) => {
    e.preventDefault();
    if (!checkForm.number.trim() || !checkForm.amount || !checkForm.due_date) {
      toast.warning("Completá número, monto y fecha de pago/vencimiento");
      return;
    }
    const dueProblem = dueDateProblem(checkForm.due_date);
    if (dueProblem) {
      toast.warning(dueProblem);
      return;
    }
    if (checkForm.check_type === "own" && (!checkForm.bank_id || !checkForm.entity_id)) {
      toast.warning("Para cheques propios seleccioná el banco y la cuenta emisora");
      return;
    }
    try {
      const own = checkForm.check_type === "own";
      const { error } = await supabase.from("finance_checks").insert({
        dealership_id: dealershipId,
        check_type: checkForm.check_type,
        bank_id: checkForm.bank_id || null,
        entity_id: checkForm.entity_id || null,
        number: checkForm.number.trim(),
        amount: Number(checkForm.amount),
        currency: checkForm.currency,
        issuer_name: own ? profile?.name || user?.email || "Concesionaria" : checkForm.issuer_name?.trim() || null,
        issuer_document: checkForm.issuer_document?.trim() || null,
        holder_name: checkForm.holder_name?.trim() || null,
        received_date: checkForm.received_date || todayString(),
        due_date: checkForm.due_date,
        deposit_date: own ? null : checkForm.deposit_date || null,
        payment_date: null,
        concept: checkForm.concept?.trim() || null,
        notes: checkForm.notes?.trim() || null,
        status: own ? "delivered" : "pending",
        format: checkForm.format || null,
      });
      if (error) throw error;
      toast.success(
        own ? "Cheque propio registrado como egreso pendiente" : "Cheque de tercero registrado como ingreso pendiente",
      );
      setRepeatCheckModal({
        open: true,
        savedForm: { ...checkForm, number: "", payment_date: "", status: own ? "delivered" : "pending" },
      });
      await refresh();
    } catch (e) {
      toast.error(e.message || "Error guardando cheque");
    }
  };
  const updateCheckStatus = (check, status) =>
    toast("¿Actualizar estado del cheque?", {
      description: `Cheque ${check.number} → ${getCheckStatusLabel(status)}`,
      action: {
        label: "Confirmar",
        onClick: async () => {
          try {
            const payload = { status };
            if (status === "to_deposit" && !check.deposit_date) payload.deposit_date = todayString();
            const { error } = await supabase
              .from("finance_checks")
              .update(payload)
              .eq("id", check.id)
              .eq("dealership_id", dealershipId);
            if (error) throw error;
            toast.success("Cheque actualizado");
            await refresh();
          } catch (e) {
            toast.error(e.message || "Error actualizando cheque");
          }
        },
      },
      cancel: { label: "Cancelar" },
    });
  const deleteCheck = async (check) => {
    // Un rechazado solo se borra si ya no queda deuda abierta de ese rechazo (C-36). La base lo vuelve a controlar.
    if (check.status === "rejected") {
      try {
        const [acc, exp] = await Promise.all([
          check.rejection_current_account_id
            ? supabase
                .from("finance_current_accounts")
                .select("status,balance_amount")
                .eq("id", check.rejection_current_account_id)
                .eq("dealership_id", dealershipId)
                .maybeSingle()
            : { data: null, error: null },
          check.rejection_supplier_expense_id
            ? supabase
                .from("finance_supplier_expenses")
                .select("status,balance_amount")
                .eq("id", check.rejection_supplier_expense_id)
                .eq("dealership_id", dealershipId)
                .maybeSingle()
            : { data: null, error: null },
        ]);
        if (acc.error || exp.error) throw acc.error || exp.error;
        const clientDebt = acc.data && acc.data.status === "open" && Number(acc.data.balance_amount) > 0;
        const supplierDebt =
          exp.data && !["paid", "cancelled"].includes(exp.data.status) && Number(exp.data.balance_amount) > 0;
        if (clientDebt || supplierDebt) {
          toast.warning(
            `El cheque ${check.number} está rechazado y todavía tiene una deuda abierta (${[clientDebt && "del cliente", supplierDebt && "con el proveedor"].filter(Boolean).join(" y ")}). Primero cobrá o pagá esa deuda.`,
          );
          return;
        }
      } catch (e) {
        toast.error(e.message || "No se pudo revisar la deuda del cheque");
        return;
      }
    }
    toast("¿Eliminar cheque?", {
      description:
        check.status === "rejected"
          ? `Cheque ${check.number} (rechazado, sin deuda abierta). Se borra también su recorrido. Esta acción no se puede deshacer.`
          : `Cheque ${check.number}. Esta acción no se puede deshacer.`,
      action: {
        label: "Eliminar",
        onClick: async () => {
          try {
            const { data, error } = await supabase
              .from("finance_checks")
              .delete()
              .eq("id", check.id)
              .eq("dealership_id", dealershipId)
              .select("id");
            if (error) throw error;
            if (!data || data.length === 0) throw new Error("No tenés permiso para eliminar este cheque");
            if (selectedCheck?.id === check.id) setSelectedCheck(null);
            toast.success("Cheque eliminado");
            await refresh();
          } catch (e) {
            toast.error(e.message || "Error eliminando cheque");
          }
        },
      },
      cancel: { label: "Cancelar" },
    });
  };
  const confirmDeliverCheck = async () => {
    const c = deliverCheckModal.check,
      to = deliverCheckModal.deliveredTo.trim();
    if (!c) return;
    if (!to) {
      toast.warning("Indicá el proveedor al que se entregó el cheque");
      return;
    }
    setDeliverCheckModal((p) => ({ ...p, loading: true }));
    try {
      const { error } = await supabase
        .from("finance_checks")
        .update({ status: "endorsed", delivered_to: to, delivered_at: todayString() })
        .eq("id", c.id)
        .eq("dealership_id", dealershipId);
      if (error) throw error;
      toast.success("Cheque marcado como entregado a proveedor");
      setDeliverCheckModal({ open: false, check: null, deliveredTo: "", loading: false });
      await refresh();
    } catch (e) {
      toast.error(e.message || "Error entregando cheque");
      setDeliverCheckModal((p) => ({ ...p, loading: false }));
    }
  };
  const payOwnCheck = (check) => {
    if (!check.entity_id) {
      toast.warning("Este cheque propio no tiene cuenta bancaria emisora asociada");
      return;
    }
    const entity = entities.find((e) => e.id === check.entity_id);
    toast("¿Confirmar pago del cheque propio?", {
      description: `Se debitará ${money(check.amount, check.currency)} de ${entity?.name || "la cuenta emisora"}.`,
      action: {
        label: "Confirmar pago",
        onClick: async () => {
          try {
            const date = todayString();
            const { data: m, error: me } = await supabase
              .from("finance_movements")
              .insert({
                dealership_id: dealershipId,
                entity_id: check.entity_id,
                movement_type: "expense",
                direction: "out",
                status: "posted",
                settlement_status: "settled",
                settlement_label: "pago",
                affects_balance: true,
                due_date: check.due_date || null,
                settled_at: date,
                concept: `Pago cheque propio ${check.number}`,
                category: "cheques propios",
                amount: Number(check.amount),
                currency: check.currency,
                movement_date: date,
                counterpart_name: check.holder_name || check.issuer_name || null,
                counterpart_type: "cheque_propio",
                reference: check.number,
                source_module: "checks",
                source_table: "finance_checks",
                source_id: check.id,
                created_by: user?.id || null,
                created_by_name: profile?.name || user?.email || "Usuario",
              })
              .select("id")
              .single();
            if (me) throw me;
            const { error: ce } = await supabase
              .from("finance_checks")
              .update({ status: "paid", payment_date: date, linked_movement_id: m?.id || null })
              .eq("id", check.id)
              .eq("dealership_id", dealershipId);
            if (ce) throw ce;
            toast.success("Cheque propio pagado y debitado correctamente");
            await refresh();
          } catch (e) {
            toast.error(e.message || "Error pagando cheque propio");
          }
        },
      },
      cancel: { label: "Cancelar" },
    });
  };
  const openCash = (c) => {
    setCheckToCash(c);
    setCashCheckEntityId(c.entity_id || "");
    setCashCheckDate(todayString());
    setCashCheckInterestPercent("0");
    setCashCheckNetAmount(String(Number(c.amount || 0)));
    setOpenCheckMenuId(null);
  };
  const closeCash = () => {
    if (isCashingCheck) return;
    setCheckToCash(null);
    setCashCheckEntityId("");
    setCashCheckDate(todayString());
    setCashCheckInterestPercent("0");
    setCashCheckNetAmount("");
  };
  const changeInterest = (v) => {
    const n = v.replace(",", ".");
    setCashCheckInterestPercent(n);
    if (!checkToCash) return;
    const gross = Number(checkToCash.amount || 0),
      pct = Number(n || 0);
    if (Number.isFinite(pct)) setCashCheckNetAmount(Math.max(gross - gross * (pct / 100), 0).toFixed(2));
  };
  const confirmCash = async () => {
    if (!checkToCash || isCashingCheck) return;
    if (!cashCheckEntityId || !cashCheckDate) {
      toast.warning("Seleccioná cuenta/caja y fecha de cobro");
      return;
    }
    const entity = entities.find((e) => e.id === cashCheckEntityId),
      gross = Number(checkToCash.amount || 0),
      pct = Number(cashCheckInterestPercent || 0),
      net = Number(cashCheckNetAmount);
    if (!entity || entity.currency !== checkToCash.currency) {
      toast.warning("La moneda de la entidad debe coincidir con la del cheque");
      return;
    }
    if (!Number.isFinite(pct) || pct < 0 || pct > 100 || !Number.isFinite(net) || net < 0 || net > gross) {
      toast.warning("Revisá porcentaje y monto final");
      return;
    }
    const discount = Number((gross - net).toFixed(2)),
      calc = Number((gross * (pct / 100)).toFixed(2)),
      manual = Math.abs(discount - calc) > 0.01,
      pair = crypto.randomUUID();
    try {
      setIsCashingCheck(true);
      const base = {
        dealership_id: dealershipId,
        entity_id: cashCheckEntityId,
        status: "posted",
        settlement_status: "settled",
        settlement_label: "Cobrado",
        affects_balance: true,
        settled_at: cashCheckDate,
        currency: checkToCash.currency,
        movement_date: cashCheckDate,
        counterpart_name: checkToCash.issuer_name || checkToCash.holder_name || null,
        counterpart_type: "cheque",
        reference: checkToCash.number,
        source_module: "checks",
        source_table: "finance_checks",
        source_id: checkToCash.id,
        transfer_pair_id: pair,
        created_by: user?.id || null,
        created_by_name: profile?.name || user?.email || "Usuario",
      };
      const payload = [
        {
          ...base,
          movement_type: "income",
          direction: "in",
          concept: `Cobro nominal cheque ${checkToCash.number}`,
          category: "cheques",
          amount: gross,
        },
      ];
      if (discount > 0)
        payload.push({
          ...base,
          movement_type: "expense",
          direction: "out",
          settlement_label: "Pagado",
          concept: manual
            ? `Interés/costo cheque ${checkToCash.number} · ${pct}% informado · monto final ajustado`
            : `Interés/costo cheque ${checkToCash.number} · ${pct}%`,
          category: "intereses_cheques",
          expense_kind: "occasional",
          expense_scope: "agency",
          amount: discount,
        });
      const { data: ms, error: me } = await supabase.from("finance_movements").insert(payload).select("id,direction");
      if (me) throw me;
      const income = (ms || []).find((m) => m.direction === "in");
      const detail = [
        `Cobro del cheque: ${cashCheckDate}`,
        `Valor nominal: ${gross}`,
        `Interés informado: ${pct}%`,
        `Costo descontado: ${discount}`,
        `Monto neto recibido: ${net}`,
        manual ? "Monto neto corregido manualmente" : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const { error: ce } = await supabase
        .from("finance_checks")
        .update({
          status: "cleared",
          payment_date: cashCheckDate,
          entity_id: cashCheckEntityId,
          linked_movement_id: income?.id || null,
          notes: checkToCash.notes?.trim() ? `${checkToCash.notes.trim()}\n${detail}` : detail,
        })
        .eq("id", checkToCash.id)
        .eq("dealership_id", dealershipId);
      if (ce) throw ce;
      toast.success(
        discount > 0
          ? `Cheque cobrado: ingresaron ${money(net, checkToCash.currency)} netos`
          : "Cheque cobrado y acreditado correctamente",
      );
      closeCash();
      await refresh();
    } catch (e) {
      toast.error(e.message || "Error cobrando cheque");
    } finally {
      setIsCashingCheck(false);
    }
  };
  const clearFilters = async () => {
    setCheckSearch("");
    setCheckTypeFilter("all");
    setCheckDueFrom("");
    setCheckDueTo("");
    await loadChecks("", "all", "", "");
  };
  const closed = (c) => ["cleared", "paid", "cancelled", "rejected", "endorsed"].includes(c.status);
  return (
    <>
      <div className="fin-verticalView fin-checksView">
        <div className="fin-panel">
          <SectionTitle
            icon={BadgeDollarSign}
            title="Registrar cheque"
            description="Los cheques de tercero quedan como ingreso a cobrar. Los propios quedan como egreso pendiente y se debitan al marcarlos como pagados."
          />
          <form onSubmit={createCheck} className="fin-formGrid">
            <div className="fin-field">
              <label>Tipo de cheque</label>
              <select
                value={checkForm.check_type}
                onChange={(e) => setCheckForm({ ...checkForm, check_type: e.target.value, entity_id: "", bank_id: "" })}
              >
                <option value="third_party">Cheque de tercero · ingreso</option>
                <option value="own">Cheque propio · egreso</option>
              </select>
            </div>
            <div className="fin-field">
              <label>{labels.bank}</label>
              <select
                value={checkForm.bank_id}
                onChange={(e) => setCheckForm({ ...checkForm, bank_id: e.target.value })}
              >
                <option value="">Seleccionar banco</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="fin-field">
              <label>{labels.entity}</label>
              <select
                value={checkForm.entity_id}
                onChange={(e) => setCheckForm({ ...checkForm, entity_id: e.target.value })}
              >
                <option value="">
                  {checkForm.check_type === "own" ? "Seleccionar cuenta emisora" : "Sin entidad"}
                </option>
                {(checkForm.check_type === "own" ? bankAccountEntities : entities).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {currencyLabel(e.currency)}
                  </option>
                ))}
              </select>
              <small className="fin-helpText">{labels.entityHelp}</small>
            </div>
            <div className="fin-field">
              <label>Número de cheque</label>
              <input
                value={checkForm.number}
                onChange={(e) => setCheckForm({ ...checkForm, number: e.target.value })}
              />
            </div>
            <div className="fin-field">
              <label>Monto</label>
              <input
                type="number"
                value={checkForm.amount}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => setCheckForm({ ...checkForm, amount: e.target.value })}
              />
            </div>
            <div className="fin-field">
              <label>Moneda</label>
              <select
                value={checkForm.currency}
                onChange={(e) => setCheckForm({ ...checkForm, currency: e.target.value })}
              >
                <option value="ARS">Pesos</option>
                <option value="USD">USD</option>
              </select>
            </div>
            {checkForm.check_type === "third_party" && (
              <>
                <div className="fin-field">
                  <label>Quién lo emitió</label>
                  <input
                    value={checkForm.issuer_name}
                    onChange={(e) => setCheckForm({ ...checkForm, issuer_name: e.target.value })}
                  />
                </div>
                <div className="fin-field">
                  <label>Documento emisor</label>
                  <input
                    value={checkForm.issuer_document}
                    onChange={(e) => setCheckForm({ ...checkForm, issuer_document: e.target.value })}
                  />
                </div>
              </>
            )}
            <div className="fin-field">
              <label>{checkForm.check_type === "own" ? "Beneficiario" : "Titular o Endosante"}</label>
              <input
                value={checkForm.holder_name}
                onChange={(e) => setCheckForm({ ...checkForm, holder_name: e.target.value })}
              />
            </div>
            <div className="fin-field">
              <label>{labels.issue}</label>
              <input
                type="date"
                value={checkForm.received_date}
                onChange={(e) => setCheckForm({ ...checkForm, received_date: e.target.value })}
              />
              <small className="fin-helpText">{labels.issueHelp}</small>
            </div>
            <div className="fin-field">
              <label>{labels.due}</label>
              <input
                type="date"
                min={DUE_DATE_MIN}
                max={dueDateMax()}
                value={checkForm.due_date}
                onChange={(e) => setCheckForm({ ...checkForm, due_date: e.target.value })}
              />
              <small className="fin-helpText">{labels.dueHelp}</small>
            </div>
            {checkForm.check_type === "third_party" && (
              <div className="fin-field">
                <label>Fecha de depósito</label>
                <input
                  type="date"
                  value={checkForm.deposit_date}
                  onChange={(e) => setCheckForm({ ...checkForm, deposit_date: e.target.value })}
                />
              </div>
            )}
            <div className="fin-field">
              <label>{labels.payment}</label>
              <input
                type="date"
                value={checkForm.payment_date}
                onChange={(e) => setCheckForm({ ...checkForm, payment_date: e.target.value })}
              />
              <small className="fin-helpText">{labels.paymentHelp}</small>
            </div>
            <div className="fin-field full">
              <label>Concepto</label>
              <input
                value={checkForm.concept}
                onChange={(e) => setCheckForm({ ...checkForm, concept: e.target.value })}
              />
            </div>
            <div className="fin-field full">
              <label>Notas</label>
              <textarea
                value={checkForm.notes}
                onChange={(e) => setCheckForm({ ...checkForm, notes: e.target.value })}
              />
            </div>
            <div className="fin-field">
              <label>Físico o eCheq</label>
              <select
                value={checkForm.format || ""}
                onChange={(e) => setCheckForm({ ...checkForm, format: e.target.value })}
              >
                <option value="">Sin indicar</option>
                <option value="physical">Cheque físico (papel)</option>
                <option value="echeq">eCheq (electrónico)</option>
              </select>
              <small className="fin-helpText">Es solo para distinguirlos. No cambia cómo se cuenta la plata.</small>
            </div>
            <button type="submit">Guardar cheque</button>
          </form>
        </div>
        <CheckAlerts
          alerts={alerts}
          onOpen={(c) => {
            setSelectedCheck(c);
            loadCheckAudit(c.id);
          }}
        />
        <div className="fin-panel fin-checks-list-panel">
          <SectionTitle
            icon={BadgeDollarSign}
            title="Cheques registrados"
            description="Lista limitada para agilidad del sistema. Buscá por número, emisor, titular/endosante o concepto."
          />
          <form
            className="fin-searchBox fin-checkFilters"
            onSubmit={(e) => {
              e.preventDefault();
              loadChecks(checkSearch, checkTypeFilter, checkDueFrom, checkDueTo);
            }}
          >
            <input
              value={checkSearch}
              onChange={(e) => setCheckSearch(e.target.value)}
              placeholder="Buscar por número, emisor, titular, concepto, propio o tercero..."
            />
            <select
              value={checkTypeFilter}
              onChange={(e) => {
                setCheckTypeFilter(e.target.value);
                loadChecks(checkSearch, e.target.value, checkDueFrom, checkDueTo);
              }}
            >
              <option value="all">Todos los cheques</option>
              <option value="own">Cheques propios</option>
              <option value="third_party">Cheques de terceros</option>
            </select>
            <input
              type="date"
              value={checkDueFrom}
              onChange={(e) => {
                setCheckDueFrom(e.target.value);
                loadChecks(checkSearch, checkTypeFilter, e.target.value, checkDueTo);
              }}
            />
            <input
              type="date"
              value={checkDueTo}
              onChange={(e) => {
                setCheckDueTo(e.target.value);
                loadChecks(checkSearch, checkTypeFilter, checkDueFrom, e.target.value);
              }}
            />
            <button className="mini-btn" disabled={isSearchingChecks}>
              {isSearchingChecks ? "Buscando..." : "Buscar"}
            </button>
            <button type="button" className="mini-btn fin-btn-light" onClick={clearFilters}>
              Limpiar
            </button>
          </form>
          <div className="fin-tableWrap large fin-checks-tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Número</th>
                  <th>Tipo</th>
                  <th>Banco</th>
                  <th>Ingreso</th>
                  <th>Vence</th>
                  <th>Monto</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {checks.length === 0 && (
                  <tr>
                    <td colSpan="8">No hay cheques para mostrar.</td>
                  </tr>
                )}
                {checks.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.number}
                      {c.format && (
                        <span className={`fin-chkTag ${c.format}`}>{FORMAT_LABELS[c.format] || c.format}</span>
                      )}
                      {c.replaces_check_id && <span className="fin-chkTag link">Reemplazo</span>}
                    </td>
                    <td>{getCheckKindLabel(c.check_type)}</td>
                    <td>{c.bank?.name || "-"}</td>
                    <td>{formatDateAR(c.received_date)}</td>
                    <td>{formatDateAR(c.due_date)}</td>
                    <td>{money(c.amount, c.currency)}</td>
                    <td>
                      <span className={`status-badge ${statusTone(c.status)}`}>{getCheckStatusLabel(c.status)}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        ref={(el) => {
                          checkMenuButtonRefs.current[c.id] = el;
                        }}
                        className="mini-btn fin-actionsBtn"
                        onClick={() => toggleCheckMenu(c.id)}
                      >
                        <MoreVertical size={14} /> Acciones
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {openCheckMenuId &&
        (() => {
          const check = checks.find((item) => item.id === openCheckMenuId);
          if (!check) return null;
          const isClosed = closed(check);
          const isOwn = check.check_type === "own";
          return (
            <div
              ref={checkMenuRef}
              className="fin-checkMenu fin-checkMenu-floating"
              style={{ top: checkMenuPosition.top, left: checkMenuPosition.left }}
            >
              {!isClosed && (
                <>
                  {!isOwn ? (
                    <>
                      <button
                        type="button"
                        className="fin-checkMenuItem"
                        onClick={() => {
                          updateCheckStatus(check, "in_portfolio");
                          setOpenCheckMenuId(null);
                        }}
                      >
                        En cartera
                      </button>
                      <button
                        type="button"
                        className="fin-checkMenuItem"
                        onClick={() => {
                          updateCheckStatus(check, "to_deposit");
                          setOpenCheckMenuId(null);
                        }}
                      >
                        A depositar
                      </button>
                      <button type="button" className="fin-checkMenuItem" onClick={() => openCash(check)}>
                        Cobrar
                      </button>
                      {["pending", "in_portfolio", "to_deposit"].includes(check.status) && (
                        <button
                          type="button"
                          className="fin-checkMenuItem"
                          onClick={() => {
                            setDeliverCheckModal({
                              open: true,
                              check,
                              deliveredTo: check.delivered_to || "",
                              loading: false,
                            });
                            setOpenCheckMenuId(null);
                          }}
                        >
                          Entregado a proveedor
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="fin-checkMenuItem"
                      onClick={() => {
                        payOwnCheck(check);
                        setOpenCheckMenuId(null);
                      }}
                    >
                      Marcar pagado
                    </button>
                  )}
                </>
              )}
              {!["rejected", "cancelled"].includes(check.status) && (
                <button
                  type="button"
                  className="fin-checkMenuItem danger"
                  onClick={() => {
                    setRejectModal(check);
                    setOpenCheckMenuId(null);
                  }}
                >
                  <Ban size={14} /> Rechazado
                </button>
              )}
              {check.status === "rejected" &&
                !isOwn &&
                check.currency === "ARS" &&
                check.rejection_current_account_id && (
                  <button
                    type="button"
                    className="fin-checkMenuItem"
                    onClick={() => {
                      setReplaceModal({ check, accountId: check.rejection_current_account_id });
                      setOpenCheckMenuId(null);
                    }}
                  >
                    <Repeat size={14} /> Cargar reemplazo
                  </button>
                )}
              <button type="button" className="fin-checkMenuItem" onClick={() => openEditCheck(check)}>
                <Pencil size={14} /> Editar datos y monto
              </button>
              <button
                type="button"
                className="fin-checkMenuItem"
                onClick={() => {
                  setSelectedCheck(check);
                  setOpenCheckMenuId(null);
                  loadCheckAudit(check.id);
                }}
              >
                <Eye size={14} /> Ver detalle y recorrido
              </button>
              <button
                type="button"
                className="fin-checkMenuItem danger"
                onClick={() => {
                  deleteCheck(check);
                  setOpenCheckMenuId(null);
                }}
              >
                <Trash2 size={14} /> Eliminar
              </button>
            </div>
          );
        })()}
      {selectedCheck && (
        <div className="fin-modalOverlay" onClick={() => setSelectedCheck(null)}>
          <div className="fin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <h3>Detalle del cheque</h3>
              <button className="mini-btn" onClick={() => setSelectedCheck(null)}>
                Cerrar
              </button>
            </div>
            <div className="fin-detailGrid">
              <div>
                <strong>Número:</strong> {selectedCheck.number}
              </div>
              <div>
                <strong>Tipo:</strong> {getCheckKindLabel(selectedCheck.check_type)}
              </div>
              <div>
                <strong>Banco:</strong> {selectedCheck.bank?.name || "-"}
              </div>
              <div>
                <strong>Entidad asociada:</strong> {selectedCheck.entity?.name || "-"}
              </div>
              <div>
                <strong>Monto:</strong> {money(selectedCheck.amount, selectedCheck.currency)}
              </div>
              <div>
                <strong>Estado:</strong> {getCheckStatusLabel(selectedCheck.status)}
              </div>
              {selectedCheck.status === "endorsed" && (
                <>
                  <div>
                    <strong>Entregado a:</strong> {selectedCheck.delivered_to || "-"}
                  </div>
                  <div>
                    <strong>Fecha entrega:</strong> {formatDateAR(selectedCheck.delivered_at)}
                  </div>
                </>
              )}
              <div>
                <strong>Emisor:</strong> {selectedCheck.issuer_name || "-"}
              </div>
              <div>
                <strong>Documento:</strong> {selectedCheck.issuer_document || "-"}
              </div>
              <div>
                <strong>Titular / Endosante:</strong> {selectedCheck.holder_name || "-"}
              </div>
              <div>
                <strong>Fecha ingreso/emisión:</strong> {formatDateAR(selectedCheck.received_date)}
              </div>
              <div>
                <strong>Vencimiento:</strong> {formatDateAR(selectedCheck.due_date)}
              </div>
              <div>
                <strong>Depósito:</strong> {formatDateAR(selectedCheck.deposit_date)}
              </div>
              <div>
                <strong>Pago/cobro:</strong> {formatDateAR(selectedCheck.payment_date)}
              </div>
              <div className="full">
                <strong>Concepto:</strong> {selectedCheck.concept || "-"}
              </div>
              <div className="full">
                <strong>Notas:</strong> {selectedCheck.notes || "-"}
              </div>
            </div>
            {selectedCheck.status === "rejected" && (
              <div className="fin-chkRejectedInfo">
                <strong>Cheque rechazado el {formatDateAR(selectedCheck.rejection_date)}</strong>
                <p>Motivo: {selectedCheck.rejection_reason || "-"}</p>
                <p>Un cheque rechazado no se puede borrar ni volver atrás.</p>
              </div>
            )}
            {selectedCheck.format && (
              <p className="fin-chkTimelineNote">
                Formato: {FORMAT_LABELS[selectedCheck.format] || selectedCheck.format}
              </p>
            )}
            <div className="fin-chkDetailSection">
              <h4>
                <History size={16} /> Recorrido del cheque
              </h4>
              <CheckTimeline check={selectedCheck} dealershipId={dealershipId} refreshKey={timelineKey} />
            </div>
            <div className="fin-auditHistory">
              <h4>Historial de ediciones</h4>
              {checkAuditLoading ? (
                <p>Cargando...</p>
              ) : checkAudit.length ? (
                checkAudit.map((entry) => (
                  <div className="fin-auditHistoryItem" key={entry.id}>
                    <strong>
                      {entry.edited_by_name} · {new Date(entry.edited_at).toLocaleString("es-AR")}
                    </strong>
                    <p>{entry.edit_reason}</p>
                    <small>{auditDiff(entry)}</small>
                  </div>
                ))
              ) : (
                <p>Sin modificaciones registradas.</p>
              )}
            </div>
          </div>
        </div>
      )}
      {editCheck && (
        <div className="fin-modalOverlay" onClick={() => !editCheck.loading && setEditCheck(null)}>
          <div className="fin-modal fin-editAuditModal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Editar cheque {editCheck.original?.number}</h3>
                <p>
                  Se guardarán los valores anteriores, el usuario y el motivo. No modifica automáticamente movimientos
                  ya asentados.
                </p>
              </div>
              <button
                type="button"
                className="mini-btn fin-btn-light"
                disabled={editCheck.loading}
                onClick={() => setEditCheck(null)}
              >
                Cerrar
              </button>
            </div>
            {checkEditLinked(editCheck.original) && (
              <p className="fin-editAuditWarning">
                Cheque liquidado o cerrado: número, monto, moneda, banco y entidad están protegidos porque pueden
                existir movimientos asociados.
              </p>
            )}
            <form onSubmit={saveEditedCheck} className="fin-formGrid">
              <div className="fin-field">
                <label>Número</label>
                <input
                  disabled={editCheck.loading || checkEditLinked(editCheck.original)}
                  value={editCheck.number}
                  onChange={(e) => setEditCheck((v) => ({ ...v, number: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Monto</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  disabled={editCheck.loading || checkEditLinked(editCheck.original)}
                  value={editCheck.amount}
                  onChange={(e) => setEditCheck((v) => ({ ...v, amount: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Moneda</label>
                <select
                  disabled={editCheck.loading || checkEditLinked(editCheck.original)}
                  value={editCheck.currency}
                  onChange={(e) => setEditCheck((v) => ({ ...v, currency: e.target.value, entity_id: "" }))}
                >
                  <option value="ARS">ARS</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div className="fin-field">
                <label>Banco</label>
                <select
                  disabled={editCheck.loading || checkEditLinked(editCheck.original)}
                  value={editCheck.bank_id}
                  onChange={(e) => setEditCheck((v) => ({ ...v, bank_id: e.target.value }))}
                >
                  <option value="">Sin banco</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fin-field full">
                <label>Cuenta asociada</label>
                <select
                  disabled={editCheck.loading || checkEditLinked(editCheck.original)}
                  value={editCheck.entity_id}
                  onChange={(e) => setEditCheck((v) => ({ ...v, entity_id: e.target.value }))}
                >
                  <option value="">Sin entidad</option>
                  {entities
                    .filter(
                      (ent) =>
                        ent.currency === editCheck.currency &&
                        (editCheck.original?.check_type !== "own" || ent.entity_type === "bank_account"),
                    )
                    .map((ent) => (
                      <option key={ent.id} value={ent.id}>
                        {ent.name} · {ent.currency}
                      </option>
                    ))}
                </select>
              </div>
              <div className="fin-field">
                <label>Fecha ingreso / emisión</label>
                <input
                  type="date"
                  value={editCheck.received_date}
                  onChange={(e) => setEditCheck((v) => ({ ...v, received_date: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Vencimiento</label>
                <input
                  type="date"
                  min={DUE_DATE_MIN}
                  max={dueDateMax()}
                  value={editCheck.due_date}
                  onChange={(e) => setEditCheck((v) => ({ ...v, due_date: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Fecha depósito</label>
                <input
                  type="date"
                  value={editCheck.deposit_date}
                  onChange={(e) => setEditCheck((v) => ({ ...v, deposit_date: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Emisor</label>
                <input
                  value={editCheck.issuer_name}
                  onChange={(e) => setEditCheck((v) => ({ ...v, issuer_name: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Documento emisor</label>
                <input
                  value={editCheck.issuer_document}
                  onChange={(e) => setEditCheck((v) => ({ ...v, issuer_document: e.target.value }))}
                />
              </div>
              <div className="fin-field">
                <label>Titular / endosante</label>
                <input
                  value={editCheck.holder_name}
                  onChange={(e) => setEditCheck((v) => ({ ...v, holder_name: e.target.value }))}
                />
              </div>
              <div className="fin-field full">
                <label>Concepto</label>
                <input
                  value={editCheck.concept}
                  onChange={(e) => setEditCheck((v) => ({ ...v, concept: e.target.value }))}
                />
              </div>
              <div className="fin-field full">
                <label>Notas</label>
                <textarea
                  value={editCheck.notes}
                  onChange={(e) => setEditCheck((v) => ({ ...v, notes: e.target.value }))}
                />
              </div>
              <div className="fin-field full">
                <label>Responsable de la modificación (sesión activa)</label>
                <input readOnly value={profile?.name || profile?.full_name || user?.email || "Usuario autenticado"} />
              </div>
              <div className="fin-field full">
                <label>Motivo obligatorio de la modificación</label>
                <textarea
                  required
                  minLength={8}
                  placeholder="Indicá por qué se corrigió el cheque"
                  value={editCheck.reason}
                  onChange={(e) => setEditCheck((v) => ({ ...v, reason: e.target.value }))}
                />
                <small>Usuario registrado automáticamente por tu sesión.</small>
              </div>
              <div className="fin-modalActions fin-field full">
                <button
                  type="button"
                  className="mini-btn fin-btn-light"
                  disabled={editCheck.loading}
                  onClick={() => setEditCheck(null)}
                >
                  Cancelar
                </button>
                <button type="submit" className="mini-btn" disabled={editCheck.loading}>
                  {editCheck.loading ? "Guardando..." : "Guardar corrección"}
                </button>
              </div>
            </form>
            <div className="fin-auditHistory">
              <h4>Historial de modificaciones</h4>
              {checkAuditLoading ? (
                <p>Cargando...</p>
              ) : checkAudit.length === 0 ? (
                <p>Sin modificaciones previas.</p>
              ) : (
                checkAudit.map((entry) => (
                  <div className="fin-auditHistoryItem" key={entry.id}>
                    <strong>
                      {entry.edited_by_name} · {new Date(entry.edited_at).toLocaleString("es-AR")}
                    </strong>
                    <p>{entry.edit_reason}</p>
                    <small>{auditDiff(entry)}</small>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      {deliverCheckModal.open && (
        <div className="fin-modalOverlay">
          <div className="fin-modal fin-deliverCheckModal">
            <div className="fin-modalHeader">
              <div>
                <h3>Entregar cheque a proveedor</h3>
                <p>Registrá a quién se entrega este cheque para mantener la trazabilidad.</p>
              </div>
            </div>
            <div className="fin-deliverCheckBox">
              <div>
                <span>Cheque</span>
                <strong>{deliverCheckModal.check?.number}</strong>
              </div>
              <div>
                <span>Importe</span>
                <strong>{money(deliverCheckModal.check?.amount, deliverCheckModal.check?.currency)}</strong>
              </div>
            </div>
            <div className="fin-field full">
              <label>Proveedor al que se entrega</label>
              <input
                autoFocus
                value={deliverCheckModal.deliveredTo}
                onChange={(e) => setDeliverCheckModal((p) => ({ ...p, deliveredTo: e.target.value }))}
              />
            </div>
            <div className="fin-modalActions">
              <button
                className="fin-btn-light"
                onClick={() => setDeliverCheckModal({ open: false, check: null, deliveredTo: "", loading: false })}
              >
                Cancelar
              </button>
              <button className="mini-btn" disabled={deliverCheckModal.loading} onClick={confirmDeliverCheck}>
                {deliverCheckModal.loading ? "Guardando..." : "Confirmar entrega"}
              </button>
            </div>
          </div>
        </div>
      )}
      {checkToCash && (
        <div className="fin-modalOverlay" onClick={closeCash}>
          <div className="fin-modal fin-cashCheckModal" onClick={(e) => e.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3>Cobrar cheque {checkToCash.number}</h3>
                <p>Registrá el valor nominal, el costo financiero y el importe neto realmente acreditado.</p>
              </div>
              <button className="mini-btn fin-btn-light" onClick={closeCash}>
                Cerrar
              </button>
            </div>
            <div className="fin-checkSettlementSummary">
              <div>
                <span>Valor nominal</span>
                <strong>{money(checkToCash.amount, checkToCash.currency)}</strong>
              </div>
              <div>
                <span>Costo / interés</span>
                <strong className="expense">
                  -
                  {money(
                    Math.max(
                      Number(checkToCash.amount || 0) - Number(cashCheckNetAmount || checkToCash.amount || 0),
                      0,
                    ),
                    checkToCash.currency,
                  )}
                </strong>
              </div>
              <div className="net">
                <span>Neto a acreditar</span>
                <strong>{money(Number(cashCheckNetAmount || checkToCash.amount || 0), checkToCash.currency)}</strong>
              </div>
            </div>
            <div className="fin-formGrid">
              <div className="fin-field full">
                <label>Cuenta o caja donde ingresó el dinero</label>
                <select value={cashCheckEntityId} onChange={(e) => setCashCheckEntityId(e.target.value)}>
                  <option value="">Seleccionar entidad</option>
                  {entities
                    .filter((e) => e.currency === checkToCash.currency)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name} · {currencyLabel(e.currency)}
                      </option>
                    ))}
                </select>
              </div>
              <div className="fin-field">
                <label>Fecha de cobro</label>
                <input type="date" value={cashCheckDate} onChange={(e) => setCashCheckDate(e.target.value)} />
              </div>
              <div className="fin-field">
                <label>Interés / costo financiero (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  onWheel={(e) => e.currentTarget.blur()}
                  value={cashCheckInterestPercent}
                  onChange={(e) => changeInterest(e.target.value)}
                />
              </div>
              <div className="fin-field">
                <label>Monto final recibido</label>
                <input
                  type="number"
                  min="0"
                  max={Number(checkToCash.amount || 0)}
                  step="0.01"
                  onWheel={(e) => e.currentTarget.blur()}
                  value={cashCheckNetAmount}
                  onChange={(e) => setCashCheckNetAmount(e.target.value)}
                />
              </div>
              <div className="fin-modalActions fin-field full">
                <button className="fin-btn-light" onClick={closeCash}>
                  Cancelar
                </button>
                <button disabled={isCashingCheck} onClick={confirmCash}>
                  {isCashingCheck ? "Registrando..." : "Confirmar cobro"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {repeatCheckModal.open && (
        <div className="fin-modalOverlay">
          <div className="fin-modal fin-repeatCheckModal">
            <div className="fin-modalHeader">
              <div>
                <h3>¿Agregar otro cheque?</h3>
                <p>Se reutilizarán los datos del cheque anterior. El número quedará vacío.</p>
              </div>
              <button
                className="fin-modalClose"
                onClick={() => {
                  setRepeatCheckModal({ open: false, savedForm: null });
                  setCheckForm(EMPTY_CHECK);
                }}
              >
                <X size={20} />
              </button>
            </div>
            <div className="fin-modalActions">
              <button
                className="fin-btn-light"
                onClick={() => {
                  setRepeatCheckModal({ open: false, savedForm: null });
                  setCheckForm(EMPTY_CHECK);
                }}
              >
                No, finalizar
              </button>
              <button
                className="mini-btn"
                onClick={() => {
                  setCheckForm({ ...EMPTY_CHECK, ...(repeatCheckModal.savedForm || {}), number: "", payment_date: "" });
                  setRepeatCheckModal({ open: false, savedForm: null });
                }}
              >
                Sí, agregar otro
              </button>
            </div>
          </div>
        </div>
      )}
      {rejectModal && (
        <RejectCheckModal
          check={rejectModal}
          dealershipId={dealershipId}
          entities={entities}
          onClose={() => setRejectModal(null)}
          onRejected={() => {
            setSelectedCheck(null);
            setTimelineKey((k) => k + 1);
            refresh();
          }}
          onStartReplacement={async (result) => {
            const { data, error } = await supabase
              .from("finance_checks")
              .select("*, bank:finance_banks(id,name), entity:finance_entities(id,name,currency)")
              .eq("id", rejectModal.id)
              .eq("dealership_id", dealershipId)
              .maybeSingle();
            if (error || !data) {
              toast.error("No se pudo abrir el reemplazo. Usá «Cargar reemplazo» desde Acciones.");
              setRejectModal(null);
              return;
            }
            setRejectModal(null);
            setReplaceModal({
              check: data,
              accountId: result?.current_account_id || data.rejection_current_account_id,
            });
          }}
        />
      )}
      {replaceModal && (
        <ReplaceCheckModal
          check={replaceModal.check}
          accountId={replaceModal.accountId}
          dealershipId={dealershipId}
          banks={banks}
          onClose={() => setReplaceModal(null)}
          onDone={() => {
            setTimelineKey((k) => k + 1);
            refresh();
          }}
        />
      )}
    </>
  );
}
