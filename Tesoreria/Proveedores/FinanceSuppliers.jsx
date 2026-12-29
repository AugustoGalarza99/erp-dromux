import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";
import {
  getCheckStatusLabel,
  money,
} from "../financeHelpers";

function currencyLabel(currency) {
  return currency === "ARS" ? "Pesos" : currency;
}

function todayString() {
  const date = new Date();
  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - offset * 60 * 1000);
  return localDate.toISOString().slice(0, 10);
}

function addDaysToLocalDateKey(dateKey, days) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatDateAR(value) {
  if (!value) return "-";

  const datePart = String(value).slice(0, 10);
  const [year, month, day] = datePart.split("-");

  if (!year || !month || !day) return String(value);
  return `${day}/${month}/${year}`;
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

const EMPTY_SUPPLIER_FORM = {
  name: "",
  taxId: "",
  contactName: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
  loading: false,
};

const EMPTY_EXPENSE_FORM = {
  supplierId: null,
  description: "",
  amount: "",
  currency: "ARS",
  issueDate: "",
  dueDate: "",
  notes: "",
  loading: false,
};

const EMPTY_PAYMENT_MODAL = {
  open: false,
  expense: null,
  sourceType: "entity",
  entityId: "",
  checkId: "",
  checkSearch: "",
  selectedCheck: null,
  amount: "",
  paymentDate: "",
  method: "transfer",
  notes: "",
  loading: false,
};

export default function FinanceSuppliers() {
  const { dealershipId } = useDealership();
  const { user, profile } = useAuth();

  const [suppliers, setSuppliers] = useState([]);
  const [supplierExpenses, setSupplierExpenses] = useState([]);
  const [supplierPayments, setSupplierPayments] = useState([]);

  const [supplierSearch, setSupplierSearch] = useState("");
  const [openSupplierId, setOpenSupplierId] = useState(null);

  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER_FORM);
  const [supplierExpenseForm, setSupplierExpenseForm] = useState(() => ({
    ...EMPTY_EXPENSE_FORM,
    issueDate: todayString(),
  }));

  const [supplierPaymentModal, setSupplierPaymentModal] = useState(() => ({
    ...EMPTY_PAYMENT_MODAL,
    paymentDate: todayString(),
  }));

  // Edición del total de una deuda (migración 027). Guarda motivo e historial.
  const [editExpense, setEditExpense] = useState(null);
  const [expenseAuditRows, setExpenseAuditRows] = useState([]);
  const [expenseAuditLoading, setExpenseAuditLoading] = useState(false);
  const editExpenseSavingRef = useRef(false);

  const [supplierCheckResults, setSupplierCheckResults] = useState([]);
  const [supplierCheckSearching, setSupplierCheckSearching] = useState(false);

  // Entidades se consultan solamente cuando realmente se va a registrar un pago.
  const [entities, setEntities] = useState([]);
  const entitiesLoadedRef = useRef(false);

  // Los pagos históricos NO se descargan al entrar a Proveedores.
  // Se cargan recién al desplegar cada proveedor.
  const loadedSupplierPaymentsRef = useRef(new Set());

  const loadSupplierCore = async () => {
    if (!dealershipId) return;

    try {
      const [suppliersRes, expensesRes] = await Promise.all([
        supabase
          .from("finance_suppliers")
          .select(`
            id,
            dealership_id,
            name,
            tax_id,
            contact_name,
            phone,
            email,
            address,
            notes,
            status
          `)
          .eq("dealership_id", dealershipId)
          .order("name", { ascending: true }),

        supabase
          .from("finance_supplier_expenses")
          .select(`
            id,
            dealership_id,
            supplier_id,
            description,
            amount,
            currency,
            issue_date,
            due_date,
            paid_amount,
            balance_amount,
            status,
            notes,
            supplier:finance_suppliers(id, name)
          `)
          .eq("dealership_id", dealershipId)
          .order("due_date", { ascending: true })
          .order("created_at", { ascending: false }),
      ]);

      if (suppliersRes.error) throw suppliersRes.error;
      if (expensesRes.error) throw expensesRes.error;

      setSuppliers(suppliersRes.data || []);
      setSupplierExpenses(expensesRes.data || []);
    } catch (error) {
      console.error("Error cargando proveedores:", error);
      toast.error(error.message || "No se pudieron cargar los proveedores");
    }
  };

  const loadEntities = async ({ force = false } = {}) => {
    if (!dealershipId) return [];

    if (!force && entitiesLoadedRef.current) {
      return entities;
    }

    try {
      const { data, error } = await supabase
        .from("finance_entities")
        .select(`
          id,
          name,
          currency,
          current_balance,
          entity_type,
          bank_id,
          bank:finance_banks(id, name)
        `)
        .eq("dealership_id", dealershipId)
        .order("name", { ascending: true });

      if (error) throw error;

      const next = data || [];
      setEntities(next);
      entitiesLoadedRef.current = true;
      return next;
    } catch (error) {
      console.error("Error cargando cajas y cuentas:", error);
      toast.error(error.message || "No se pudieron cargar las cajas y cuentas");
      return [];
    }
  };

  const loadSupplierPayments = async (supplierId, { force = false } = {}) => {
    if (!dealershipId || !supplierId) return;

    if (
      !force &&
      loadedSupplierPaymentsRef.current.has(supplierId)
    ) {
      return;
    }

    try {
      const { data, error } = await supabase
        .from("finance_supplier_payments")
        .select(`
          id,
          dealership_id,
          supplier_id,
          expense_id,
          entity_id,
          check_id,
          movement_id,
          amount,
          currency,
          payment_date,
          payment_method,
          notes,
          supplier:finance_suppliers(id, name),
          expense:finance_supplier_expenses(
            id,
            description,
            amount,
            currency,
            due_date
          ),
          entity:finance_entities(id, name, currency),
          check:finance_checks(
            id,
            number,
            check_type,
            status,
            amount,
            currency,
            due_date,
            bank:finance_banks(id, name)
          )
        `)
        .eq("dealership_id", dealershipId)
        .eq("supplier_id", supplierId)
        .order("payment_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;

      setSupplierPayments((prev) => [
        ...prev.filter((payment) => payment.supplier_id !== supplierId),
        ...(data || []),
      ]);

      loadedSupplierPaymentsRef.current.add(supplierId);
    } catch (error) {
      console.error("Error cargando pagos del proveedor:", error);
      toast.error(error.message || "No se pudieron cargar los pagos del proveedor");
    }
  };

  useEffect(() => {
    if (!dealershipId) return;

    // Al cambiar de concesionario limpiamos cualquier caché local.
    entitiesLoadedRef.current = false;
    loadedSupplierPaymentsRef.current = new Set();

    setEntities([]);
    setSupplierPayments([]);
    setOpenSupplierId(null);

    loadSupplierCore();
  }, [dealershipId]);

  const handleToggleSupplier = async (supplierId) => {
    if (openSupplierId === supplierId) {
      setOpenSupplierId(null);
      return;
    }

    setOpenSupplierId(supplierId);

    // Lazy loading del historial de pagos.
    await loadSupplierPayments(supplierId);
  };

  const createSupplier = async (event) => {
    event.preventDefault();

    const name = supplierForm.name.trim();

    if (!name) {
      toast.warning("Ingresá el nombre del proveedor");
      return;
    }

    try {
      setSupplierForm((prev) => ({ ...prev, loading: true }));

      const { error } = await supabase
        .from("finance_suppliers")
        .insert({
          dealership_id: dealershipId,
          name,
          tax_id: supplierForm.taxId.trim() || null,
          contact_name: supplierForm.contactName.trim() || null,
          phone: supplierForm.phone.trim() || null,
          email: supplierForm.email.trim() || null,
          address: supplierForm.address.trim() || null,
          notes: supplierForm.notes.trim() || null,
          status: "active",
          created_by: user?.id || null,
          created_by_name: profile?.name || user?.email || "Usuario",
        });

      if (error) throw error;

      setSupplierForm(EMPTY_SUPPLIER_FORM);

      toast.success("Proveedor creado correctamente");
      await loadSupplierCore();
    } catch (error) {
      console.error("Error creando proveedor:", error);
      toast.error(error.message || "No se pudo crear el proveedor");
      setSupplierForm((prev) => ({ ...prev, loading: false }));
    }
  };

  const toggleSupplierStatus = async (supplier) => {
    const nextStatus = supplier.status === "active" ? "inactive" : "active";

    try {
      const { error } = await supabase
        .from("finance_suppliers")
        .update({
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", supplier.id)
        .eq("dealership_id", dealershipId);

      if (error) throw error;

      toast.success(
        nextStatus === "active"
          ? "Proveedor reactivado"
          : "Proveedor marcado como inactivo"
      );

      await loadSupplierCore();
    } catch (error) {
      console.error("Error actualizando proveedor:", error);
      toast.error(error.message || "No se pudo actualizar el proveedor");
    }
  };

  const deleteSupplier = (supplier) => {
    toast("¿Eliminar proveedor?", {
      description:
        `Se eliminará definitivamente "${supplier.name}". ` +
        "Si tiene gastos o pagos registrados, Dromux no permitirá borrarlo para conservar el historial financiero.",
      action: {
        label: "Eliminar",
        onClick: async () => {
          try {
            const [
              { count: expensesCount, error: expensesCountError },
              { count: paymentsCount, error: paymentsCountError },
            ] = await Promise.all([
              supabase
                .from("finance_supplier_expenses")
                .select("id", { count: "exact", head: true })
                .eq("dealership_id", dealershipId)
                .eq("supplier_id", supplier.id),

              supabase
                .from("finance_supplier_payments")
                .select("id", { count: "exact", head: true })
                .eq("dealership_id", dealershipId)
                .eq("supplier_id", supplier.id),
            ]);

            if (expensesCountError) throw expensesCountError;
            if (paymentsCountError) throw paymentsCountError;

            const hasHistory =
              Number(expensesCount || 0) > 0 ||
              Number(paymentsCount || 0) > 0;

            if (hasHistory) {
              toast.warning(
                "Este proveedor tiene movimientos registrados. Marcálo como inactivo para conservar el historial."
              );
              return;
            }

            const { error } = await supabase
              .from("finance_suppliers")
              .delete()
              .eq("id", supplier.id)
              .eq("dealership_id", dealershipId);

            if (error) throw error;

            if (openSupplierId === supplier.id) {
              setOpenSupplierId(null);
            }

            loadedSupplierPaymentsRef.current.delete(supplier.id);

            setSupplierPayments((prev) =>
              prev.filter((payment) => payment.supplier_id !== supplier.id)
            );

            toast.success("Proveedor eliminado correctamente");
            await loadSupplierCore();
          } catch (error) {
            console.error("Error eliminando proveedor:", error);
            toast.error(error.message || "No se pudo eliminar el proveedor");
          }
        },
      },
      cancel: {
        label: "Cancelar",
      },
    });
  };

  const startSupplierExpense = (supplierId) => {
    setSupplierExpenseForm({
      ...EMPTY_EXPENSE_FORM,
      supplierId,
      issueDate: todayString(),
    });
  };

  const cancelSupplierExpense = () => {
    setSupplierExpenseForm({
      ...EMPTY_EXPENSE_FORM,
      issueDate: todayString(),
    });
  };

  const createSupplierExpense = async (event, supplier) => {
    event.preventDefault();

    const amount = Number(supplierExpenseForm.amount || 0);
    const description = supplierExpenseForm.description.trim();

    if (!description) {
      toast.warning("Ingresá el concepto del gasto");
      return;
    }

    if (!amount || amount <= 0) {
      toast.warning("Ingresá un monto válido");
      return;
    }

    if (!supplierExpenseForm.dueDate) {
      toast.warning("Seleccioná la fecha de vencimiento");
      return;
    }

    try {
      setSupplierExpenseForm((prev) => ({ ...prev, loading: true }));

      const { error } = await supabase
        .from("finance_supplier_expenses")
        .insert({
          dealership_id: dealershipId,
          supplier_id: supplier.id,
          description,
          amount,
          currency: supplierExpenseForm.currency,
          issue_date: supplierExpenseForm.issueDate || todayString(),
          due_date: supplierExpenseForm.dueDate,
          paid_amount: 0,
          balance_amount: amount,
          status: "pending",
          notes: supplierExpenseForm.notes.trim() || null,
          created_by: user?.id || null,
          created_by_name: profile?.name || user?.email || "Usuario",
        });

      if (error) throw error;

      toast.success("Gasto pendiente agregado al proveedor");

      cancelSupplierExpense();
      await loadSupplierCore();
    } catch (error) {
      console.error("Error creando gasto de proveedor:", error);
      toast.error(error.message || "No se pudo registrar el gasto");
      setSupplierExpenseForm((prev) => ({ ...prev, loading: false }));
    }
  };

  const getSupplierPaymentMethodLabel = (value) => {
    const labels = {
      transfer: "Transferencia",
      cash: "Efectivo",
      other: "Otro",
      third_party_check: "Cheque de tercero",
      own_check: "Cheque propio",
      check: "Cheque",
    };

    return labels[value] || value || "-";
  };

  const getSupplierCheckDeliveryLabel = (check) => {
    if (!check) return "";

    if (
      ["delivered", "endorsed"].includes(check.status) &&
      check.delivered_to
    ) {
      return ` · Entregado a ${check.delivered_to}`;
    }

    if (["delivered", "endorsed"].includes(check.status)) {
      return " · Entregado";
    }

    return "";
  };

  const loadExpenseAudit = async (expenseId) => {
    setExpenseAuditRows([]);
    setExpenseAuditLoading(true);
    try {
      const { data, error } = await supabase
        .from("finance_record_edit_audit")
        .select("id,edited_at,edited_by_name,edit_reason,before_data,after_data")
        .eq("dealership_id", dealershipId)
        .eq("record_type", "supplier_expense")
        .eq("record_id", expenseId)
        .order("edited_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      setExpenseAuditRows(data || []);
    } catch (error) {
      console.error("Error cargando historial de la deuda:", error);
      toast.error("No se pudo cargar el historial de la deuda");
    } finally {
      setExpenseAuditLoading(false);
    }
  };

  const openExpenseEdit = (expense) => {
    setEditExpense({
      expense,
      amount: String(Number(expense.amount || 0)),
      reason: "",
      loading: false,
    });
    loadExpenseAudit(expense.id);
  };

  const closeExpenseEdit = () => {
    if (editExpense?.loading) return;
    setEditExpense(null);
    setExpenseAuditRows([]);
  };

  const saveExpenseEdit = async (event) => {
    event.preventDefault();
    if (!editExpense || editExpenseSavingRef.current) return;
    const expense = editExpense.expense;
    const newAmount = Math.round(Number(editExpense.amount) * 100) / 100;
    const paid = Number(expense.paid_amount || 0);

    if (!Number.isFinite(newAmount) || newAmount <= 0) {
      toast.warning("Ingresá un total válido");
      return;
    }
    if (newAmount < paid) {
      toast.warning(`El total no puede ser menor a lo ya pagado (${money(paid, expense.currency)})`);
      return;
    }
    if (newAmount === Number(expense.amount || 0)) {
      toast.warning("El total es igual al actual");
      return;
    }
    if (editExpense.reason.trim().length < 8) {
      toast.warning("Explicá por qué cambia el total (mínimo 8 caracteres)");
      return;
    }

    editExpenseSavingRef.current = true;
    setEditExpense((prev) => ({ ...prev, loading: true }));
    try {
      const { error } = await supabase.rpc("finance_edit_supplier_expense_amount_v1", {
        p_expense_id: expense.id,
        p_new_amount: newAmount,
        p_reason: editExpense.reason.trim(),
      });
      if (error) throw error;
      toast.success("Total de la deuda actualizado");
      setEditExpense(null);
      setExpenseAuditRows([]);
      await loadSupplierCore();
    } catch (error) {
      console.error("Error editando deuda de proveedor:", error);
      toast.error(error.message || "No se pudo editar la deuda");
      setEditExpense((prev) => (prev ? { ...prev, loading: false } : prev));
    } finally {
      editExpenseSavingRef.current = false;
    }
  };

  const describeExpenseAudit = (row) => {
    const before = row.before_data || {};
    const after = row.after_data || {};
    const currency = after.currency || before.currency || "ARS";
    return `Total ${money(before.amount, currency)} → ${money(after.amount, currency)} · Saldo ${money(before.balance_amount, currency)} → ${money(after.balance_amount, currency)}`;
  };

  const openSupplierPayment = async (expense) => {
    setSupplierPaymentModal({
      ...EMPTY_PAYMENT_MODAL,
      open: true,
      expense,
      amount: String(Number(expense.balance_amount || 0)),
      paymentDate: todayString(),
    });

    // Sólo ahora consultamos las cajas/cuentas necesarias para pagar.
    await loadEntities();
  };

  const closeSupplierPayment = () => {
    if (supplierPaymentModal.loading) return;

    setSupplierCheckResults([]);
    setSupplierPaymentModal({
      ...EMPTY_PAYMENT_MODAL,
      paymentDate: todayString(),
    });
  };

  const searchSupplierChecks = async (sourceType, rawSearch) => {
    const expense = supplierPaymentModal.expense;
    const search = sanitizeSupabaseSearch(rawSearch);

    if (
      !dealershipId ||
      !expense ||
      !["third_party_check", "own_check"].includes(sourceType)
    ) {
      setSupplierCheckResults([]);
      return;
    }

    if (!search) {
      setSupplierCheckResults([]);
      return;
    }

    try {
      setSupplierCheckSearching(true);

      let query = supabase
        .from("finance_checks")
        .select(`
          id,
          dealership_id,
          check_type,
          number,
          amount,
          currency,
          status,
          due_date,
          delivered_to,
          delivered_at,
          bank:finance_banks(id, name)
        `)
        .eq("dealership_id", dealershipId)
        .eq("currency", expense.currency)
        .ilike("number", `%${search}%`)
        .order("due_date", { ascending: true })
        .limit(20);

      if (sourceType === "third_party_check") {
        query = query
          .eq("check_type", "third_party")
          .in("status", [
            "pending",
            "in_portfolio",
            "delivered",
            "endorsed",
          ]);
      } else {
        query = query
          .eq("check_type", "own")
          .not(
            "status",
            "in",
            '("paid","cleared","cancelled","rejected")'
          );
      }

      const { data, error } = await query;

      if (error) throw error;

      setSupplierCheckResults(data || []);
    } catch (error) {
      console.error("Error buscando cheque para proveedor:", error);
      toast.error(error.message || "No se pudieron buscar los cheques");
      setSupplierCheckResults([]);
    } finally {
      setSupplierCheckSearching(false);
    }
  };

  const selectSupplierPaymentCheck = (check) => {
    const balance = Number(
      supplierPaymentModal.expense?.balance_amount || 0
    );

    const checkAmount = Number(check.amount || 0);

    setSupplierPaymentModal((prev) => ({
      ...prev,
      checkId: check.id,
      selectedCheck: check,
      checkSearch: check.number || "",
      amount: String(Math.min(checkAmount, balance)),
      entityId: "",
      method:
        check.check_type === "own"
          ? "own_check"
          : "third_party_check",
    }));
  };

  const clearSupplierPaymentCheck = () => {
    setSupplierPaymentModal((prev) => ({
      ...prev,
      checkId: "",
      selectedCheck: null,
      checkSearch: "",
      amount: String(
        Number(prev.expense?.balance_amount || 0)
      ),
    }));

    setSupplierCheckResults([]);
  };

  const registerSupplierPayment = async () => {
    const expense = supplierPaymentModal.expense;
    if (!expense) return;

    const amount = Number(supplierPaymentModal.amount || 0);
    const balance = Number(expense.balance_amount || 0);

    if (!amount || amount <= 0) {
      toast.warning("Ingresá un monto válido");
      return;
    }

    if (amount > balance) {
      toast.warning("El pago no puede superar el saldo adeudado");
      return;
    }

    const usingCheck = [
      "third_party_check",
      "own_check",
    ].includes(supplierPaymentModal.sourceType);

    let entity = null;
    let selectedPaymentCheck = null;

    if (usingCheck) {
      selectedPaymentCheck = supplierPaymentModal.selectedCheck;

      if (!selectedPaymentCheck || !supplierPaymentModal.checkId) {
        toast.warning(
          "Buscá y seleccioná el cheque que se entregará al proveedor"
        );
        return;
      }

      if (selectedPaymentCheck.currency !== expense.currency) {
        toast.warning("La moneda del cheque no coincide con la deuda");
        return;
      }

      if (Number(selectedPaymentCheck.amount || 0) !== amount) {
        toast.warning(
          "Cuando pagás con cheque, el monto aplicado debe coincidir con el valor total del cheque"
        );
        return;
      }
    } else {
      if (!supplierPaymentModal.entityId) {
        toast.warning(
          "Seleccioná la caja o cuenta desde donde sale el dinero"
        );
        return;
      }

      entity = entities.find(
        (item) => item.id === supplierPaymentModal.entityId
      );

      if (!entity) {
        toast.warning("La cuenta seleccionada ya no está disponible");
        return;
      }

      if (entity.currency !== expense.currency) {
        toast.warning(
          `Seleccioná una cuenta en ${currencyLabel(expense.currency)}`
        );
        return;
      }
    }

    try {
      setSupplierPaymentModal((prev) => ({
        ...prev,
        loading: true,
      }));

      const { error } = await supabase.rpc(
        "pay_supplier_expense",
        {
          _expense_id: expense.id,
          _entity_id: usingCheck ? null : entity.id,
          _check_id: usingCheck ? selectedPaymentCheck.id : null,
          _amount: amount,
          _payment_date:
            supplierPaymentModal.paymentDate || todayString(),
          _payment_method: usingCheck
            ? selectedPaymentCheck.check_type === "own"
              ? "own_check"
              : "third_party_check"
            : supplierPaymentModal.method,
          _notes:
            supplierPaymentModal.notes.trim() || null,
          _created_by_name:
            profile?.name ||
            user?.email ||
            "Usuario",
        }
      );

      if (error) throw error;

      const sourceText = usingCheck
        ? `cheque ${selectedPaymentCheck.number}`
        : entity.name;

      toast.success(
        `Pago registrado por ${money(
          amount,
          expense.currency
        )} con ${sourceText}`
      );

      const supplierId = expense.supplier_id;

      closeSupplierPayment();

      await Promise.all([
        loadSupplierCore(),
        loadSupplierPayments(supplierId, { force: true }),
        entitiesLoadedRef.current
          ? loadEntities({ force: true })
          : Promise.resolve(),
      ]);
    } catch (error) {
      console.error("Error pagando gasto de proveedor:", error);
      toast.error(error.message || "No se pudo registrar el pago");

      setSupplierPaymentModal((prev) => ({
        ...prev,
        loading: false,
      }));
    }
  };

  useEffect(() => {
    if (!supplierPaymentModal.open) return;

    if (
      !["third_party_check", "own_check"].includes(
        supplierPaymentModal.sourceType
      )
    ) {
      setSupplierCheckResults([]);
      return;
    }

    if (supplierPaymentModal.selectedCheck) return;

    const search = supplierPaymentModal.checkSearch.trim();

    if (!search) {
      setSupplierCheckResults([]);
      return;
    }

    const timeoutId = window.setTimeout(() => {
      searchSupplierChecks(
        supplierPaymentModal.sourceType,
        search
      );
    }, 300);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [
    supplierPaymentModal.open,
    supplierPaymentModal.sourceType,
    supplierPaymentModal.checkSearch,
    supplierPaymentModal.selectedCheck,
    supplierPaymentModal.expense?.id,
    dealershipId,
  ]);

  const getSupplierExpenses = (supplierId) =>
    supplierExpenses.filter(
      (expense) => expense.supplier_id === supplierId
    );

  const getSupplierPayments = (supplierId) =>
    supplierPayments.filter(
      (payment) => payment.supplier_id === supplierId
    );

  const getSupplierBalance = (supplierId) =>
    getSupplierExpenses(supplierId).reduce(
      (totals, expense) => {
        const currency =
          expense.currency === "USD" ? "USD" : "ARS";

        totals[currency] += Number(
          expense.balance_amount || 0
        );

        return totals;
      },
      { ARS: 0, USD: 0 }
    );

  const getSupplierNextDueDate = (supplierId) => {
    const pendingDates = getSupplierExpenses(supplierId)
      .filter(
        (expense) =>
          ["pending", "partial"].includes(expense.status) &&
          Number(expense.balance_amount || 0) > 0 &&
          expense.due_date
      )
      .map((expense) => expense.due_date)
      .sort();

    return pendingDates[0] || null;
  };

  const supplierStats = useMemo(() => {
    const today = todayString();
    const in7Days = addDaysToLocalDateKey(today, 7);

    const activeExpenses = supplierExpenses.filter(
      (expense) =>
        ["pending", "partial"].includes(expense.status) &&
        Number(expense.balance_amount || 0) > 0
    );

    const sumByCurrency = (rows) =>
      rows.reduce(
        (totals, expense) => {
          const currency =
            expense.currency === "USD" ? "USD" : "ARS";

          totals[currency] += Number(
            expense.balance_amount || 0
          );

          return totals;
        },
        { ARS: 0, USD: 0 }
      );

    return {
      activeSuppliers: suppliers.filter(
        (supplier) => supplier.status === "active"
      ).length,

      totalDebt: sumByCurrency(activeExpenses),

      dueNext7: sumByCurrency(
        activeExpenses.filter(
          (expense) =>
            expense.due_date >= today &&
            expense.due_date <= in7Days
        )
      ),

      overdue: sumByCurrency(
        activeExpenses.filter(
          (expense) => expense.due_date < today
        )
      ),
    };
  }, [suppliers, supplierExpenses]);

  const filteredSuppliers = useMemo(() => {
    const query =
      supplierSearch.trim().toLowerCase();

    if (!query) return suppliers;

    return suppliers.filter((supplier) =>
      [
        supplier.name,
        supplier.tax_id,
        supplier.contact_name,
        supplier.phone,
        supplier.email,
      ]
        .filter(Boolean)
        .some((value) =>
          String(value)
            .toLowerCase()
            .includes(query)
        )
    );
  }, [suppliers, supplierSearch]);

  return (
        <div className="fin-suppliersView">
          <div className="fin-supplierMetrics">
            <div className="metric-card">
              <span>Proveedores activos</span>
              <strong>{supplierStats.activeSuppliers}</strong>
            </div>
            <div className="metric-card">
              <span>Saldo total adeudado</span>
              <strong>
                {money(supplierStats.totalDebt.ARS, "ARS")}
                {supplierStats.totalDebt.USD > 0 && (
                  <small> · {money(supplierStats.totalDebt.USD, "USD")}</small>
                )}
              </strong>
            </div>
            <div className="metric-card">
              <span>Vence en próximos 7 días</span>
              <strong>
                {money(supplierStats.dueNext7.ARS, "ARS")}
                {supplierStats.dueNext7.USD > 0 && (
                  <small> · {money(supplierStats.dueNext7.USD, "USD")}</small>
                )}
              </strong>
            </div>
            <div
              className={`metric-card ${
                supplierStats.overdue.ARS > 0 || supplierStats.overdue.USD > 0
                  ? "alert"
                  : ""
              }`}
            >
              <span>Deuda vencida</span>
              <strong>
                {money(supplierStats.overdue.ARS, "ARS")}
                {supplierStats.overdue.USD > 0 && (
                  <small> · {money(supplierStats.overdue.USD, "USD")}</small>
                )}
              </strong>
            </div>
          </div>

          <div className="fin-grid two">
            <div className="fin-panel">
              <SectionTitle
                icon={Truck}
                title="Alta de proveedor"
                description="Creá proveedores permanentes para registrar gastos, vencimientos y pagos."
              />

              <form className="fin-formGrid" onSubmit={createSupplier}>
                <div className="fin-field">
                  <label>Nombre / Razón social *</label>
                  <input
                    value={supplierForm.name}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="Ej: Repuestos Córdoba"
                  />
                </div>

                <div className="fin-field">
                  <label>CUIT / Identificación</label>
                  <input
                    value={supplierForm.taxId}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, taxId: e.target.value }))
                    }
                    placeholder="Opcional"
                  />
                </div>

                <div className="fin-field">
                  <label>Persona de contacto</label>
                  <input
                    value={supplierForm.contactName}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, contactName: e.target.value }))
                    }
                  />
                </div>

                <div className="fin-field">
                  <label>Teléfono</label>
                  <input
                    value={supplierForm.phone}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, phone: e.target.value }))
                    }
                  />
                </div>

                <div className="fin-field">
                  <label>Email</label>
                  <input
                    type="email"
                    value={supplierForm.email}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                  />
                </div>

                <div className="fin-field">
                  <label>Dirección</label>
                  <input
                    value={supplierForm.address}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, address: e.target.value }))
                    }
                  />
                </div>

                <div className="fin-field full">
                  <label>Notas</label>
                  <textarea
                    value={supplierForm.notes}
                    onChange={(e) =>
                      setSupplierForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    placeholder="Condiciones comerciales, horarios, referencias, etc."
                  />
                </div>

                <button type="submit" disabled={supplierForm.loading}>
                  <Plus size={16} />
                  {supplierForm.loading ? "Guardando..." : "Crear proveedor"}
                </button>
              </form>
            </div>

            <div className="fin-panel">
              <SectionTitle
                icon={CalendarClock}
                title="Cómo funciona"
                description="Cada gasto queda asociado al proveedor y a una fecha de vencimiento."
              />

              <div className="fin-supplierInfo">
                <div>
                  <strong>1. Registrá la deuda</strong>
                  <span>Concepto, monto, moneda y vencimiento.</span>
                </div>
                <div>
                  <strong>2. El sistema avisa</strong>
                  <span>Dos días antes, el día del vencimiento y cuando queda vencida.</span>
                </div>
                <div>
                  <strong>3. Pagá desde Tesorería</strong>
                  <span>Elegís caja/cuenta y el egreso impacta automáticamente en movimientos.</span>
                </div>
              </div>
            </div>
          </div>

          <div className="fin-panel">
            <SectionTitle
              icon={CircleDollarSign}
              title="Proveedores y cuentas a pagar"
              description="Consultá deuda, próximo vencimiento, gastos registrados y todos los pagos realizados."
            />

            <div className="fin-searchBox">
              <input
                value={supplierSearch}
                onChange={(e) => setSupplierSearch(e.target.value)}
                placeholder="Buscar por proveedor, CUIT, contacto, teléfono o email..."
              />
            </div>

            <div className="fin-accordionList">
              {filteredSuppliers.length === 0 && (
                <p className="fin-empty">No hay proveedores para mostrar.</p>
              )}

              {filteredSuppliers.map((supplier) => {
                const expenses = getSupplierExpenses(supplier.id);
                const payments = getSupplierPayments(supplier.id);
                const balance = getSupplierBalance(supplier.id);
                const nextDue = getSupplierNextDueDate(supplier.id);
                const isOpen = openSupplierId === supplier.id;

                return (
                  <div
                    key={supplier.id}
                    className={`fin-accordionItem fin-supplierCard ${
                      balance.ARS > 0 || balance.USD > 0 ? "has-debt" : "is-clear"
                    }`}
                  >
                    <button
                      type="button"
                      className="fin-accordionToggle"
                      onClick={() => handleToggleSupplier(supplier.id)}
                    >
                      <div className="fin-supplierHeader">
                        <div>
                          <strong>{supplier.name}</strong>
                          <p>
                            {supplier.tax_id ? `CUIT: ${supplier.tax_id} · ` : ""}
                            {supplier.contact_name || supplier.phone || "Sin contacto cargado"}
                          </p>
                        </div>

                        <div className="fin-supplierHeaderStats">
                          <span>
                            Saldo
                            <strong>
                              {money(balance.ARS, "ARS")}
                              {balance.USD > 0 && ` · ${money(balance.USD, "USD")}`}
                            </strong>
                          </span>
                          <span>
                            Próximo pago
                            <strong>{nextDue ? formatDateAR(nextDue) : "Sin vencimientos"}</strong>
                          </span>
                          <span className={`status-badge ${
                            supplier.status === "active" ? "good" : "neutral"
                          }`}>
                            {supplier.status === "active" ? "Activo" : "Inactivo"}
                          </span>
                        </div>
                      </div>

                      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </button>

                    {isOpen && (
                      <div className="fin-accordionContent fin-supplierContent">
                        <div className="fin-supplierContactGrid">
                          <div><span>Contacto</span><strong>{supplier.contact_name || "-"}</strong></div>
                          <div><span>Teléfono</span><strong>{supplier.phone || "-"}</strong></div>
                          <div><span>Email</span><strong>{supplier.email || "-"}</strong></div>
                          <div><span>Dirección</span><strong>{supplier.address || "-"}</strong></div>
                        </div>

                        <div className="inline-actions fin-supplierTopActions">
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() => startSupplierExpense(supplier.id)}
                          >
                            <Plus size={15} />
                            Agregar gasto a pagar
                          </button>

                          <button
                            type="button"
                            className="mini-btn fin-btn-light"
                            onClick={() => toggleSupplierStatus(supplier)}
                          >
                            {supplier.status === "active" ? "Marcar inactivo" : "Reactivar"}
                          </button>

                          <button
                            type="button"
                            className="mini-btn fin-btn-danger"
                            onClick={() => deleteSupplier(supplier)}
                          >
                            <Trash2 size={15} />
                            Eliminar proveedor
                          </button>
                        </div>

                        {supplierExpenseForm.supplierId === supplier.id && (
                          <form
                            className="fin-supplierExpenseForm"
                            onSubmit={(event) => createSupplierExpense(event, supplier)}
                          >
                            <h4>Nuevo gasto / cuenta a pagar</h4>

                            <div className="fin-formGrid">
                              <div className="fin-field full">
                                <label>Concepto *</label>
                                <input
                                  value={supplierExpenseForm.description}
                                  onChange={(e) =>
                                    setSupplierExpenseForm((prev) => ({
                                      ...prev,
                                      description: e.target.value,
                                    }))
                                  }
                                  placeholder="Ej: Compra de repuestos, servicio de limpieza..."
                                />
                              </div>

                              <div className="fin-field">
                                <label>Monto *</label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  onWheel={(e) => e.currentTarget.blur()}
                                  value={supplierExpenseForm.amount}
                                  onChange={(e) =>
                                    setSupplierExpenseForm((prev) => ({
                                      ...prev,
                                      amount: e.target.value,
                                    }))
                                  }
                                />
                              </div>

                              <div className="fin-field">
                                <label>Moneda</label>
                                <select
                                  value={supplierExpenseForm.currency}
                                  onChange={(e) =>
                                    setSupplierExpenseForm((prev) => ({
                                      ...prev,
                                      currency: e.target.value,
                                    }))
                                  }
                                >
                                  <option value="ARS">Pesos</option>
                                  <option value="USD">USD</option>
                                </select>
                              </div>

                              <div className="fin-field">
                                <label>Fecha del gasto</label>
                                <input
                                  type="date"
                                  value={supplierExpenseForm.issueDate}
                                  onChange={(e) =>
                                    setSupplierExpenseForm((prev) => ({
                                      ...prev,
                                      issueDate: e.target.value,
                                    }))
                                  }
                                />
                              </div>

                              <div className="fin-field">
                                <label>Vencimiento *</label>
                                <input
                                  type="date"
                                  value={supplierExpenseForm.dueDate}
                                  onChange={(e) =>
                                    setSupplierExpenseForm((prev) => ({
                                      ...prev,
                                      dueDate: e.target.value,
                                    }))
                                  }
                                />
                              </div>

                              <div className="fin-field full">
                                <label>Notas</label>
                                <input
                                  value={supplierExpenseForm.notes}
                                  onChange={(e) =>
                                    setSupplierExpenseForm((prev) => ({
                                      ...prev,
                                      notes: e.target.value,
                                    }))
                                  }
                                  placeholder="Factura, referencia, condición de pago..."
                                />
                              </div>

                              <div className="inline-actions">
                                <button
                                  type="submit"
                                  disabled={supplierExpenseForm.loading}
                                >
                                  Guardar gasto
                                </button>
                                <button
                                  type="button"
                                  className="fin-btn-light"
                                  onClick={cancelSupplierExpense}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          </form>
                        )}

                        <h4 className="fin-subTitle">Gastos y cuentas a pagar</h4>
                        <div className="fin-tableWrap large">
                          <table className="fin-supplierTable">
                            <thead>
                              <tr>
                                <th>Concepto</th>
                                <th>Fecha</th>
                                <th>Vencimiento</th>
                                <th>Total</th>
                                <th>Pagado</th>
                                <th>Saldo</th>
                                <th>Estado</th>
                                <th>Acción</th>
                              </tr>
                            </thead>
                            <tbody>
                              {expenses.length === 0 && (
                                <tr>
                                  <td colSpan="8">Este proveedor todavía no tiene gastos registrados.</td>
                                </tr>
                              )}

                              {expenses.map((expense) => {
                                const isOverdue =
                                  expense.status !== "paid" &&
                                  Number(expense.balance_amount || 0) > 0 &&
                                  expense.due_date < todayString();

                                return (
                                  <tr key={expense.id} className={isOverdue ? "fin-rowOverdue" : ""}>
                                    <td>
                                      <strong>{expense.description}</strong>
                                      {expense.notes && <small>{expense.notes}</small>}
                                    </td>
                                    <td>{formatDateAR(expense.issue_date)}</td>
                                    <td>{formatDateAR(expense.due_date)}</td>
                                    <td>{money(expense.amount, expense.currency)}</td>
                                    <td>{money(expense.paid_amount, expense.currency)}</td>
                                    <td><strong>{money(expense.balance_amount, expense.currency)}</strong></td>
                                    <td>
                                      <span className={`status-badge ${
                                        expense.status === "paid"
                                          ? "good"
                                          : isOverdue
                                            ? "bad"
                                            : "warn"
                                      }`}>
                                        {expense.status === "paid"
                                          ? "Pagado"
                                          : expense.status === "partial"
                                            ? "Pago parcial"
                                            : isOverdue
                                              ? "Vencido"
                                              : "Pendiente"}
                                      </span>
                                    </td>
                                    <td>
                                      <div className="fin-rowActions">
                                        {Number(expense.balance_amount || 0) > 0 ? (
                                          <button
                                            type="button"
                                            className="mini-btn"
                                            onClick={() => openSupplierPayment(expense)}
                                          >
                                            Registrar pago
                                          </button>
                                        ) : (
                                          <span className="fin-paidInline">Completo</span>
                                        )}
                                        {/* Se oculta si la deuda está anulada o ya pagada al 100% (pedido del dueño, S9). */}
                                        {expense.status !== "cancelled" &&
                                          expense.status !== "paid" &&
                                          Number(expense.balance_amount || 0) > 0 && (
                                          <button
                                            type="button"
                                            className="mini-btn fin-btn-light"
                                            onClick={() => openExpenseEdit(expense)}
                                            title="Cambiar el total de la deuda (por ejemplo, actualización de precio)"
                                          >
                                            Editar monto
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <h4 className="fin-subTitle">Historial de pagos</h4>
                        <div className="fin-tableWrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Fecha</th>
                                <th>Concepto</th>
                                <th>Monto</th>
                                <th>Origen del pago</th>
                                <th>Método</th>
                                <th>Nota</th>
                              </tr>
                            </thead>
                            <tbody>
                              {payments.length === 0 && (
                                <tr>
                                  <td colSpan="6">Todavía no hay pagos registrados.</td>
                                </tr>
                              )}

                              {payments.map((payment) => (
                                <tr key={payment.id}>
                                  <td>{formatDateAR(payment.payment_date)}</td>
                                  <td>{payment.expense?.description || "-"}</td>
                                  <td>{money(payment.amount, payment.currency)}</td>
                                  <td>{payment.entity?.name || "-"}</td>
                                  <td>{getSupplierPaymentMethodLabel(payment.payment_method)}</td>
                                  <td>{payment.notes || "-"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {supplierPaymentModal.open && supplierPaymentModal.expense && (
            <div
              className="fin-modalOverlay"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) return;
              }}
            >
              <div className="fin-modal fin-supplierPaymentModal">
                <div className="fin-modalHeader">
                  <div>
                    <h3>Registrar pago a proveedor</h3>
                    <p>
                      {supplierPaymentModal.expense.supplier?.name || "Proveedor"} ·{" "}
                      {supplierPaymentModal.expense.description}
                    </p>
                  </div>
                  <button type="button" className="mini-btn fin-btn-light" onClick={closeSupplierPayment}>
                    <X size={16} />
                  </button>
                </div>

                <div className="fin-paymentBalanceBox">
                  <span>Saldo pendiente</span>
                  <strong>
                    {money(
                      supplierPaymentModal.expense.balance_amount,
                      supplierPaymentModal.expense.currency
                    )}
                  </strong>
                </div>

                <div className="fin-formGrid">
                  <div className="fin-field">
                    <label>Monto a pagar</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      onWheel={(e) => e.currentTarget.blur()}
                      value={supplierPaymentModal.amount}
                      readOnly={[
                        "third_party_check",
                        "own_check",
                      ].includes(supplierPaymentModal.sourceType)}
                      onChange={(e) =>
                        setSupplierPaymentModal((prev) => ({
                          ...prev,
                          amount: e.target.value,
                        }))
                      }
                    />
                    {[
                      "third_party_check",
                      "own_check",
                    ].includes(supplierPaymentModal.sourceType) && (
                      <small className="fin-helpText">
                        El monto se completa automáticamente con el valor del cheque.
                      </small>
                    )}
                  </div>

                  <div className="fin-field">
                    <label>Origen del pago</label>
                    <select
                      value={supplierPaymentModal.sourceType}
                      onChange={(e) => {
                        const sourceType = e.target.value;

                        setSupplierPaymentModal((prev) => ({
                          ...prev,
                          sourceType,
                          entityId: "",
                          checkId: "",
                          checkSearch: "",
                          selectedCheck: null,
                          amount: String(
                            Number(prev.expense?.balance_amount || 0)
                          ),
                          method:
                            sourceType === "entity"
                              ? "transfer"
                              : sourceType,
                        }));
                      }}
                    >
                      <option value="entity">Caja / cuenta bancaria</option>
                      <option value="third_party_check">Cheque disponible de tercero</option>
                      <option value="own_check">Cheque propio emitido</option>
                    </select>
                  </div>

                  {supplierPaymentModal.sourceType === "entity" ? (
                    <>
                      <div className="fin-field">
                        <label>Caja / cuenta de salida</label>
                        <select
                          value={supplierPaymentModal.entityId}
                          onChange={(e) =>
                            setSupplierPaymentModal((prev) => ({
                              ...prev,
                              entityId: e.target.value,
                            }))
                          }
                        >
                          <option value="">Seleccionar cuenta</option>
                          {entities
                            .filter(
                              (entity) =>
                                entity.currency ===
                                supplierPaymentModal.expense.currency
                            )
                            .map((entity) => (
                              <option key={entity.id} value={entity.id}>
                                {entity.name} · {currencyLabel(entity.currency)} ·{" "}
                                {money(entity.current_balance, entity.currency)}
                              </option>
                            ))}
                        </select>
                      </div>

                      <div className="fin-field">
                        <label>Método</label>
                        <select
                          value={supplierPaymentModal.method}
                          onChange={(e) =>
                            setSupplierPaymentModal((prev) => ({
                              ...prev,
                              method: e.target.value,
                            }))
                          }
                        >
                          <option value="transfer">Transferencia</option>
                          <option value="cash">Efectivo</option>
                          <option value="other">Otro</option>
                        </select>
                      </div>
                    </>
                  ) : (
                    <div className="fin-field full">
                      <label>
                        {supplierPaymentModal.sourceType === "own_check"
                          ? "Buscar cheque propio emitido"
                          : "Buscar cheque disponible"}
                      </label>

                      <div className="fin-supplierCheckSearch">
                        <Search size={17} />
                        <input
                          value={supplierPaymentModal.checkSearch}
                          onChange={(e) => {
                            const value = e.target.value;

                            setSupplierPaymentModal((prev) => ({
                              ...prev,
                              checkSearch: value,
                              checkId: "",
                              selectedCheck: null,
                            }));
                          }}
                          placeholder="Ingresá el número de cheque..."
                          autoComplete="off"
                        />

                        {supplierPaymentModal.selectedCheck && (
                          <button
                            type="button"
                            className="fin-supplierCheckClear"
                            onClick={clearSupplierPaymentCheck}
                            title="Quitar cheque"
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>

                      {!supplierPaymentModal.selectedCheck &&
                        supplierPaymentModal.checkSearch.trim() && (
                          <div className="fin-supplierCheckResults">
                            {supplierCheckSearching ? (
                              <div className="fin-supplierCheckEmpty">
                                Buscando cheque...
                              </div>
                            ) : supplierCheckResults.length === 0 ? (
                              <div className="fin-supplierCheckEmpty">
                                No encontramos un cheque disponible con ese número.
                              </div>
                            ) : (
                              supplierCheckResults.map((check) => (
                                <button
                                  type="button"
                                  key={check.id}
                                  className="fin-supplierCheckResult"
                                  onClick={() =>
                                    selectSupplierPaymentCheck(check)
                                  }
                                >
                                  <div>
                                    <strong>
                                      Cheque {check.number}
                                    </strong>

                                    <span>
                                      {check.check_type === "own"
                                        ? "Propio emitido"
                                        : "De tercero"}{" "}
                                      · {getCheckStatusLabel(check.status)}
                                      {getSupplierCheckDeliveryLabel(check)}
                                    </span>
                                  </div>

                                  <div>
                                    <strong>
                                      {money(
                                        check.amount,
                                        check.currency
                                      )}
                                    </strong>

                                    <span>
                                      Vence {formatDateAR(check.due_date)}
                                    </span>
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        )}

                      {supplierPaymentModal.selectedCheck && (
                        <div className="fin-selectedSupplierCheck">
                          <div>
                            <span>Cheque seleccionado</span>
                            <strong>
                              Nº {supplierPaymentModal.selectedCheck.number}
                            </strong>
                          </div>

                          <div>
                            <span>Tipo</span>
                            <strong>
                              {supplierPaymentModal.selectedCheck.check_type === "own"
                                ? "Cheque propio"
                                : "Cheque de tercero"}
                            </strong>
                          </div>

                          <div>
                            <span>Estado actual</span>
                            <strong>
                              {getCheckStatusLabel(
                                supplierPaymentModal.selectedCheck.status
                              )}
                              {getSupplierCheckDeliveryLabel(
                                supplierPaymentModal.selectedCheck
                              )}
                            </strong>
                          </div>

                          <div>
                            <span>Monto</span>
                            <strong>
                              {money(
                                supplierPaymentModal.selectedCheck.amount,
                                supplierPaymentModal.selectedCheck.currency
                              )}
                            </strong>
                          </div>

                          <div>
                            <span>Vencimiento</span>
                            <strong>
                              {formatDateAR(
                                supplierPaymentModal.selectedCheck.due_date
                              )}
                            </strong>
                          </div>
                        </div>
                      )}

                      <small className="fin-helpText">
                        Los cheques de tercero pendientes o en cartera pasarán a
                        entregados a proveedor. Si ya estaban entregados/endosados,
                        conservarán su estado. Los cheques propios mantienen su estado
                        pendiente hasta que efectivamente se debiten de la cuenta emisora.
                      </small>
                    </div>
                  )}

                  <div className="fin-field">
                    <label>Fecha de pago / entrega</label>
                    <input
                      type="date"
                      value={supplierPaymentModal.paymentDate}
                      onChange={(e) =>
                        setSupplierPaymentModal((prev) => ({
                          ...prev,
                          paymentDate: e.target.value,
                        }))
                      }
                    />
                  </div>

                  <div className="fin-field full">
                    <label>Nota</label>
                    <textarea
                      value={supplierPaymentModal.notes}
                      onChange={(e) =>
                        setSupplierPaymentModal((prev) => ({
                          ...prev,
                          notes: e.target.value,
                        }))
                      }
                      placeholder="Comprobante, referencia u observación..."
                    />
                  </div>

                  <button
                    type="button"
                    onClick={registerSupplierPayment}
                    disabled={supplierPaymentModal.loading}
                  >
                    {supplierPaymentModal.loading ? "Registrando..." : "Confirmar pago"}
                  </button>

                  <button
                    type="button"
                    className="fin-btn-light"
                    onClick={closeSupplierPayment}
                    disabled={supplierPaymentModal.loading}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {editExpense && (
            <div className="fin-modalOverlay" onClick={closeExpenseEdit}>
              <div className="fin-modal fin-editAuditModal" onClick={(e) => e.stopPropagation()}>
                <div className="fin-modalHeader">
                  <div>
                    <h3>Editar monto de la deuda</h3>
                    <p>
                      {editExpense.expense.supplier?.name || "Proveedor"} · {editExpense.expense.description}.
                      Los pagos ya registrados y las cajas no cambian.
                    </p>
                  </div>
                  <button type="button" className="mini-btn fin-btn-light" disabled={editExpense.loading} onClick={closeExpenseEdit}>
                    <X size={16} />
                  </button>
                </div>

                <form className="fin-formGrid" onSubmit={saveExpenseEdit}>
                  <div className="fin-field">
                    <label>Total actual</label>
                    <strong>{money(editExpense.expense.amount, editExpense.expense.currency)}</strong>
                  </div>
                  <div className="fin-field">
                    <label>Ya pagado</label>
                    <strong>{money(editExpense.expense.paid_amount, editExpense.expense.currency)}</strong>
                  </div>
                  <div className="fin-field full">
                    <label>Nuevo total ({currencyLabel(editExpense.expense.currency)})</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      onWheel={(e) => e.currentTarget.blur()}
                      value={editExpense.amount}
                      onChange={(e) => setEditExpense((prev) => ({ ...prev, amount: e.target.value }))}
                    />
                  </div>
                  <div className="fin-field full fin-editPreview">
                    <span>Nuevo saldo a pagar</span>
                    <strong>
                      {money(
                        Math.max(Number(editExpense.amount || 0) - Number(editExpense.expense.paid_amount || 0), 0),
                        editExpense.expense.currency
                      )}
                    </strong>
                  </div>
                  <div className="fin-field full">
                    <label>Responsable (sesión activa)</label>
                    <input readOnly value={profile?.name || user?.email || "Usuario autenticado"} />
                  </div>
                  <div className="fin-field full">
                    <label>Motivo obligatorio</label>
                    <textarea
                      required
                      minLength={8}
                      placeholder="Ej.: actualización de precio del proveedor del 05/12..."
                      value={editExpense.reason}
                      onChange={(e) => setEditExpense((prev) => ({ ...prev, reason: e.target.value }))}
                    />
                  </div>
                  <div className="fin-modalActions fin-field full">
                    <button type="button" className="mini-btn fin-btn-light" disabled={editExpense.loading} onClick={closeExpenseEdit}>
                      Cancelar
                    </button>
                    <button type="submit" disabled={editExpense.loading}>
                      {editExpense.loading ? "Guardando..." : "Guardar nuevo total"}
                    </button>
                  </div>
                </form>

                <div className="fin-auditHistory">
                  <h4>Historial de cambios del monto</h4>
                  {expenseAuditLoading ? (
                    <p>Cargando...</p>
                  ) : expenseAuditRows.length ? (
                    expenseAuditRows.map((row) => (
                      <div key={row.id} className="fin-auditHistoryItem">
                        <strong>{row.edited_by_name} · {new Date(row.edited_at).toLocaleString("es-AR")}</strong>
                        <p>{row.edit_reason}</p>
                        <small>{describeExpenseAudit(row)}</small>
                      </div>
                    ))
                  ) : (
                    <p>Sin cambios anteriores.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
  );
}