import { useEffect, useMemo, useRef, useState } from "react";
import { CreditCard, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { useAuth } from "../../../context/AuthContext";
import { money } from "../financeHelpers";

function todayString() {
  const date = new Date();
  const offset = date.getTimezoneOffset();
  const localDate = new Date(date.getTime() - offset * 60 * 1000);
  return localDate.toISOString().slice(0, 10);
}

function formatDateAR(value) {
  if (!value) return "-";

  const datePart = String(value).slice(0, 10);
  const [year, month, day] = datePart.split("-");

  if (!year || !month || !day) return String(value);
  return `${day}/${month}/${year}`;
}

/** Vista previa orientativa: el cálculo definitivo se valida en PostgreSQL. */
function previewCurrentAccountReceipt(account, form, entities) {
  const debtCurrency = account.currency || "ARS";
  const isCheck = form.method === "third_party_check";
  const entity = isCheck ? null : entities.find((item) => item.id === form.entityId);
  const receivedCurrency = isCheck ? "ARS" : entity?.currency || null;
  const received = Number(form.amount);
  const rate = Number(form.exchangeRate);
  const isConversion = Boolean(receivedCurrency && receivedCurrency !== debtCurrency);
  const hasValidAmount = form.amount !== "" && Number.isFinite(received) && received > 0;
  const hasValidRate = !isConversion || (form.exchangeRate !== "" && Number.isFinite(rate) && rate > 0);
  let credit = 0;
  if (hasValidAmount && hasValidRate) {
    credit = isConversion
      ? (debtCurrency === "ARS" ? Math.round(received * rate * 100) / 100 : Math.round(received / rate * 100) / 100)
      : received;
  }
  const balance = Number(account.balance_amount || 0);
  return {
    debtCurrency, receivedCurrency, isConversion, received, credit, rate,
    hasValidAmount, hasValidRate, balance,
    exceedsBalance: credit > balance + 0.000001,
    remaining: Math.max(0, Math.round((balance - credit) * 100) / 100),
  };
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

const EMPTY_PAYMENT_FORM = {
  accountId: null,
  entityId: "",
  amount: "",
  exchangeRate: "",
  paymentDate: "",
  method: "cash",
  notes: "",

  checkBankId: "",
  checkNumber: "",
  checkIssuerName: "",
  checkIssuerDocument: "",
  checkDueDate: "",

  loading: false,
};

const CURRENT_ACCOUNT_SELECT = `
  id,
  dealership_id,
  customer_id,
  vehicle_id,
  sale_id,
  sale_amount,
  currency,
  delivered_amount,
  balance_amount,
  status,
  vehicle_label,
  plate,
  sale_snapshot,
  created_at,
  updated_at,
  customer:finance_customers(
    id,
    full_name,
    phone
  )
`;

const CURRENT_ACCOUNT_PAYMENT_SELECT = `
  id,
  dealership_id,
  current_account_id,
  entity_id,
  movement_id,
  check_id,
  amount,
  currency,
  received_amount,
  received_currency,
  exchange_rate_ars_per_usd,
  payment_date,
  payment_method,
  notes,
  created_at,
  created_by_name,
  entity:finance_entities(
    id,
    name,
    currency
  ),
  check:finance_checks(
    id,
    number,
    amount,
    currency,
    status,
    due_date,
    issuer_name,
    bank:finance_banks(
      id,
      name
    )
  )
`;

export default function FinanceCurrentAccounts() {
  const { dealershipId } = useDealership();
  const { user, profile } = useAuth();

  const [currentAccounts, setCurrentAccounts] = useState([]);
  const [currentAccountPayments, setCurrentAccountPayments] = useState([]);
  const [currentAccountSearch, setCurrentAccountSearch] = useState("");
  const [openCurrentAccountId, setOpenCurrentAccountId] = useState(null);

  const [currentAccountPaymentForm, setCurrentAccountPaymentForm] = useState(
    () => ({
      ...EMPTY_PAYMENT_FORM,
      paymentDate: todayString(),
    })
  );

  const [entities, setEntities] = useState([]);
  const [banks, setBanks] = useState([]);
  const [editAccount, setEditAccount] = useState(null);
  const [confirmFxPayment, setConfirmFxPayment] = useState(null);
  const [editReceipt,setEditReceipt] = useState(null);
  const receiptSavingRef=useRef(false);
  const paymentSavingRef = useRef(false);
  // Se mantiene el mismo ID al reintentar una solicitud idéntica por fallo de red.
  const paymentRequestRef = useRef(null);
  const [auditRows,setAuditRows] = useState([]);
  const [auditLoading,setAuditLoading] = useState(false);
  const editSavingRef=useRef(false);
  const [createAccount,setCreateAccount]=useState({customer_id:"",currency:"USD",sale_amount:"",vehicle_label:"",plate:"",note:"",loading:false});
  const [customerLookup,setCustomerLookup]=useState("");
  const [customerOptions,setCustomerOptions]=useState([]);
  const [customerLookupLoading,setCustomerLookupLoading]=useState(false);
  const [creatingCustomer,setCreatingCustomer]=useState({name:"",phone:"",loading:false});

  useEffect(()=>{
    if(!dealershipId)return;
    let cancelled=false;
    const timer=setTimeout(async()=>{
      try{setCustomerLookupLoading(true);
        let q=supabase.from("finance_customers").select("id,full_name,phone")
          .eq("dealership_id",dealershipId).order("full_name").limit(30);
        const term=customerLookup.trim().replace(/[%,()]/g," ");
        if(term)q=q.ilike("full_name",`%${term}%`);
        const {data,error}=await q;if(error)throw error;
        if(!cancelled)setCustomerOptions(data||[]);
      }catch(e){if(!cancelled)console.error("Error buscando clientes",e)}
      finally{if(!cancelled)setCustomerLookupLoading(false)};
    },250);
    return()=>{cancelled=true;clearTimeout(timer)};
  },[dealershipId,customerLookup]);

  const loadAccountAudit=async(id)=>{
    setAuditRows([]);setAuditLoading(true);
    try{const {data,error}=await supabase.from("finance_record_edit_audit")
      .select("id,edited_at,edited_by_name,edit_reason,before_data,after_data")
      .eq("dealership_id",dealershipId).eq("record_type","current_account")
      .eq("record_id",id).order("edited_at",{ascending:false}).limit(50);
      if(error)throw error;setAuditRows(data||[]);
    }catch(e){console.error(e);toast.error("No se pudo cargar el historial")}
    finally{setAuditLoading(false)};
  };
  const openAccountEdit=(acc)=>{
    setEditAccount({account:acc,sale_amount:String(acc.sale_amount??""),delivered_amount:String(acc.delivered_amount??""),
      vehicle_label:acc.vehicle_label||"",plate:acc.plate||"",reason:"",loading:false});
    loadAccountAudit(acc.id);
  };
  const saveAccountEdit=async(e)=>{
    e.preventDefault();if(!editAccount||editSavingRef.current)return;
    const total=Number(editAccount.sale_amount),delivered=Number(editAccount.delivered_amount);
    if(!Number.isFinite(total)||total<=0||!Number.isFinite(delivered)||delivered<0||delivered>total){toast.warning("Revisá total de venta y monto entregado");return}
    if(editAccount.reason.trim().length<8){toast.warning("Explicá por qué editás la cuenta (mínimo 8 caracteres)");return}
    editSavingRef.current=true;setEditAccount(v=>({...v,loading:true}));
    try{const {error}=await supabase.rpc("finance_edit_current_account_v1",{
       p_account_id:editAccount.account.id,p_sale_amount:total,p_delivered_amount:delivered,
       p_vehicle_label:editAccount.vehicle_label,p_plate:editAccount.plate,p_reason:editAccount.reason.trim()
      });if(error)throw error;toast.success("Cuenta corregida con auditoría");setEditAccount(null);
      await loadCurrentAccounts();
    }catch(err){console.error(err);toast.error(err.message||"No se pudo editar la cuenta");setEditAccount(v=>({...v,loading:false}))}
    finally{editSavingRef.current=false}
  };
  const createFinancialCustomer=async(e)=>{
    e.preventDefault();if(!creatingCustomer.name.trim())return toast.warning("Ingresá el nombre del cliente");
    setCreatingCustomer(v=>({...v,loading:true}));
    try{const {data,error}=await supabase.from("finance_customers")
      .insert({dealership_id:dealershipId,full_name:creatingCustomer.name.trim(),phone:creatingCustomer.phone.trim()||null})
      .select("id,full_name,phone").single();
      if(error)throw error;setCustomerOptions(v=>[data,...v.filter(c=>c.id!==data.id)]);
      setCreateAccount(v=>({...v,customer_id:data.id}));setCustomerLookup(data.full_name);
      setCreatingCustomer({name:"",phone:"",loading:false});toast.success("Cliente financiero creado");
    }catch(err){console.error(err);toast.error(err.message||"No se pudo crear el cliente");setCreatingCustomer(v=>({...v,loading:false}))}
  };
  const openReceiptEdit=(payment,account)=>{
    if ((account.currency || "ARS") === "ARS" && payment.received_currency === "USD") {
      toast.warning("Los cobros en USD imputados a deudas ARS deben corregirse con un procedimiento multimoneda auditado. No se permite usar la corrección anterior.");
      return;
    }
    if(payment.check_id||!payment.movement_id){toast.warning("Esta entrega no puede editarse directamente: contiene un cheque o no tiene movimiento asociado");return}
    setEditReceipt({payment,account,received_amount:String(payment.received_amount??payment.amount),reason:"",loading:false});
    loadAccountAudit(account.id);
  };
  const saveReceiptEdit=async(e)=>{
    e.preventDefault();if(!editReceipt||receiptSavingRef.current)return;
    const n=Number(editReceipt.received_amount);
    if(!Number.isFinite(n)||n<=0||Math.abs(Math.round(n*100)-n*100)>1e-7)return toast.warning("Monto inválido (máximo dos decimales)");
    if(editReceipt.reason.trim().length<8)return toast.warning("Indicá por qué se corrige el cobro");
    receiptSavingRef.current=true;setEditReceipt(v=>({...v,loading:true}));
    try{const {error}=await supabase.rpc("finance_correct_current_account_receipt_v1",{
      p_payment_id:editReceipt.payment.id,p_new_received_amount:n,p_reason:editReceipt.reason.trim()
    });if(error)throw error;
    toast.success("Cobro, movimiento y saldo corregidos con auditoría");
    const id=editReceipt.account.id;setEditReceipt(null);
    await Promise.all([loadCurrentAccounts(),loadCurrentAccountPayments(id,{force:true}),loadEntities({force:true})]);
    }catch(err){console.error(err);toast.error(err.message||"No se pudo corregir el cobro");setEditReceipt(v=>({...v,loading:false}))}
    finally{receiptSavingRef.current=false}
  };
  const saveManualAccount=async(e)=>{
    e.preventDefault();if(createAccount.loading)return;
    if(!createAccount.customer_id||Number(createAccount.sale_amount)<=0)return toast.warning("Seleccioná cliente e ingresá un monto válido");
    setCreateAccount(v=>({...v,loading:true}));
    try{const {error}=await supabase.rpc("finance_create_current_account_manual_v1",{
        p_customer_id:createAccount.customer_id,p_currency:createAccount.currency,
        p_sale_amount:Number(createAccount.sale_amount),p_vehicle_label:createAccount.vehicle_label.trim()||null,
        p_plate:createAccount.plate.trim()||null,p_note:createAccount.note.trim()||null
      });if(error)throw error;
      toast.success(`Cuenta corriente ${createAccount.currency} creada`);
      setCreateAccount({customer_id:"",currency:"USD",sale_amount:"",vehicle_label:"",plate:"",note:"",loading:false});
      setCustomerLookup("");await loadCurrentAccounts();
    }catch(err){console.error(err);toast.error(err.message||"No se pudo crear la cuenta");setCreateAccount(v=>({...v,loading:false}))}
  };
  const auditDiff=(row)=>Object.entries(row.after_data||{}).filter(([k,v])=>JSON.stringify(row.before_data?.[k]??null)!==JSON.stringify(v)).map(([k,v])=>`${k}: ${String(row.before_data?.[k]??"-")} → ${String(v??"-")}`).join(" · ");


  const entitiesLoadedRef = useRef(false);
  const banksLoadedRef = useRef(false);
  const loadedPaymentsRef = useRef(new Set());

  const loadCurrentAccounts = async () => {
    if (!dealershipId) return;

    try {
      const { data, error } = await supabase
        .from("finance_current_accounts")
        .select(CURRENT_ACCOUNT_SELECT)
        .eq("dealership_id", dealershipId)
        .order("created_at", { ascending: false });

      if (error) throw error;

      setCurrentAccounts(data || []);
    } catch (error) {
      console.error("Error cargando cuentas corrientes:", error);
      toast.error(
        error.message ||
          "No se pudieron cargar las cuentas corrientes"
      );
    }
  };

  const loadCurrentAccountPayments = async (
    accountId,
    { force = false } = {}
  ) => {
    if (!dealershipId || !accountId) return;

    if (!force && loadedPaymentsRef.current.has(accountId)) {
      return;
    }

    try {
      const { data, error } = await supabase
        .from("finance_current_account_payments")
        .select(CURRENT_ACCOUNT_PAYMENT_SELECT)
        .eq("dealership_id", dealershipId)
        .eq("current_account_id", accountId)
        .order("payment_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;

      setCurrentAccountPayments((prev) => [
        ...prev.filter(
          (payment) => payment.current_account_id !== accountId
        ),
        ...(data || []),
      ]);

      loadedPaymentsRef.current.add(accountId);
    } catch (error) {
      console.error(
        "Error cargando entregas de cuenta corriente:",
        error
      );
      toast.error(
        error.message ||
          "No se pudieron cargar las entregas de la cuenta corriente"
      );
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
          is_active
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
      toast.error(
        error.message ||
          "No se pudieron cargar las cajas y cuentas"
      );
      return [];
    }
  };

  const loadBanks = async ({ force = false } = {}) => {
    if (!dealershipId) return [];

    if (!force && banksLoadedRef.current) {
      return banks;
    }

    try {
      const { data, error } = await supabase
        .from("finance_banks")
        .select(`
          id,
          name,
          short_name
        `)
        .eq("dealership_id", dealershipId)
        .order("name", { ascending: true });

      if (error) throw error;

      const next = data || [];
      setBanks(next);
      banksLoadedRef.current = true;
      return next;
    } catch (error) {
      console.error("Error cargando bancos:", error);
      toast.error(
        error.message ||
          "No se pudieron cargar los bancos"
      );
      return [];
    }
  };

  useEffect(() => {
    if (!dealershipId) return;

    loadedPaymentsRef.current = new Set();
    entitiesLoadedRef.current = false;
    banksLoadedRef.current = false;

    setCurrentAccounts([]);
    setCurrentAccountPayments([]);
    setEntities([]);
    setBanks([]);
    setOpenCurrentAccountId(null);
    setCurrentAccountSearch("");
    setEditAccount(null);setAuditRows([]);
    setConfirmFxPayment(null);
    paymentRequestRef.current = null;
    setCreateAccount({customer_id:"",currency:"USD",sale_amount:"",vehicle_label:"",plate:"",note:"",loading:false});
    setCustomerLookup("");

    setCurrentAccountPaymentForm({
      ...EMPTY_PAYMENT_FORM,
      paymentDate: todayString(),
    });

    loadCurrentAccounts();
  }, [dealershipId]);

  const handleToggleCurrentAccount = async (accountId) => {
    if (openCurrentAccountId === accountId) {
      setOpenCurrentAccountId(null);
      return;
    }

    setOpenCurrentAccountId(accountId);
    // Evita reutilizar, al cambiar de cuenta, una caja o cotización de otro cliente.
    setCurrentAccountPaymentForm({
      ...EMPTY_PAYMENT_FORM,
      accountId,
      paymentDate: todayString(),
    });
    paymentRequestRef.current = null;
    await loadCurrentAccountPayments(accountId);
  };

  const deleteCurrentAccount = (account) => {
    const isPaid =
      account.status === "paid" ||
      Number(account.balance_amount || 0) <= 0;

    toast("¿Eliminar cuenta corriente?", {
      description: isPaid
        ? `La cuenta de ${
            account.customer?.full_name || "este cliente"
          } está saldada. Se eliminará la cuenta corriente y su detalle de entregas, pero se conservarán los movimientos históricos de Tesorería.`
        : `La cuenta todavía tiene un saldo de ${money(
            account.balance_amount,
            account.currency || "ARS"
          )}. Los movimientos históricos de Tesorería se conservarán.`,

      action: {
        label: "Eliminar",

        onClick: async () => {
          try {
            const { data: deletedRows, error } = await supabase
              .from("finance_current_accounts")
              .delete()
              .eq("id", account.id)
              .eq("dealership_id", dealershipId)
              .select("id");

            if (error) throw error;
            // Si la base no dejó borrar (por ejemplo, el rol no tiene permiso), no se avisa como si se hubiera borrado
            if (!deletedRows || deletedRows.length === 0) {
              throw new Error("Tu usuario no tiene permiso para eliminar cuentas corrientes");
            }

            if (openCurrentAccountId === account.id) {
              setOpenCurrentAccountId(null);
            }

            loadedPaymentsRef.current.delete(account.id);

            setCurrentAccountPayments((prev) =>
              prev.filter(
                (payment) =>
                  payment.current_account_id !== account.id
              )
            );

            toast.success("Cuenta corriente eliminada");
            await loadCurrentAccounts();
          } catch (error) {
            console.error(
              "Error eliminando cuenta corriente:",
              error
            );
            toast.error(
              error.message ||
                "No se pudo eliminar la cuenta corriente"
            );
          }
        },
      },

      cancel: {
        label: "Cancelar",
      },
    });
  };

  const handlePaymentMethodChange = async (accountId, method) => {
    setCurrentAccountPaymentForm((prev) => ({
      ...prev,
      accountId,
      method,
      exchangeRate: "",

      entityId:
        method === "third_party_check"
          ? ""
          : prev.entityId,

      checkBankId:
        method === "third_party_check"
          ? prev.checkBankId
          : "",

      checkNumber:
        method === "third_party_check"
          ? prev.checkNumber
          : "",

      checkIssuerName:
        method === "third_party_check"
          ? prev.checkIssuerName
          : "",

      checkIssuerDocument:
        method === "third_party_check"
          ? prev.checkIssuerDocument
          : "",

      checkDueDate:
        method === "third_party_check"
          ? prev.checkDueDate
          : "",
    }));

    if (method === "third_party_check") {
      await loadBanks();
    } else {
      await loadEntities();
    }
  };

  const registerCurrentAccountPayment = async (accountId, confirmedFx = false) => {
    if (paymentSavingRef.current) return;
    const account = currentAccounts.find((item) => item.id === accountId);
    const form = currentAccountPaymentForm;

    if (!account || form.accountId !== accountId) {
      toast.warning("Seleccioná nuevamente la cuenta corriente");
      return;
    }

    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 ||
        Math.abs(Math.round(amount * 100) - amount * 100) > 0.000001) {
      toast.warning("Ingresá un importe positivo con hasta dos decimales");
      return;
    }

    const isCheck = form.method === "third_party_check";
    const isUSDAccount = (account.currency || "ARS") === "USD";
    const selectedEntity = entities.find((item) => item.id === form.entityId);

    if (isUSDAccount && isCheck) {
      toast.warning("Los cheques USD requieren un circuito de conciliación específico.");
      return;
    }

    if (isCheck) {
      if (!form.checkNumber.trim()) {
        toast.warning("Ingresá el número del cheque");
        return;
      }
      if (!form.checkDueDate) {
        toast.warning("Ingresá la fecha de pago / vencimiento del cheque");
        return;
      }
    } else if (!selectedEntity || selectedEntity.is_active === false || !["ARS", "USD"].includes(selectedEntity.currency)) {
      toast.warning("Seleccioná una caja o cuenta de ingreso válida en ARS o USD");
      return;
    }

    const preview = previewCurrentAccountReceipt(account, form, entities);
    const rate = preview.rate;
    if (preview.isConversion &&
        (!preview.hasValidRate || rate > 100000000 ||
         Math.abs(Math.round(rate * 10000) - rate * 10000) > 0.000001)) {
      toast.warning("Ingresá una cotización ARS por USD positiva con hasta cuatro decimales");
      return;
    }
    if (!Number.isFinite(preview.credit) || preview.credit <= 0 || preview.exceedsBalance) {
      toast.warning("El equivalente de la entrega debe ser mayor que cero y no superar la deuda pendiente");
      return;
    }

    const arsDebtPaidInUsd = !isCheck && !isUSDAccount && selectedEntity.currency === "USD";
    if (arsDebtPaidInUsd && !confirmedFx) {
      setConfirmFxPayment({
        accountId: account.id,
        customer: account.customer?.full_name || "Cliente",
        entity: selectedEntity.name,
        received: amount,
        rate,
        credited: preview.credit,
        remaining: preview.remaining,
        date: form.paymentDate || todayString(),
      });
      return;
    }
    paymentSavingRef.current = true;
    setCurrentAccountPaymentForm((prev) => ({ ...prev, loading: true }));

    try {
      if (arsDebtPaidInUsd) {
        // La huella impide duplicar un cobro si hubo timeout y se reintenta igual.
        const fingerprint = JSON.stringify({
          dealershipId, accountId, entityId: form.entityId, amount,
          rate, date: form.paymentDate || todayString(), method: form.method,
          notes: form.notes?.trim() || "",
        });
        if (paymentRequestRef.current?.fingerprint !== fingerprint) {
          const requestId = globalThis.crypto?.randomUUID?.();
          if (!requestId) throw new Error("El navegador no permite generar el identificador seguro del cobro");
          paymentRequestRef.current = { fingerprint, requestId };
        }
        const { data, error } = await supabase.rpc("finance_receive_ars_current_account_in_usd_v1", {
          p_request_id: paymentRequestRef.current.requestId,
          p_account_id: account.id,
          p_entity_id: form.entityId,
          p_received_amount: amount,
          p_rate_ars_per_usd: rate,
          p_payment_date: form.paymentDate || todayString(),
          p_payment_method: form.method,
          p_notes: form.notes?.trim() || null,
        });
        if (error) throw error;
        toast.success(data?.already_processed
          ? "Este cobro ya se había registrado; no se volvió a acreditar"
          : "USD acreditados y deuda en pesos descontada");
      } else if (isUSDAccount) {
        const { error } = await supabase.rpc("finance_receive_usd_current_account_v1", {
          p_account_id: account.id,
          p_entity_id: form.entityId,
          p_received_amount: amount,
          p_rate_ars_per_usd: selectedEntity.currency === "ARS" ? rate : null,
          p_payment_date: form.paymentDate || todayString(),
          p_payment_method: form.method,
          p_notes: form.notes?.trim() || null,
        });
        if (error) throw error;
        toast.success("Cobro acreditado y saldo USD actualizado");
      } else {
        // Mantiene intacto el circuito existente de deudas en ARS cobradas en ARS o cheques.
        const { error } = await supabase.rpc("register_current_account_receipt", {
          _current_account_id: account.id,
          _amount: amount,
          _payment_date: form.paymentDate || todayString(),
          _payment_method: form.method,
          _entity_id: isCheck ? null : form.entityId,
          _notes: form.notes?.trim() || null,
          _check_bank_id: isCheck && form.checkBankId ? form.checkBankId : null,
          _check_number: isCheck ? form.checkNumber.trim() : null,
          _check_issuer_name: isCheck ? form.checkIssuerName.trim() || null : null,
          _check_issuer_document: isCheck ? form.checkIssuerDocument.trim() || null : null,
          _check_due_date: isCheck ? form.checkDueDate : null,
          _created_by_name: profile?.name || user?.email || "Usuario",
        });
        if (error) throw error;
        toast.success(isCheck
          ? "Entrega registrada y cheque agregado a Tesorería"
          : "Entrega registrada en cuenta corriente y Tesorería");
      }

      paymentRequestRef.current = null;
      setCurrentAccountPaymentForm({ ...EMPTY_PAYMENT_FORM, paymentDate: todayString() });
      await Promise.all([
        loadCurrentAccounts(),
        loadCurrentAccountPayments(account.id, { force: true }),
        !isCheck ? loadEntities({ force: true }) : Promise.resolve(),
      ]);
    } catch (error) {
      console.error("Error registrando entrega:", error);
      toast.error(error.message || "No se pudo registrar la entrega");
      setCurrentAccountPaymentForm((prev) => ({ ...prev, loading: false }));
    } finally {
      paymentSavingRef.current = false;
    }
  };

  const filteredCurrentAccounts = useMemo(() => {
    const query = String(
      currentAccountSearch || ""
    )
      .trim()
      .toLowerCase();

    if (!query) return currentAccounts;

    return currentAccounts.filter((account) =>
      [
        account.customer?.full_name,
        account.customer?.phone,
        account.vehicle_label,
        account.plate,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [currentAccounts, currentAccountSearch]);

  const totalCurrentAccountBalance = useMemo(()=>({
    ARS:currentAccounts.filter(a=>(a.currency||"ARS")==="ARS").reduce((sum,a)=>sum+Number(a.balance_amount||0),0),
    USD:currentAccounts.filter(a=>a.currency==="USD").reduce((sum,a)=>sum+Number(a.balance_amount||0),0)
  }),[currentAccounts]);

  const openCurrentAccountsCount = useMemo(
    () =>
      currentAccounts.filter(
        (account) =>
          account.status !== "paid" &&
          Number(account.balance_amount || 0) > 0
      ).length,
    [currentAccounts]
  );

  return (
    <div className="fin-verticalView fin-currentAccountsView">
      <div className="fin-panel">
        <SectionTitle
          icon={CreditCard}
          title="Cuentas corrientes"
          description="Ventas asociadas a clientes, detalle de lo entregado y saldo pendiente por cobrar."
        />

        <div className="fin-currentAccountMetrics">
          <div className="metric-card">
            <span>Cuentas abiertas</span>
            <strong>{openCurrentAccountsCount}</strong>
          </div>

          <div className="metric-card alert">
            <span>Saldo pendiente total</span>
            <strong>
              {money(totalCurrentAccountBalance.ARS,"ARS")}
            </strong>
          </div>
        </div>

        <div className="fin-currentAccountCurrencyMetric"><span>Saldo pendiente USD</span><strong>{money(totalCurrentAccountBalance.USD,"USD")}</strong></div>
        <details className="fin-manualAccountBox"><summary><Plus size={16}/> Crear cuenta corriente en ARS o USD</summary>
         <form onSubmit={saveManualAccount} className="fin-formGrid fin-auditForm">
          <div className="fin-field full"><label>Buscar cliente financiero</label><input placeholder="Escribí nombre para buscar..." value={customerLookup} onChange={e=>{setCustomerLookup(e.target.value);setCreateAccount(v=>({...v,customer_id:""}))}}/>
           <select required value={createAccount.customer_id} onChange={e=>{const id=e.target.value;setCreateAccount(v=>({...v,customer_id:id}))}}>
            <option value="">{customerLookupLoading?"Buscando...":"Seleccionar cliente"}</option>
            {customerOptions.map(c=><option key={c.id} value={c.id}>{c.full_name}{c.phone?` · ${c.phone}`:""}</option>)}
           </select></div>
          <div className="fin-field"><label>Moneda de la cuenta</label><select value={createAccount.currency} onChange={e=>setCreateAccount(v=>({...v,currency:e.target.value}))}><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></select></div>
          <div className="fin-field"><label>Importe total ({createAccount.currency})</label><input type="number" min="0.01" step="0.01" value={createAccount.sale_amount} onChange={e=>setCreateAccount(v=>({...v,sale_amount:e.target.value}))}/></div>
          <div className="fin-field"><label>Vehículo / concepto</label><input value={createAccount.vehicle_label} onChange={e=>setCreateAccount(v=>({...v,vehicle_label:e.target.value}))}/></div>
          <div className="fin-field"><label>Patente (opcional)</label><input value={createAccount.plate} onChange={e=>setCreateAccount(v=>({...v,plate:e.target.value}))}/></div>
          <div className="fin-field full"><label>Observación de creación</label><textarea value={createAccount.note} onChange={e=>setCreateAccount(v=>({...v,note:e.target.value}))}/></div>
          <button type="submit" disabled={createAccount.loading}>{createAccount.loading?"Creando...":"Crear cuenta corriente"}</button>
         </form>
         <form className="fin-formGrid fin-newCustomerBlock" onSubmit={createFinancialCustomer}>
          <div className="fin-field full"><strong>¿El cliente no figura?</strong><small>Creá su ficha financiera sin salir de esta pantalla.</small></div>
          <div className="fin-field"><label>Nombre del nuevo cliente</label><input value={creatingCustomer.name} onChange={e=>setCreatingCustomer(v=>({...v,name:e.target.value}))}/></div>
          <div className="fin-field"><label>Teléfono (opcional)</label><input value={creatingCustomer.phone} onChange={e=>setCreatingCustomer(v=>({...v,phone:e.target.value}))}/></div>
          <button type="submit" disabled={creatingCustomer.loading}>{creatingCustomer.loading?"Creando...":"Crear cliente"}</button>
         </form>
        </details>
        <div className="fin-searchBox">
          <input
            placeholder="Buscar por cliente, teléfono, vehículo o patente..."
            value={currentAccountSearch}
            onChange={(event) =>
              setCurrentAccountSearch(
                event.target.value
              )
            }
          />
        </div>

        <div className="fin-cardList">
          {filteredCurrentAccounts.length === 0 && (
            <p className="fin-empty">
              No hay cuentas corrientes registradas.
            </p>
          )}

          {filteredCurrentAccounts.map((account) => {
            const isOpen =
              openCurrentAccountId === account.id;

            const payments =
              currentAccountPayments.filter(
                (payment) =>
                  payment.current_account_id ===
                  account.id
              );

            const snapshot =
              account.sale_snapshot || {};

            const saleChecks =
              Array.isArray(snapshot.cheques)
                ? snapshot.cheques
                : [];

            const accountPaid =
              account.status === "paid" ||
              Number(account.balance_amount || 0) <= 0;

            return (
              <div
                className={`fin-currentAccountCard ${
                  accountPaid
                    ? "fin-completedOperation"
                    : ""
                }`}
                key={account.id}
              >
                <div className="fin-currentAccountHeaderRow">
                  <button
                    type="button"
                    className="fin-currentAccountHeader"
                    onClick={() =>
                      handleToggleCurrentAccount(
                        account.id
                      )
                    }
                  >
                    <div>
                      <strong>
                        {account.customer?.full_name ||
                          "Cliente"}
                      </strong>

                      <p>
                        {account.vehicle_label ||
                          "Vehículo"}{" "}
                        · {account.plate || "-"}
                      </p>
                    </div>

                    <div className="fin-currentAccountBalance">
                      <span>Saldo pendiente</span>

                      <strong>
                        {money(
                          account.balance_amount,
                          account.currency || "ARS"
                        )}
                      </strong>

                      <span
                        className={`status-badge ${
                          Number(
                            account.balance_amount || 0
                          ) <= 0
                            ? "good"
                            : "warn"
                        }`}
                      >
                        {Number(
                          account.balance_amount || 0
                        ) <= 0
                          ? "Cancelada"
                          : "Pendiente"}
                      </span>
                    </div>
                  </button>

                  <button type="button" className="mini-btn fin-btn-light" onClick={()=>openAccountEdit(account)}><Pencil size={14}/> Editar</button>
                  <button
                    type="button"
                    className="mini-btn fin-btn-danger fin-currentAccountDelete"
                    onClick={() =>
                      deleteCurrentAccount(account)
                    }
                  >
                    <Trash2 size={14} />
                    Eliminar
                  </button>
                </div>

                {accountPaid && (
                  <div className="fin-cleanupRecommendation">
                    <span className="fin-completedDot" />

                    <div>
                      <strong>Cuenta saldada</strong>

                      <p>
                        Pago completado. Se recomienda
                        eliminar esta cuenta y, si el
                        cliente ya no tiene otras deudas
                        o planes activos, eliminar también
                        su ficha de clientes para mantener
                        Tesorería limpia.
                      </p>
                    </div>
                  </div>
                )}

                {isOpen && (
                  <div className="fin-currentAccountBody">
                    <div className="fin-currentAccountSummary">
                      <div>
                        <span>Valor venta</span>
                        <strong>
                          {money(
                            account.sale_amount,
                            account.currency || "ARS"
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>Total entregado</span>
                        <strong>
                          {money(
                            account.delivered_amount,
                            account.currency || "ARS"
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>Saldo</span>
                        <strong>
                          {money(
                            account.balance_amount,
                            account.currency || "ARS"
                          )}
                        </strong>
                      </div>
                    </div>

                    <div className="fin-currentAccountDetailGrid">
                      {snapshot.efectivo && (
                        <div>
                          <span>Efectivo</span>
                          <strong>
                            {money(
                              snapshot.efectivo.amount,
                              "ARS"
                            )}
                          </strong>
                        </div>
                      )}

                      {snapshot.transferencia && (
                        <div>
                          <span>Transferencia</span>
                          <strong>
                            {money(
                              snapshot.transferencia
                                .amount,
                              "ARS"
                            )}
                          </strong>
                        </div>
                      )}

                      {snapshot.dolares && (
                        <div>
                          <span>Dólares</span>
                          <strong>
                            {money(
                              snapshot.dolares
                                .amount_usd,
                              "USD"
                            )}{" "}
                            · cotización $
                            {Number(
                              snapshot.dolares
                                .exchange_rate || 0
                            ).toLocaleString("es-AR")}
                          </strong>
                        </div>
                      )}

                      {snapshot.permuta && (
                        <div>
                          <span>Permuta</span>
                          <strong>
                            {snapshot.permuta.marca}{" "}
                            {snapshot.permuta.modelo} ·{" "}
                            {money(
                              snapshot.permuta.valor,
                              "ARS"
                            )}
                          </strong>
                        </div>
                      )}
                    </div>

                    {saleChecks.length > 0 && (
                      <>
                        <h4 className="fin-subTitle">
                          Cheques entregados
                        </h4>

                        <div className="fin-tableWrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Número</th>
                                <th>Monto</th>
                                <th>Vencimiento</th>
                              </tr>
                            </thead>

                            <tbody>
                              {saleChecks.map(
                                (check, index) => (
                                  <tr
                                    key={`${check.number}-${index}`}
                                  >
                                    <td>
                                      {check.number}
                                    </td>
                                    <td>
                                      {money(
                                        check.amount,
                                        "ARS"
                                      )}
                                    </td>
                                    <td>
                                      {formatDateAR(
                                        check.due_date
                                      )}
                                    </td>
                                  </tr>
                                )
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                    <h4 className="fin-subTitle">
                      Entregas posteriores
                    </h4>

                    <div className="fin-tableWrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Fecha</th>
                            <th>Monto</th>
                            <th>Cuenta / cheque</th>
                            <th>Método</th>
                            <th>Nota</th>
                            <th>Acciones</th>
                          </tr>
                        </thead>

                        <tbody>
                          {payments.length === 0 && (
                            <tr>
                              <td colSpan="6">
                                Sin entregas posteriores.
                              </td>
                            </tr>
                          )}

                          {payments.map((payment) => (
                            <tr key={payment.id}>
                              <td>
                                {formatDateAR(
                                  payment.payment_date
                                )}
                              </td>
                              <td>
                                {money(
                                  payment.amount,
                                  account.currency || "ARS"
                                )}
                              </td>
                              <td>
                                {payment.check
                                  ? `Cheque ${
                                      payment.check
                                        .number
                                    }${
                                      payment.check
                                        .bank?.name
                                        ? ` · ${payment.check.bank.name}`
                                        : ""
                                    }`
                                  : payment.entity
                                      ?.name || "-"}
                              </td>
                              <td>
                                {payment.payment_method ===
                                "third_party_check"
                                  ? "Cheque"
                                  : payment.payment_method ===
                                      "cash"
                                    ? "Efectivo"
                                    : payment.payment_method ===
                                        "transfer"
                                      ? "Transferencia"
                                      : payment.payment_method ===
                                          "other"
                                        ? "Otro"
                                        : payment.payment_method ||
                                          "-"}
                              </td>
                              <td>
                                {payment.received_currency && payment.received_currency !== (account.currency || "ARS") ? (
                                  <div className="fin-currentAccountReceiptFx">
                                    <strong>{money(payment.received_amount, payment.received_currency)} recibidos</strong>
                                    <span>Imputados: {money(payment.amount, account.currency || "ARS")}</span>
                                    <span>Cotización: {Number(payment.exchange_rate_ars_per_usd).toLocaleString("es-AR", { maximumFractionDigits: 4 })} ARS/USD</span>
                                  </div>
                                ) : null}
                                {payment.notes || (!payment.received_currency || payment.received_currency === (account.currency || "ARS") ? "-" : "")}
                              </td>
                              <td><button type="button" className="mini-btn fin-btn-light" title={(account.currency || "ARS") === "ARS" && payment.received_currency === "USD" ? "La corrección de cobros multimoneda necesita un procedimiento específico" : "Corregir entrega"} disabled={Boolean(payment.check_id) || !payment.movement_id || ((account.currency || "ARS") === "ARS" && payment.received_currency === "USD")} onClick={()=>openReceiptEdit(payment,account)}>Corregir</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {Number(
                      account.balance_amount || 0
                    ) > 0 && (
                      <div className="fin-currentAccountPaymentBox">
                        <h4>
                          Registrar nueva entrega
                        </h4>

                        <div className="fin-formGrid">
                          <div className="fin-field">
                            <label>Monto recibido {currentAccountPaymentForm.accountId === account.id && currentAccountPaymentForm.method === "third_party_check" ? "(ARS · cheque)" : currentAccountPaymentForm.accountId === account.id && entities.find((item) => item.id === currentAccountPaymentForm.entityId)?.currency ? `(${entities.find((item) => item.id === currentAccountPaymentForm.entityId)?.currency})` : "(según caja seleccionada)"}</label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              onWheel={(e) => e.currentTarget.blur()}
                              value={
                                currentAccountPaymentForm.accountId ===
                                account.id
                                  ? currentAccountPaymentForm.amount
                                  : ""
                              }
                              onFocus={() => {
                                setCurrentAccountPaymentForm(
                                  (prev) => ({
                                    ...prev,
                                    accountId:
                                      account.id,
                                  })
                                );

                                if (
                                  currentAccountPaymentForm.method !==
                                  "third_party_check"
                                ) {
                                  loadEntities();
                                }
                              }}
                              onChange={(event) =>
                                setCurrentAccountPaymentForm(
                                  (prev) => ({
                                    ...prev,
                                    accountId:
                                      account.id,
                                    amount:
                                      event.target.value,
                                  })
                                )
                              }
                            />
                          </div>

                          <div className="fin-field">
                            <label>Método de pago</label>
                            <select
                              value={
                                currentAccountPaymentForm.accountId ===
                                account.id
                                  ? currentAccountPaymentForm.method
                                  : "cash"
                              }
                              onFocus={() => {
                                if (
                                  currentAccountPaymentForm.accountId !==
                                    account.id ||
                                  currentAccountPaymentForm.method !==
                                    "third_party_check"
                                ) {
                                  loadEntities();
                                }
                              }}
                              onChange={(event) =>
                                handlePaymentMethodChange(
                                  account.id,
                                  event.target.value
                                )
                              }
                            >
                              <option value="cash">
                                Efectivo
                              </option>
                              <option value="transfer">
                                Transferencia
                              </option>
                              {(account.currency || "ARS")!=="USD" && <option value="third_party_check">Cheque</option>}
                              <option value="other">
                                Otro
                              </option>
                            </select>
                          </div>

                          {!(
                            currentAccountPaymentForm.accountId ===
                              account.id &&
                            currentAccountPaymentForm.method ===
                              "third_party_check"
                          ) && (
                            <div className="fin-field">
                              <label>
                                Caja / cuenta de ingreso
                              </label>
                              <select
                                value={
                                  currentAccountPaymentForm.accountId ===
                                  account.id
                                    ? currentAccountPaymentForm.entityId
                                    : ""
                                }
                                onFocus={() =>
                                  loadEntities()
                                }
                                onChange={(event) =>
                                  setCurrentAccountPaymentForm(
                                    (prev) => ({
                                      ...prev,
                                      accountId:
                                        account.id,
                                      entityId:
                                        event.target.value,
                                      exchangeRate: "",
                                    })
                                  )
                                }
                              >
                                <option value="">
                                  Seleccionar cuenta
                                </option>

                                {entities.filter(entity => entity.is_active !== false && ["ARS", "USD"].includes(entity.currency)).map(
                                  (entity) => (
                                    <option
                                      key={entity.id}
                                      value={entity.id}
                                    >
                                      {entity.name} ·
                                      {entity.currency} ·{" "}
                                      {money(
                                        entity.current_balance,
                                        entity.currency
                                      )}
                                    </option>
                                  )
                                )}
                              </select>
                            </div>
                          )}

                          <div className="fin-field">
                            <label>
                              Fecha de entrega
                            </label>
                            <input
                              type="date"
                              value={
                                currentAccountPaymentForm.accountId ===
                                account.id
                                  ? currentAccountPaymentForm.paymentDate
                                  : todayString()
                              }
                              onChange={(event) =>
                                setCurrentAccountPaymentForm(
                                  (prev) => ({
                                    ...prev,
                                    accountId:
                                      account.id,
                                    paymentDate:
                                      event.target.value,
                                  })
                                )
                              }
                            />
                          </div>

                          {currentAccountPaymentForm.accountId ===
                            account.id &&
                            currentAccountPaymentForm.method ===
                              "third_party_check" && (
                              <div className="fin-currentAccountCheckBox full">
                                <div className="fin-currentAccountCheckIntro">
                                  <div>
                                    <strong>
                                      Cheque recibido
                                    </strong>
                                    <p>
                                      El cheque se registrará
                                      automáticamente como
                                      cheque de tercero
                                      pendiente. No impactará
                                      en ninguna caja o banco
                                      hasta que lo cobres o
                                      deposites.
                                    </p>
                                  </div>
                                </div>

                                <div className="fin-formGrid">
                                  <div className="fin-field">
                                    <label>
                                      Número de cheque *
                                    </label>
                                    <input
                                      value={
                                        currentAccountPaymentForm.checkNumber
                                      }
                                      onChange={(event) =>
                                        setCurrentAccountPaymentForm(
                                          (prev) => ({
                                            ...prev,
                                            accountId:
                                              account.id,
                                            checkNumber:
                                              event.target
                                                .value,
                                          })
                                        )
                                      }
                                      placeholder="Ej: 001245"
                                    />
                                  </div>

                                  <div className="fin-field">
                                    <label>Banco</label>
                                    <select
                                      value={
                                        currentAccountPaymentForm.checkBankId
                                      }
                                      onFocus={() =>
                                        loadBanks()
                                      }
                                      onChange={(event) =>
                                        setCurrentAccountPaymentForm(
                                          (prev) => ({
                                            ...prev,
                                            accountId:
                                              account.id,
                                            checkBankId:
                                              event.target
                                                .value,
                                          })
                                        )
                                      }
                                    >
                                      <option value="">
                                        Banco no especificado
                                      </option>

                                      {banks.map(
                                        (bank) => (
                                          <option
                                            key={bank.id}
                                            value={bank.id}
                                          >
                                            {bank.name}
                                          </option>
                                        )
                                      )}
                                    </select>
                                  </div>

                                  <div className="fin-field">
                                    <label>
                                      Librador / titular
                                    </label>
                                    <input
                                      value={
                                        currentAccountPaymentForm.checkIssuerName
                                      }
                                      onChange={(event) =>
                                        setCurrentAccountPaymentForm(
                                          (prev) => ({
                                            ...prev,
                                            accountId:
                                              account.id,
                                            checkIssuerName:
                                              event.target
                                                .value,
                                          })
                                        )
                                      }
                                      placeholder={
                                        account.customer
                                          ?.full_name ||
                                        "Nombre del librador"
                                      }
                                    />
                                  </div>

                                  <div className="fin-field">
                                    <label>
                                      CUIT / DNI librador
                                    </label>
                                    <input
                                      value={
                                        currentAccountPaymentForm.checkIssuerDocument
                                      }
                                      onChange={(event) =>
                                        setCurrentAccountPaymentForm(
                                          (prev) => ({
                                            ...prev,
                                            accountId:
                                              account.id,
                                            checkIssuerDocument:
                                              event.target
                                                .value,
                                          })
                                        )
                                      }
                                      placeholder="Opcional"
                                    />
                                  </div>

                                  <div className="fin-field">
                                    <label>
                                      Fecha de pago /
                                      vencimiento *
                                    </label>
                                    <input
                                      type="date"
                                      value={
                                        currentAccountPaymentForm.checkDueDate
                                      }
                                      onChange={(event) =>
                                        setCurrentAccountPaymentForm(
                                          (prev) => ({
                                            ...prev,
                                            accountId:
                                              account.id,
                                            checkDueDate:
                                              event.target
                                                .value,
                                          })
                                        )
                                      }
                                    />
                                  </div>

                                  <div className="fin-currentAccountCheckAmount">
                                    <span>
                                      Monto del cheque
                                    </span>
                                    <strong>
                                      {money(
                                        Number(
                                          currentAccountPaymentForm.amount ||
                                            0
                                        ),
                                        "ARS"
                                      )}
                                    </strong>
                                    <small>
                                      Se toma
                                      automáticamente del
                                      monto de la entrega.
                                    </small>
                                  </div>
                                </div>
                              </div>
                            )}

                          {currentAccountPaymentForm.accountId === account.id &&
                            currentAccountPaymentForm.method !== "third_party_check" &&
                            (() => {
                              const preview = previewCurrentAccountReceipt(account, currentAccountPaymentForm, entities);
                              if (!preview.isConversion) return null;
                              return (
                                <div className="fin-field full fin-currentAccountFxPanel">
                                  <div className="fin-currentAccountFxHeader">
                                    <div>
                                      <strong>Conversión de moneda</strong>
                                      <p>Recibís {preview.receivedCurrency} y descontás una deuda en {preview.debtCurrency}.</p>
                                    </div>
                                    <span className="fin-currentAccountFxBadge">Cotización registrada</span>
                                  </div>
                                  <label htmlFor={`fx-rate-${account.id}`}>Cotización utilizada · 1 USD = cuántos ARS *</label>
                                  <input
                                    id={`fx-rate-${account.id}`}
                                    type="number"
                                    min="0.0001"
                                    step="0.0001"
                                    value={currentAccountPaymentForm.exchangeRate}
                                    onWheel={(event) => event.currentTarget.blur()}
                                    onChange={(event) => setCurrentAccountPaymentForm((prev) => ({
                                      ...prev, exchangeRate: event.target.value,
                                    }))}
                                    placeholder="Ej.: 1450"
                                  />
                                  <div className="fin-currentAccountFxSummary">
                                    <div><span>Dinero que ingresa a la caja</span>
                                      <strong>{preview.hasValidAmount ? money(preview.received, preview.receivedCurrency) : "—"}</strong>
                                    </div>
                                    <div><span>Importe descontado de la deuda</span>
                                      <strong>{preview.hasValidAmount && preview.hasValidRate ? money(preview.credit, preview.debtCurrency) : "—"}</strong>
                                    </div>
                                    <div><span>Saldo que quedaría</span>
                                      <strong>{preview.hasValidAmount && preview.hasValidRate ? money(preview.remaining, preview.debtCurrency) : "—"}</strong>
                                    </div>
                                  </div>
                                  {preview.exceedsBalance ? (
                                    <p className="fin-currentAccountFxError">El equivalente supera el saldo de la cuenta. Ajustá el importe recibido: no se registra vuelto automático.</p>
                                  ) : (
                                    <p className="fin-currentAccountFxHelp">Se guarda una sola entrada de dinero en {preview.receivedCurrency}, con la cotización y su imputación a la deuda en {preview.debtCurrency}. Los importes se confirman en el servidor.</p>
                                  )}
                                </div>
                              );
                            })()}
                          <div className="fin-field full">
                            <label>Nota</label>
                            <input
                              value={
                                currentAccountPaymentForm.accountId ===
                                account.id
                                  ? currentAccountPaymentForm.notes
                                  : ""
                              }
                              onChange={(event) =>
                                setCurrentAccountPaymentForm(
                                  (prev) => ({
                                    ...prev,
                                    accountId:
                                      account.id,
                                    notes:
                                      event.target.value,
                                  })
                                )
                              }
                              placeholder="Detalle opcional"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              registerCurrentAccountPayment(
                                account.id
                              )
                            }
                            disabled={
                              currentAccountPaymentForm.loading
                            }
                          >
                            {currentAccountPaymentForm.loading
                              ? "Registrando..."
                              : currentAccountPaymentForm.accountId ===
                                    account.id &&
                                  currentAccountPaymentForm.method ===
                                    "third_party_check"
                                ? "Registrar entrega y cheque"
                                : currentAccountPaymentForm.accountId === account.id &&
                                  (account.currency || "ARS") === "ARS" &&
                                  entities.find((entity) => entity.id === currentAccountPaymentForm.entityId)?.currency === "USD"
                                  ? "Revisar cobro en USD"
                                  : "Registrar entrega"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {confirmFxPayment && (
        <div className="fin-modalOverlay" role="presentation" onClick={() => !currentAccountPaymentForm.loading && setConfirmFxPayment(null)}>
          <div className="fin-modal fin-fxConfirmModal" role="dialog" aria-modal="true" aria-labelledby="fin-fx-confirm-title" onClick={(event) => event.stopPropagation()}>
            <div className="fin-modalHeader">
              <div>
                <h3 id="fin-fx-confirm-title">Confirmar cobro en dólares</h3>
                <p>Vas a acreditar dinero real en una caja USD y reducir una deuda ARS.</p>
              </div>
              <button type="button" className="mini-btn fin-btn-light" disabled={currentAccountPaymentForm.loading} onClick={() => setConfirmFxPayment(null)}>Cerrar</button>
            </div>
            <div className="fin-fxConfirmSummary">
              <div><span>Cliente</span><strong>{confirmFxPayment.customer}</strong></div>
              <div><span>Caja de ingreso</span><strong>{confirmFxPayment.entity}</strong></div>
              <div><span>Ingreso real a la caja</span><strong>{money(confirmFxPayment.received, "USD")}</strong></div>
              <div><span>Cotización (ARS/USD)</span><strong>{confirmFxPayment.rate.toLocaleString("es-AR", { maximumFractionDigits: 4 })}</strong></div>
              <div><span>Descuento de deuda ARS</span><strong>{money(confirmFxPayment.credited, "ARS")}</strong></div>
              <div><span>Saldo posterior de deuda</span><strong>{money(confirmFxPayment.remaining, "ARS")}</strong></div>
              <div><span>Fecha del cobro</span><strong>{formatDateAR(confirmFxPayment.date)}</strong></div>
            </div>
            <p className="fin-fxConfirmHint">La operación guarda el ingreso USD y la imputación ARS en una única transacción, sin crear un segundo ingreso en pesos.</p>
            <div className="fin-modalActions">
              <button type="button" className="mini-btn fin-btn-light" disabled={currentAccountPaymentForm.loading} onClick={() => setConfirmFxPayment(null)}>Cancelar</button>
              <button type="button" disabled={currentAccountPaymentForm.loading} onClick={() => {
                const accountId = confirmFxPayment.accountId;
                setConfirmFxPayment(null);
                registerCurrentAccountPayment(accountId, true);
              }}>{currentAccountPaymentForm.loading ? "Registrando..." : "Confirmar y registrar cobro"}</button>
            </div>
          </div>
        </div>
      )}
      {editReceipt&&<div className="fin-modalOverlay" onClick={()=>!editReceipt.loading&&setEditReceipt(null)}>
        <div className="fin-modal fin-editAuditModal" onClick={e=>e.stopPropagation()}>
          <div className="fin-modalHeader"><div><h3>Corregir entrega registrada</h3><p>Se actualizará el cobro, el movimiento de Tesorería y el saldo en una sola transacción.</p></div><button className="mini-btn fin-btn-light" disabled={editReceipt.loading} onClick={()=>setEditReceipt(null)}>Cerrar</button></div>
          <form className="fin-formGrid" onSubmit={saveReceiptEdit}>
           <div className="fin-field"><label>Importe original</label><strong>{money(editReceipt.payment.received_amount??editReceipt.payment.amount,editReceipt.payment.received_currency||editReceipt.payment.currency||"ARS")}</strong></div>
           <div className="fin-field"><label>Importe recibido corregido ({editReceipt.payment.received_currency||editReceipt.payment.currency||"ARS"})</label><input type="number" min="0.01" step="0.01" value={editReceipt.received_amount} onChange={e=>setEditReceipt(v=>({...v,received_amount:e.target.value}))}/></div>
           <div className="fin-field full"><label>Responsable (sesión activa)</label><input readOnly value={profile?.name||profile?.full_name||user?.email||"Usuario autenticado"}/></div>
           <div className="fin-field full"><label>Motivo obligatorio</label><textarea required minLength={8} value={editReceipt.reason} onChange={e=>setEditReceipt(v=>({...v,reason:e.target.value}))} placeholder="Ej.: se cargó incorrectamente el importe recibido..."/></div>
           <div className="fin-modalActions fin-field full"><button type="button" className="mini-btn fin-btn-light" disabled={editReceipt.loading} onClick={()=>setEditReceipt(null)}>Cancelar</button><button type="submit" disabled={editReceipt.loading}>{editReceipt.loading?"Corrigiendo...":"Aplicar corrección"}</button></div>
          </form>
          <div className="fin-auditHistory"><h4>Historial de la cuenta</h4>{auditLoading?<p>Cargando...</p>:auditRows.map(a=><div className="fin-auditHistoryItem" key={a.id}><strong>{a.edited_by_name} · {new Date(a.edited_at).toLocaleString("es-AR")}</strong><p>{a.edit_reason}</p><small>{auditDiff(a)}</small></div>)}</div>
        </div>
      </div>}
      {editAccount&&<div className="fin-modalOverlay" onClick={()=>!editAccount.loading&&setEditAccount(null)}>
        <div className="fin-modal fin-editAuditModal" onClick={e=>e.stopPropagation()}>
         <div className="fin-modalHeader"><div><h3>Editar cuenta corriente</h3><p>{editAccount.account.customer?.full_name} · {editAccount.account.currency||"ARS"}. Los cambios no generan ni corrigen movimientos de caja.</p></div><button type="button" className="mini-btn fin-btn-light" disabled={editAccount.loading} onClick={()=>setEditAccount(null)}>Cerrar</button></div>
         <form className="fin-formGrid" onSubmit={saveAccountEdit}>
          <div className="fin-field"><label>Valor total ({editAccount.account.currency||"ARS"})</label><input type="number" min="0.01" step="0.01" value={editAccount.sale_amount} onChange={e=>setEditAccount(v=>({...v,sale_amount:e.target.value}))}/></div>
          <div className="fin-field"><label>Total entregado ({editAccount.account.currency||"ARS"})</label><input type="number" min="0" step="0.01" value={editAccount.delivered_amount} onChange={e=>setEditAccount(v=>({...v,delivered_amount:e.target.value}))}/><small className="fin-helpText">Si existen cobros posteriores registrados no se puede editar esta cifra desde aquí.</small></div>
          <div className="fin-field full fin-editPreview"><span>Nuevo saldo calculado</span><strong>{money(Number(editAccount.sale_amount||0)-Number(editAccount.delivered_amount||0),editAccount.account.currency||"ARS")}</strong></div>
          <div className="fin-field"><label>Vehículo / concepto</label><input value={editAccount.vehicle_label} onChange={e=>setEditAccount(v=>({...v,vehicle_label:e.target.value}))}/></div>
          <div className="fin-field"><label>Patente</label><input value={editAccount.plate} onChange={e=>setEditAccount(v=>({...v,plate:e.target.value}))}/></div>
          <div className="fin-field full"><label>Responsable (sesión activa)</label><input readOnly value={profile?.name||profile?.full_name||user?.email||"Usuario autenticado"}/></div>
          <div className="fin-field full"><label>Motivo obligatorio de la corrección</label><textarea minLength={8} required placeholder="Ej.: se corrigió el importe informado inicialmente..." value={editAccount.reason} onChange={e=>setEditAccount(v=>({...v,reason:e.target.value}))}/><small>El nombre del responsable se obtiene de su sesión.</small></div>
          <div className="fin-modalActions fin-field full"><button type="button" className="mini-btn fin-btn-light" disabled={editAccount.loading} onClick={()=>setEditAccount(null)}>Cancelar</button><button type="submit" disabled={editAccount.loading}>{editAccount.loading?"Guardando...":"Guardar corrección"}</button></div>
         </form>
         <div className="fin-auditHistory"><h4>Historial de modificaciones</h4>{auditLoading?<p>Cargando...</p>:auditRows.length?auditRows.map(a=><div key={a.id} className="fin-auditHistoryItem"><strong>{a.edited_by_name} · {new Date(a.edited_at).toLocaleString("es-AR")}</strong><p>{a.edit_reason}</p><small>{auditDiff(a)}</small></div>):<p>Sin modificaciones anteriores.</p>}</div>
        </div>
      </div>}
    </div>
  );
}
