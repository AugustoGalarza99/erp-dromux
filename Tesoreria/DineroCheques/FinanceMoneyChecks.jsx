import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft, ArrowUpRight, CalendarClock, ChevronDown,
  ChevronRight, Download, FileSearch, FilterX, Landmark, LoaderCircle,
  RefreshCcw, Search, ShieldCheck, Wallet, X,
  ArrowLeftRight, AlertTriangle, ReceiptText, Banknote,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { getCheckStatusLabel, money } from "../financeHelpers";
import "./FinanceMoneyChecks.css";

/*
 * DROMUX · DINERO Y CHEQUES (LECTURA)
 * Utiliza las tablas existentes finance_movements, finance_checks,
 * finance_entities, finance_banks y las tablas de pagos. No inserta,
 * modifica ni elimina registros. Todas las consultas están limitadas
 * a dealership_id y sujetas a las políticas RLS existentes.
 *
 * IMPORTANTE: la tabla finance_checks guarda el ESTADO ACTUAL, no un
 * historial temporal completo de cambios de estado. Para auditoría total
 * de cheques se necesita un registro de eventos persistido en backend.
 */

const PAGE_SIZE = 750;
const MAX_ROWS = 15000; // Nunca presentar totales incompletos como si fueran definitivos.
const CANCELLED = new Set(["cancelled", "canceled", "void", "voided", "anulado", "annulled"]);
const MONEY_SELECT = `id,dealership_id,entity_id,movement_type,direction,status,
  settlement_status,settlement_label,due_date,settled_at,affects_balance,
  concept,category,amount,currency,movement_date,counterpart_name,
  counterpart_type,reference,source_module,source_table,source_id,
  vehicle_id,customer_id,created_at,created_by_name,transfer_pair_id,
  entity:finance_entities(id,name,entity_type,currency,bank_id,bank:finance_banks(id,name)),
  customer:finance_customers(id,full_name)`;
const CHECK_SELECT = `id,dealership_id,check_type,number,amount,currency,bank_id,
  entity_id,issuer_name,holder_name,received_date,due_date,deposit_date,
  payment_date,concept,notes,status,delivered_to,delivered_at,linked_movement_id,
  created_at,bank:finance_banks(id,name),entity:finance_entities(id,name,currency)`;

const localDate = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};
const formatDate = (value) => {
  if (!value) return "Sin fecha";
  const [y, m, d] = String(value).slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : "Sin fecha";
};
const formatTime = (value) => value ? new Date(value).toLocaleString("es-AR") : "—";
const matchesDate = (value, from, to) => Boolean(value) && String(value).slice(0, 10) >= from && String(value).slice(0, 10) <= to;
const number = (value) => Number(value) || 0;
const textValue = (value) => String(value ?? "").trim();
const safe = (value) => textValue(value) || "No informado";
const isCancelled = (row) => CANCELLED.has(String(row?.status || "").toLowerCase());
const isTransfer = (m) => m.movement_type === "transfer" || m.source_module === "treasury_transfer";
const isPending = (m) => m.settlement_status === "pending" || m.affects_balance === false;
const isMoneyReal = (m) =>
  !isCancelled(m) && m.status === "posted" && m.settlement_status === "settled" &&
  m.affects_balance === true && !isTransfer(m) && number(m.amount) > 0;
const isPendingMoney = (m) => !isCancelled(m) && m.status !== "draft" && isPending(m) && !isTransfer(m) && number(m.amount) > 0;
const checkReceivedDate = (c) => c.received_date || String(c.created_at || "").slice(0, 10);
const checkDeliveredDate = (c, supplierPayments = []) => c.check_type === "own" ? checkReceivedDate(c) :
  (c.delivered_at || supplierPayments.find((p) => p.check_id === c.id)?.payment_date || "");
const checkDelivered = (c, supplierPayments) => c.check_type === "own" ||
  (c.check_type === "third_party" && Boolean(checkDeliveredDate(c, supplierPayments)));
const methodLabel = (m) => {
  const label = `${m.category || ""} ${m.concept || ""} ${m.settlement_label || ""}`.toLowerCase();
  if (m.entity?.entity_type === "cash_box") return "Efectivo";
  if (label.includes("depósito") || label.includes("deposito")) return "Depósito";
  if (label.includes("transferencia")) return "Transferencia";
  if (m.entity?.entity_type === "bank_account") return "Cuenta bancaria";
  return "Otro / no informado";
};

function rangeFromPreset(preset) {
  const now = new Date();
  const today = localDate(now);
  if (preset === "hoy") return { from: today, to: today };
  if (preset === "semana") {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    return { from: localDate(monday), to: today };
  }
  return { from: localDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
}

async function readAll(buildQuery, label) {
  const result = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    result.push(...(data || []));
    if ((data || []).length < PAGE_SIZE) return result;
  }
  throw new Error(`${label}: se superó el límite de ${MAX_ROWS.toLocaleString("es-AR")} registros. Acotá el período para evitar totales incompletos.`);
}

function amountFor(rows) { return rows.reduce((sum, row) => sum + number(row.amount), 0); }
const searchText = (row) => [
  row.concept, row.category, row.reference, row.counterpart_name, row.created_by_name,
  row.entity?.name, row.entity?.bank?.name, row.customer?.full_name,
  row.number, row.issuer_name, row.holder_name, row.delivered_to,
  row.bank?.name, row.status, row.notes,
].filter(Boolean).join(" ").toLocaleLowerCase("es-AR");

const SECTIONS = [
  { id: "in", group: "dinero", title: "Ingresos de dinero", short: "Ingresos", icon: ArrowDownLeft, tone: "green", date: "movement_date" },
  { id: "out", group: "dinero", title: "Egresos de dinero", short: "Egresos", icon: ArrowUpRight, tone: "red", date: "movement_date" },
  { id: "received", group: "cheques", title: "Cheques recibidos", short: "Recibidos", icon: ReceiptText, tone: "blue", date: "received_date" },
  { id: "delivered", group: "cheques", title: "Cheques utilizados / entregados", short: "Entregados", icon: ArrowLeftRight, tone: "purple", date: "delivered_at" },
];

const allCurrencies = (movements, checks, entities) => Array.from(new Set([
  ...movements.map((m) => m.currency), ...checks.map((c) => c.currency),
  ...entities.map((e) => e.currency), "ARS", "USD",
].filter(Boolean))).sort();

function Status({ status, check = false }) {
  const code = String(status || "").toLowerCase();
  const label = check ? getCheckStatusLabel(status) : code === "pending" ? "Pendiente" : code === "settled" ? "Acreditado / pagado" : safe(status);
  const tone = CANCELLED.has(code) || ["rejected", "overdue"].includes(code) ? "bad" :
    ["paid", "cleared", "settled", "posted"].includes(code) ? "good" : "warn";
  return <span className={`fdc-status fdc-status--${tone}`}>{label}</span>;
}

function InfoItem({ label, children }) {
  return <div className="fdc-infoItem"><span>{label}</span><strong>{children ?? "—"}</strong></div>;
}

function RowAmount({ row }) {
  return <strong className="fdc-num">{money(row.amount, row.currency || "ARS")}</strong>;
}

function extractCheckLinks(check, supplierPayments, accountPayments, relatedMovements) {
  const supplier = supplierPayments.filter((x) => x.check_id === check.id);
  const account = accountPayments.filter((x) => x.check_id === check.id);
  const cash = relatedMovements.filter((x) => x.source_id === check.id || x.id === check.linked_movement_id);
  return { supplier, account, cash };
}

export default function FinanceMoneyChecks() {
  const { dealershipId } = useDealership();
  const [preset, setPreset] = useState("mes");
  const [dates, setDates] = useState(() => rangeFromPreset("mes"));
  const [currency, setCurrency] = useState("ARS");
  const [entityFilter, setEntityFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [openSection, setOpenSection] = useState("in");
  const [movements, setMovements] = useState([]);
  const [pendingMovements, setPendingMovements] = useState([]);
  const [checks, setChecks] = useState([]);
  const [entities, setEntities] = useState([]);
  const [supplierPayments, setSupplierPayments] = useState([]);
  const [accountPayments, setAccountPayments] = useState([]);
  const [accountBalances, setAccountBalances] = useState([]);
  const [supplierBalances, setSupplierBalances] = useState([]);
  const [selected, setSelected] = useState(null);
  const [trace, setTrace] = useState(null);
  const [traceLoading, setTraceLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [extraWarnings, setExtraWarnings] = useState([]);
  const [lastLoaded, setLastLoaded] = useState(null);
  const [refreshIndex, setRefreshIndex] = useState(0);

  const setPeriod = (nextPreset) => {
    setPreset(nextPreset);
    if (nextPreset !== "personalizado") setDates(rangeFromPreset(nextPreset));
  };

  // El alcance de empresa se toma del contexto autenticado. No se consulta
  // información de otras concesionarias sin un contexto multiempresa explícito.
  useEffect(() => {
    setMovements([]); setPendingMovements([]); setChecks([]); setEntities([]);
    setSupplierPayments([]); setAccountPayments([]); setAccountBalances([]); setSupplierBalances([]); setSelected(null);
    setEntityFilter("all"); setLoadError(""); setLastLoaded(null);
  }, [dealershipId]);

  useEffect(() => {
    if (!dealershipId || !dates.from || !dates.to) return;
    if (dates.from > dates.to) { setLoadError("La fecha desde no puede ser posterior a la fecha hasta."); return; }
    let live = true;
    async function load() {
      setLoading(true); setLoadError(""); setExtraWarnings([]); setLastLoaded(null);
      try {
        const [m, p, c, e] = await Promise.all([
          readAll(() => supabase.from("finance_movements").select(MONEY_SELECT)
            .eq("dealership_id", dealershipId).gte("movement_date", dates.from).lte("movement_date", dates.to)
            .order("movement_date", { ascending: false }).order("id", { ascending: true }), "Movimientos"),
          readAll(() => supabase.from("finance_movements").select(MONEY_SELECT)
            .eq("dealership_id", dealershipId).eq("settlement_status", "pending")
            .gte("due_date", dates.from).lte("due_date", dates.to)
            .order("due_date", { ascending: true }).order("id", { ascending: true }), "Pendientes"),
          readAll(() => supabase.from("finance_checks").select(CHECK_SELECT)
            .eq("dealership_id", dealershipId).order("id", { ascending: true }), "Cheques"),
          readAll(() => supabase.from("finance_entities").select("id,name,currency,entity_type,bank_id,bank:finance_banks(id,name)")
            .eq("dealership_id", dealershipId).order("id", { ascending: true }), "Cajas y bancos"),
        ]);
        if (!live) return;
        setMovements(m); setPendingMovements(p); setChecks(c); setEntities(e);
        setLastLoaded(new Date());
        // Estos enlaces solo complementan la trazabilidad. Si las políticas
        // no conceden lectura de tablas auxiliares, los totales siguen siendo correctos.
        const auxResults = await Promise.allSettled([
          readAll(() => supabase.from("finance_supplier_payments")
            .select("id,check_id,supplier_id,expense_id,amount,currency,payment_date,payment_method,notes,supplier:finance_suppliers(id,name),expense:finance_supplier_expenses(id,description)")
            .eq("dealership_id", dealershipId).not("check_id", "is", null).order("id"), "Pagos a proveedores"),
          readAll(() => supabase.from("finance_current_account_payments")
            .select("id,check_id,current_account_id,amount,currency,payment_date,payment_method,notes")
            .eq("dealership_id", dealershipId).not("check_id", "is", null).order("id"), "Cobros en cuenta corriente"),
          readAll(() => supabase.from("finance_current_accounts")
            .select("id,customer_id,sale_id,currency,balance_amount,status,vehicle_label,plate,created_at,customer:finance_customers(id,full_name)")
            .eq("dealership_id", dealershipId).order("id"), "Saldos de cuentas corrientes"),
          readAll(() => supabase.from("finance_supplier_expenses")
            .select("id,supplier_id,description,currency,balance_amount,status,due_date,issue_date,notes,supplier:finance_suppliers(id,name)")
            .eq("dealership_id", dealershipId).order("id"), "Deudas con proveedores"),
        ]);
        if (!live) return;
        setSupplierPayments(auxResults[0].status === "fulfilled" ? auxResults[0].value : []);
        setAccountPayments(auxResults[1].status === "fulfilled" ? auxResults[1].value : []);
        setAccountBalances(auxResults[2].status === "fulfilled" ? auxResults[2].value : []);
        setSupplierBalances(auxResults[3].status === "fulfilled" ? auxResults[3].value : []);
        setExtraWarnings(auxResults.filter((r) => r.status === "rejected").map((r) => r.reason?.message || "No se pudo consultar un vínculo auxiliar"));
      } catch (error) {
        if (!live) return;
        console.error("Dinero y Cheques:", error);
        setLoadError(error.message || "No se pudo consultar la información.");
        setMovements([]); setPendingMovements([]); setChecks([]); setEntities([]);
        setSupplierPayments([]); setAccountPayments([]); setAccountBalances([]); setSupplierBalances([]); setLastLoaded(null);
      } finally { if (live) setLoading(false); }
    }
    load();
    return () => { live = false; };
  }, [dealershipId, dates.from, dates.to, refreshIndex]);

  const filtered = useMemo(() => {
    const byCurrency = (item) => item.currency === currency;
    const byEntity = (item) => entityFilter === "all" || item.entity_id === entityFilter;
    const query = search.trim().toLocaleLowerCase("es-AR");
    const bySearch = (item) => !query || searchText(item).includes(query);
    const inRange = (date) => matchesDate(date, dates.from, dates.to);
    const moneyIn = movements.filter((m) => isMoneyReal(m) && m.direction === "in" && byCurrency(m) && byEntity(m) && bySearch(m));
    const moneyOut = movements.filter((m) => isMoneyReal(m) && m.direction === "out" && byCurrency(m) && byEntity(m) && bySearch(m));
    // Cheques en cartera, pendientes, depositados y cobrados se muestran por
    // su fecha de RECEPCIÓN; el endoso se muestra por la fecha de ENTREGA.
    const relevantChecks = checks.filter((c) => byCurrency(c) && byEntity(c) && bySearch(c));
    const recv = relevantChecks.filter((c) => c.check_type === "third_party" && inRange(checkReceivedDate(c)) && (showCancelled || !isCancelled(c)));
    const delivered = relevantChecks.filter((c) => checkDelivered(c, supplierPayments) && inRange(checkDeliveredDate(c, supplierPayments)) && (showCancelled || !isCancelled(c)));
    const withDate = new Map();
    [...pendingMovements, ...movements].forEach((m) => {
      if (isPendingMoney(m) && byCurrency(m) && byEntity(m) && bySearch(m)) {
        const relevantDate = m.due_date || m.movement_date;
        if (inRange(relevantDate)) withDate.set(m.id, m);
      }
    });
    const pending = [...withDate.values()].sort((a, b) => String(a.due_date || a.movement_date).localeCompare(String(b.due_date || b.movement_date)));
    return { in: moneyIn, out: moneyOut, received: recv, delivered, dueIn: pending.filter((m) => m.direction === "in"), dueOut: pending.filter((m) => m.direction === "out") };
  }, [movements, pendingMovements, checks, currency, entityFilter, search, dates.from, dates.to, showCancelled, supplierPayments]);

  const otherBalances = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("es-AR");
    const account = accountBalances.filter((r) => r.currency === currency && number(r.balance_amount) > 0 &&
      !isCancelled(r) && (!q || `${r.customer?.full_name || ""} ${r.vehicle_label || ""} ${r.plate || ""}`.toLocaleLowerCase("es-AR").includes(q)));
    const supplier = supplierBalances.filter((r) => r.currency === currency && number(r.balance_amount) > 0 &&
      !isCancelled(r) && matchesDate(r.due_date, dates.from, dates.to) &&
      (!q || `${r.supplier?.name || ""} ${r.description || ""}`.toLocaleLowerCase("es-AR").includes(q)));
    return { account, supplier };
  }, [accountBalances, supplierBalances, currency, search, dates.from, dates.to]);

  const upcomingChecks = useMemo(() => checks.filter((c) => c.currency === currency &&
    (entityFilter === "all" || c.entity_id === entityFilter) &&
    (!search.trim() || searchText(c).includes(search.trim().toLocaleLowerCase("es-AR"))) &&
    matchesDate(c.due_date, dates.from, dates.to) && !isCancelled(c) &&
    (c.check_type === "own" ? !["paid", "rejected"].includes(c.status) :
      ["pending", "in_portfolio", "to_deposit", "deposited"].includes(c.status)))
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))),
    [checks, currency, entityFilter, search, dates.from, dates.to]);

  const cashMoves = useMemo(() => movements.filter((m) => m.source_table === "finance_checks" && m.source_id), [movements]);
  const selectedData = useMemo(() => {
    if (!selected || selected.kind !== "check") return null;
    return extractCheckLinks(selected.row, supplierPayments, accountPayments, cashMoves);
  }, [selected, supplierPayments, accountPayments, cashMoves]);

  const loadTrace = useCallback(async (item) => {
    if (!dealershipId) return;
    setSelected(item); setTrace(null); setTraceLoading(true);
    try {
      if (item.kind === "check") {
        const id = item.row.id;
        const results = await Promise.allSettled([
          supabase.from("finance_record_edit_audit")
            .select("id,edited_at,edited_by_name,edit_reason,before_data,after_data")
            .eq("dealership_id", dealershipId).eq("record_type", "check").eq("record_id", id)
            .order("edited_at", { ascending: false }).limit(100),
          supabase.from("finance_movements")
            .select(MONEY_SELECT).eq("dealership_id", dealershipId).eq("source_id", id)
            .eq("source_table", "finance_checks").order("movement_date", { ascending: false }).limit(100),
        ]);
        const failures = results.filter((r) => r.status === "rejected" || r.value?.error);
        setTrace({
          edits: results[0].status === "fulfilled" ? results[0].value.data || [] : [],
          related: results[1].status === "fulfilled" ? results[1].value.data || [] : [],
          errors: failures.map((r) => r.reason?.message || r.value?.error?.message || "No disponible"),
        });
      } else {
        const { data, error } = await supabase.from("finance_movement_logs")
          .select("id,action,created_at,created_by_name")
          .eq("dealership_id", dealershipId).eq("movement_id", item.row.id)
          .order("created_at", { ascending: false }).limit(100);
        setTrace({ edits: error ? [] : data || [], related: [], errors: error ? [error.message] : [] });
      }
    } catch (error) {
      setTrace({ edits: [], related: [], errors: [error.message] });
    } finally { setTraceLoading(false); }
  }, [dealershipId]);

  const exportExcel = async () => {
    if (loading || loadError || !lastLoaded) return;
    // La librería de Excel se descarga recién al exportar (S9), no al abrir la pestaña.
    const XLSX = await import("xlsx");
    const workbook = XLSX.utils.book_new();
    const addSheet = (name, data) => {
      const sheet = XLSX.utils.json_to_sheet(data.length ? data : [{ "Información": "Sin registros para los filtros aplicados" }]);
      sheet["!cols"] = Object.keys(data[0] || { Información: "" }).map(() => ({ wch: 24 }));
      XLSX.utils.book_append_sheet(workbook, sheet, name);
    };
    const totals = [
      ...SECTIONS.map((section) => ({ Concepto: section.title, Moneda: currency,
        Operaciones: filtered[section.id].filter((x) => !isCancelled(x)).length,
        Importe: amountFor(filtered[section.id].filter((x) => !isCancelled(x))) })),
      { Concepto: "Por cobrar (movimientos pendientes)", Moneda: currency, Operaciones: filtered.dueIn.length, Importe: amountFor(filtered.dueIn) },
      { Concepto: "Por pagar (movimientos pendientes)", Moneda: currency, Operaciones: filtered.dueOut.length, Importe: amountFor(filtered.dueOut) },
    ];
    addSheet("Resumen", totals);
    const movementToExcel = (m) => ({ Fecha: m.movement_date, Monto: number(m.amount), Moneda: m.currency,
      Medio: methodLabel(m), "Caja o banco": m.entity?.name || "", "Contraparte": m.customer?.full_name || m.counterpart_name || "",
      Concepto: m.concept || "", Referencia: m.reference || "", "Origen módulo": m.source_module || "",
      "Tabla origen": m.source_table || "", "ID operación": m.source_id || "", "ID vehículo": m.vehicle_id || "",
      Responsable: m.created_by_name || "", Estado: m.settlement_status || "" });
    addSheet("Ingresos", filtered.in.map(movementToExcel));
    addSheet("Egresos", filtered.out.map(movementToExcel));
    const checkToExcel = (c) => ({ "ID cheque": c.id, Número: c.number, Tipo: c.check_type === "own" ? "Propio" : "Tercero",
      Banco: c.bank?.name || "", Importe: number(c.amount), Moneda: c.currency,
      "Fecha recepción / emisión": checkReceivedDate(c) || "", "Fecha entrega": c.delivered_at || "",
      Vencimiento: c.due_date || "", "Fecha de cobro/pago": c.payment_date || "",
      "Recibido de": c.issuer_name || "", "Entregado a": c.delivered_to || c.holder_name || "",
      Concepto: c.concept || "", Estado: getCheckStatusLabel(c.status), Anulado: isCancelled(c) ? "Sí" : "No" });
    addSheet("Cheques recibidos", filtered.received.map(checkToExcel));
    addSheet("Cheques entregados", filtered.delivered.map(checkToExcel));
    addSheet("Por cobrar", filtered.dueIn.map((m) => ({ ...movementToExcel(m), Vencimiento: m.due_date || "" })));
    addSheet("Por pagar", filtered.dueOut.map((m) => ({ ...movementToExcel(m), Vencimiento: m.due_date || "" })));
    addSheet("Vencimientos cheques", upcomingChecks.map(checkToExcel));
    addSheet("Saldos clientes", otherBalances.account.map((r) => ({ Cliente: r.customer?.full_name || "",
      "Vehículo": r.vehicle_label || r.plate || "", Moneda: r.currency, "Saldo actual": number(r.balance_amount), Estado: r.status || "" })));
    addSheet("Saldos proveedores", otherBalances.supplier.map((r) => ({ Proveedor: r.supplier?.name || "",
      Concepto: r.description || "", Vencimiento: r.due_date || "", Moneda: r.currency,
      "Saldo pendiente": number(r.balance_amount), Estado: r.status || "" })));
    XLSX.writeFile(workbook, `Dromux_Dinero_y_Cheques_${dates.from}_${dates.to}_${currency}.xlsx`);
    toast.success("Excel exportado correctamente");
  };

  const cards = SECTIONS.map((s) => ({ ...s, rows: filtered[s.id].filter((x) => !isCancelled(x)) }));
  const openCurrent = (sectionId) => setOpenSection((old) => old === sectionId ? "" : sectionId);

  return <main className="fdc-root">
    <div className="fdc-heading">
      <div>
        <div className="fdc-eyebrow"><Wallet size={16} /> Centro de consulta financiera</div>
        <h2>Dinero y cheques</h2>
        <p>Seguí el origen, destino y estado de cada movimiento. Vista exclusiva de consulta: no modifica tesorería.</p>
      </div>
      <div className="fdc-headingButtons">
        <button type="button" className="fdc-button fdc-button--outline" onClick={() => setRefreshIndex((x) => x + 1)} disabled={loading || !dealershipId}>
          <RefreshCcw size={16} className={loading ? "fdc-spin" : ""}/> Actualizar
        </button>
        <button type="button" className="fdc-button fdc-button--primary" onClick={exportExcel} disabled={loading || Boolean(loadError) || !lastLoaded}>
          <Download size={16}/> Exportar Excel
        </button>
      </div>
    </div>

    <section className="fdc-filters" aria-label="Filtros del reporte">
      <div className="fdc-field fdc-field--period"><label htmlFor="fdc-period">Período</label>
        <select id="fdc-period" value={preset} onChange={(e) => setPeriod(e.target.value)}>
          <option value="hoy">Hoy</option><option value="semana">Esta semana</option><option value="mes">Este mes</option><option value="personalizado">Personalizado</option>
        </select>
      </div>
      <div className="fdc-field"><label htmlFor="fdc-from">Desde</label>
        <input id="fdc-from" type="date" value={dates.from} onChange={(e) => { setPreset("personalizado"); setDates((d) => ({ ...d, from: e.target.value })); }}/>
      </div>
      <div className="fdc-field"><label htmlFor="fdc-to">Hasta</label>
        <input id="fdc-to" type="date" value={dates.to} onChange={(e) => { setPreset("personalizado"); setDates((d) => ({ ...d, to: e.target.value })); }}/>
      </div>
      <div className="fdc-field"><label htmlFor="fdc-company">Empresa / sucursal</label>
        <select id="fdc-company" value="current" disabled title="La vista consulta únicamente la concesionaria activa autorizada por el contexto actual">
          <option value="current">Concesionaria activa</option>
        </select>
      </div>
      <div className="fdc-field"><label htmlFor="fdc-currency">Moneda</label>
        <select id="fdc-currency" value={currency} onChange={(e) => { setCurrency(e.target.value); setEntityFilter("all"); }}>
          {allCurrencies(movements, checks, entities).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      <div className="fdc-field"><label htmlFor="fdc-entity">Caja / banco</label>
        <select id="fdc-entity" value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}>
          <option value="all">Todas las cajas y bancos</option>
          {entities.filter((e) => e.currency === currency).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>
      <div className="fdc-search"><Search size={17}/><input aria-label="Buscar operaciones y cheques" placeholder="Buscar concepto, cliente, número, banco..." value={search} onChange={(e) => setSearch(e.target.value)}/></div>
      <button className="fdc-button fdc-button--text" type="button" onClick={() => { setSearch(""); setEntityFilter("all"); setCurrency("ARS"); setShowCancelled(false); setPeriod("mes"); }}>
        <FilterX size={16}/> Limpiar filtros
      </button>
    </section>

    {loadError && <div className="fdc-notice fdc-notice--error" role="alert"><AlertTriangle size={18}/>{loadError}</div>}
    {extraWarnings.length > 0 && <div className="fdc-notice fdc-notice--warn" role="status"><AlertTriangle size={18}/> Se pudieron cargar los totales, pero parte de la trazabilidad auxiliar no está disponible: {extraWarnings.join(" · ")}</div>}
    {!dealershipId && <div className="fdc-notice fdc-notice--warn">Seleccioná una concesionaria para consultar sus movimientos.</div>}
    {loading && <div className="fdc-loading" role="status"><LoaderCircle className="fdc-spin" size={18}/> Actualizando movimientos y cheques...</div>}
    {lastLoaded && !loadError && <div className="fdc-updated"><ShieldCheck size={15}/> Datos de la concesionaria activa · Actualizado: {lastLoaded.toLocaleString("es-AR")} · Los importes se muestran en {currency}, sin conversión de monedas.</div>}

    <div className="fdc-groupHeading"><div><h3><Banknote size={19}/> Dinero</h3><span>Movimientos efectivamente acreditados o pagados</span></div></div>
    <div className="fdc-cardGrid">
      {cards.filter((s) => s.group === "dinero").map((s) => <TotalCard key={s.id} section={s} currency={currency} active={openSection === s.id} onClick={() => openCurrent(s.id)} disabled={!lastLoaded || Boolean(loadError)}/>) }
    </div>
    <div className="fdc-groupHeading"><div><h3><ReceiptText size={19}/> Cheques</h3><span>Documentos recibidos y sus entregas (no se suman al dinero acreditado).</span></div></div>
    <div className="fdc-cardGrid">
      {cards.filter((s) => s.group === "cheques").map((s) => <TotalCard key={s.id} section={s} currency={currency} active={openSection === s.id} onClick={() => openCurrent(s.id)} disabled={!lastLoaded || Boolean(loadError)}/>) }
    </div>

    {lastLoaded && !loadError && openSection && <section className="fdc-detailPanel" aria-label="Detalle de operaciones">
      <div className="fdc-detailHeader">
        <div><h3>{SECTIONS.find((s) => s.id === openSection)?.title}</h3>
          <p>Seleccioná una fila para consultar la trazabilidad y el respaldo disponible.</p>
        </div>
        <button type="button" className="fdc-button fdc-button--text" onClick={() => setOpenSection("")}><X size={16}/> Cerrar detalle</button>
      </div>
      {openSection === "received" || openSection === "delivered" ?
        <CheckTable rows={filtered[openSection]} onOpen={(row) => loadTrace({ kind: "check", row })} mode={openSection} supplierPayments={supplierPayments}/> :
        <MovementTable rows={filtered[openSection]} onOpen={(row) => loadTrace({ kind: "movement", row })}/>
      }
    </section>}

    <div className="fdc-groupHeading fdc-groupHeading--later"><div><h3><CalendarClock size={19}/> Por cobrar y por pagar</h3>
      <span>Compromisos pendientes registrados en Movimientos, con vencimiento dentro del período.</span></div></div>
    <div className="fdc-pendingGrid">
      <PendingCard title="Dinero por cobrar" description="Movimientos pendientes de ingreso" rows={filtered.dueIn} currency={currency} icon={ArrowDownLeft} tone="green" onOpen={(row) => loadTrace({ kind: "movement", row })} disabled={!lastLoaded}/>
      <PendingCard title="Dinero por pagar" description="Movimientos pendientes de egreso" rows={filtered.dueOut} currency={currency} icon={ArrowUpRight} tone="red" onOpen={(row) => loadTrace({ kind: "movement", row })} disabled={!lastLoaded}/>
    </div>

    <div className="fdc-groupHeading fdc-groupHeading--later"><div><h3><Landmark size={19}/> Otros saldos registrados</h3>
      <span>Cuentas corrientes de clientes y deudas con proveedores. Se muestran aparte para no duplicar compromisos que ya estén en Movimientos.</span></div></div>
    <div className="fdc-pendingGrid">
      <BalanceCard title="Saldos a cobrar de clientes" subtitle="Saldo actual de cuentas corrientes, sin filtro de fecha" rows={otherBalances.account} currency={currency} kind="account" disabled={!lastLoaded}/>
      <BalanceCard title="Saldos a pagar a proveedores" subtitle="Vencimientos del período seleccionado" rows={otherBalances.supplier} currency={currency} kind="supplier" disabled={!lastLoaded}/>
    </div>

    <section className="fdc-detailPanel">
      <div className="fdc-detailHeader"><div><h3><CalendarClock size={17} style={{ verticalAlign: "middle", marginRight: 6 }}/> Vencimientos de cheques</h3><p>Cheques propios por pagar y cheques de terceros pendientes de cobro, con vencimiento dentro del período.</p></div><span className="fdc-dueCounter">{upcomingChecks.length} documentos</span></div>
      {lastLoaded && !loadError ? upcomingChecks.length ? <div className="fdc-tableScroll"><table className="fdc-table"><thead><tr><th>Vencimiento</th><th>Cheque / banco</th><th>Situación</th><th>Importe</th><th></th></tr></thead><tbody>
      {upcomingChecks.map((c) => <tr key={c.id}><td>{formatDate(c.due_date)}</td><td><strong>Cheque {safe(c.number)}</strong><span>{safe(c.bank?.name)} · {c.check_type === "own" ? "Propio por pagar" : "Tercero por cobrar"}</span></td><td><Status check status={c.status}/></td><td><RowAmount row={c}/></td><td><button className="fdc-rowBtn" type="button" onClick={() => loadTrace({ kind: "check", row: c })} aria-label="Consultar cheque"><ChevronRight size={18}/></button></td></tr>)}
      </tbody></table></div> : <div className="fdc-empty">No hay cheques con vencimiento pendiente en el período seleccionado.</div> : <div className="fdc-empty">Cargá la información para ver los vencimientos.</div>}
    </section>

    <div className="fdc-bottomInfo"><FileSearch size={18}/><p><strong>Cómo se calculan los importes:</strong> se excluyen transferencias entre cajas/bancos, movimientos sin acreditación y registros anulados. Los cheques en cartera no son dinero disponible. Los cheques anulados se excluyen de los importes; podés consultarlos activando la opción de abajo. El detalle refleja el estado actual de cada cheque, no necesariamente su estado histórico al cierre del período.</p></div>
    <label className="fdc-checkbox"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)}/> Mostrar cheques anulados en el detalle (no suman a los totales)</label>

    {selected && <div className="fdc-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
      <aside className="fdc-drawer" role="dialog" aria-modal="true" aria-label="Trazabilidad del movimiento">
        <div className="fdc-drawerHeader"><div><span className="fdc-eyebrow">Consulta · Trazabilidad</span><h3>{selected.kind === "check" ? `Cheque N.º ${safe(selected.row.number)}` : "Detalle del movimiento"}</h3></div>
          <button type="button" aria-label="Cerrar" className="fdc-drawerClose" onClick={() => setSelected(null)}><X size={20}/></button>
        </div>
        <div className="fdc-drawerScroll">
          <div className="fdc-drawerAmount"><small>Importe registrado</small><strong>{money(selected.row.amount, selected.row.currency || "ARS")}</strong>
            <Status check={selected.kind === "check"} status={selected.kind === "check" ? selected.row.status : selected.row.settlement_status}/>
          </div>
          {selected.kind === "check" ? <>
            <div className="fdc-infoGrid">
              <InfoItem label="Tipo">{selected.row.check_type === "own" ? "Cheque propio" : "Cheque de tercero"}</InfoItem>
              <InfoItem label="Banco">{safe(selected.row.bank?.name)}</InfoItem>
              <InfoItem label="Recibido de / emisor">{safe(selected.row.issuer_name)}</InfoItem>
              <InfoItem label="Titular / endosante">{safe(selected.row.holder_name)}</InfoItem>
              <InfoItem label="Fecha recepción / emisión">{formatDate(checkReceivedDate(selected.row))}</InfoItem>
              <InfoItem label="Vencimiento">{formatDate(selected.row.due_date)}</InfoItem>
              <InfoItem label="Entregado a">{safe(selected.row.delivered_to)}</InfoItem>
              <InfoItem label="Fecha entrega">{formatDate(checkDeliveredDate(selected.row, supplierPayments))}</InfoItem>
              <InfoItem label="Fecha depósito">{formatDate(selected.row.deposit_date)}</InfoItem>
              <InfoItem label="Fecha cobro / pago">{formatDate(selected.row.payment_date)}</InfoItem>
              <InfoItem label="Caja / banco asociado">{safe(selected.row.entity?.name)}</InfoItem>
              <InfoItem label="Concepto">{safe(selected.row.concept)}</InfoItem>
            </div>
            <h4>Historia disponible del cheque</h4>
            <div className="fdc-timeline">
              <TimelineItem when={checkReceivedDate(selected.row)} title={selected.row.check_type === "own" ? "Emisión registrada" : "Recepción registrada"}/>
              {selected.row.check_type === "third_party" && checkDeliveredDate(selected.row, supplierPayments) && <TimelineItem when={checkDeliveredDate(selected.row, supplierPayments)} title={`Entregado / endosado${selected.row.delivered_to ? ` a ${selected.row.delivered_to}` : ""}`}/>}
              {selected.row.deposit_date && <TimelineItem when={selected.row.deposit_date} title="Depósito registrado"/>}
              {selected.row.payment_date && <TimelineItem when={selected.row.payment_date} title={selected.row.check_type === "own" ? "Pago registrado" : "Cobro registrado"}/>}
              <TimelineItem when={null} title={`Estado actual: ${getCheckStatusLabel(selected.row.status)}`}/>
            </div>
            {selectedData && (selectedData.supplier.length || selectedData.account.length) > 0 && <>
              <h4>Operaciones vinculadas</h4>
              {selectedData.supplier.map((p) => <div key={p.id} className="fdc-linkItem"><strong>Pago a {p.supplier?.name || "proveedor"}</strong><span>{formatDate(p.payment_date)} · {money(p.amount,p.currency)} · {p.expense?.description || p.notes || "Sin concepto"}</span></div>)}
              {selectedData.account.map((p) => <div key={p.id} className="fdc-linkItem"><strong>Movimiento de cuenta corriente</strong><span>{formatDate(p.payment_date)} · {money(p.amount,p.currency)}</span></div>)}
            </>}
            <h4>Movimientos financieros vinculados</h4>
            {traceLoading ? <p className="fdc-muted">Consultando movimientos...</p> : (trace?.related?.length ? trace.related.map((m) => <div key={m.id} className="fdc-linkItem"><strong>{m.direction === "in" ? "Ingreso" : "Egreso"} · {money(m.amount,m.currency)}</strong><span>{formatDate(m.movement_date)} · {m.concept || "Sin concepto"}</span></div>) : <p className="fdc-muted">No hay movimientos financieros directamente enlazados a este cheque.</p>)}
            <h4>Historial de correcciones</h4>
            {traceLoading ? <p className="fdc-muted">Consultando auditoría...</p> : (trace?.edits?.length ? trace.edits.map((a) => <div key={a.id} className="fdc-linkItem"><strong>{formatTime(a.edited_at)} · {safe(a.edited_by_name)}</strong><span>{a.edit_reason || "Corrección registrada"}</span></div>) : <p className="fdc-muted">No se encontraron correcciones auditadas.</p>)}
            <p className="fdc-softNotice">La recepción, entrega y cobro se reconstruyen con fechas disponibles en la ficha. No hay un registro completo de cada cambio de estado en los archivos entregados.</p>
          </> : <>
            <div className="fdc-infoGrid">
              <InfoItem label="Fecha">{formatDate(selected.row.movement_date)}</InfoItem>
              <InfoItem label="Dirección">{selected.row.direction === "in" ? "Ingreso" : "Egreso"}</InfoItem>
              <InfoItem label="Medio">{methodLabel(selected.row)}</InfoItem>
              <InfoItem label="Caja / banco">{safe(selected.row.entity?.name)}</InfoItem>
              <InfoItem label="Banco">{safe(selected.row.entity?.bank?.name)}</InfoItem>
              <InfoItem label="Cliente / contraparte">{safe(selected.row.customer?.full_name || selected.row.counterpart_name)}</InfoItem>
              <InfoItem label="Concepto">{safe(selected.row.concept)}</InfoItem>
              <InfoItem label="Categoría">{safe(selected.row.category)}</InfoItem>
              <InfoItem label="Comprobante / referencia">{safe(selected.row.reference)}</InfoItem>
              <InfoItem label="Origen de operación">{safe(selected.row.source_module)}</InfoItem>
              <InfoItem label="Vinculación">{selected.row.vehicle_id ? "Relacionado con un vehículo" : selected.row.source_table ? `Tabla: ${selected.row.source_table}` : "Sin vínculo registrado"}</InfoItem>
              <InfoItem label="Responsable">{safe(selected.row.created_by_name)}</InfoItem>
              <InfoItem label="Vencimiento">{formatDate(selected.row.due_date)}</InfoItem>
              <InfoItem label="Acreditación / pago">{formatDate(selected.row.settled_at)}</InfoItem>
            </div>
            <h4>Auditoría del movimiento</h4>
            {traceLoading ? <p className="fdc-muted">Consultando auditoría...</p> : trace?.edits?.length ? trace.edits.map((a) => <div key={a.id} className="fdc-linkItem"><strong>{a.action || "Evento"}</strong><span>{formatTime(a.created_at)} · {safe(a.created_by_name)}</span></div>) : <p className="fdc-muted">No se encontraron eventos adicionales de auditoría.</p>}
            {selected.row.source_table === "finance_checks" && checks.some((c) => c.id === selected.row.source_id) && <button type="button" className="fdc-button fdc-button--outline" onClick={() => loadTrace({ kind: "check", row: checks.find((c) => c.id === selected.row.source_id) })}><ReceiptText size={15}/> Ver cheque asociado</button>}
          </>}
          {trace?.errors?.length > 0 && <div className="fdc-notice fdc-notice--warn">Auditoría parcial: {trace.errors.join(" · ")}</div>}
        </div>
      </aside>
    </div>}
  </main>;
}

function TotalCard({ section, currency, active, onClick, disabled }) {
  const Icon = section.icon;
  return <button type="button" className={`fdc-totalCard fdc-totalCard--${section.tone} ${active ? "is-active" : ""}`} onClick={onClick} disabled={disabled} aria-expanded={active}>
    <div className="fdc-totalTop"><span className="fdc-cardIcon"><Icon size={21}/></span><ChevronDown size={19} className={`fdc-chevron ${active ? "is-open" : ""}`}/></div>
    <span className="fdc-totalLabel">{section.title}</span>
    <strong className="fdc-totalValue">{money(amountFor(section.rows), currency)}</strong>
    <span className="fdc-totalFooter">{section.rows.length} operaciones <span>Ver detalle <ChevronRight size={15}/></span></span>
  </button>;
}
function MovementTable({ rows, onOpen }) {
  if (!rows.length) return <div className="fdc-empty">No se encontraron movimientos con estos filtros.</div>;
  return <div className="fdc-tableScroll"><table className="fdc-table"><thead><tr><th>Fecha</th><th>Concepto / contraparte</th><th>Medio</th><th>Caja o banco</th><th>Importe</th><th>Responsable</th><th></th></tr></thead>
    <tbody>{rows.map((m) => <tr key={m.id}><td>{formatDate(m.movement_date)}</td><td><strong>{safe(m.concept)}</strong><span>{m.customer?.full_name || m.counterpart_name || m.reference || "Sin contraparte"}</span></td><td>{methodLabel(m)}</td><td>{safe(m.entity?.name)}</td><td><RowAmount row={m}/></td><td>{safe(m.created_by_name)}</td><td><button type="button" className="fdc-rowBtn" onClick={() => onOpen(m)} aria-label="Ver trazabilidad del movimiento"><ChevronRight size={18}/></button></td></tr>)}</tbody>
  </table></div>;
}
function CheckTable({ rows, onOpen, mode, supplierPayments }) {
  if (!rows.length) return <div className="fdc-empty">No se encontraron cheques con estos filtros.</div>;
  return <div className="fdc-tableScroll"><table className="fdc-table"><thead><tr><th>{mode === "delivered" ? "Emisión / entrega" : "Recepción"}</th><th>N.º cheque / banco</th><th>{mode === "delivered" ? "Destinatario" : "Emisor"}</th><th>Vencimiento</th><th>Estado actual</th><th>Importe</th><th></th></tr></thead>
    <tbody>{rows.map((c) => <tr key={c.id}><td>{formatDate(mode === "delivered" ? checkDeliveredDate(c, supplierPayments) : checkReceivedDate(c))}</td><td><strong>Cheque {safe(c.number)}</strong><span>{safe(c.bank?.name)} · {c.check_type === "own" ? "Propio" : "Tercero"}</span></td><td>{safe(mode === "delivered" ? (c.delivered_to || c.holder_name) : c.issuer_name)}</td><td>{formatDate(c.due_date)}</td><td><Status check status={c.status}/></td><td><RowAmount row={c}/></td><td><button type="button" className="fdc-rowBtn" onClick={() => onOpen(c)} aria-label="Ver trazabilidad del cheque"><ChevronRight size={18}/></button></td></tr>)}</tbody>
  </table></div>;
}
function PendingCard({ title, description, rows, currency, icon: Icon, tone, onOpen, disabled }) {
  const [opened, setOpened] = useState(false);
  return <div className={`fdc-pendingCard fdc-pendingCard--${tone}`}>
    <button className="fdc-pendingToggle" type="button" onClick={() => setOpened((x) => !x)} disabled={disabled} aria-expanded={opened}>
      <span className="fdc-pendingIcon"><Icon size={20}/></span>
      <span className="fdc-pendingText"><strong>{title}</strong><small>{description}</small></span>
      <span className="fdc-pendingSum"><strong>{money(amountFor(rows), currency)}</strong><small>{rows.length} pendientes</small></span>
      <ChevronDown size={18} className={`fdc-chevron ${opened ? "is-open" : ""}`}/>
    </button>
    {opened && <div className="fdc-pendingBody">{rows.length ? rows.map((m) => <button className="fdc-pendingRow" type="button" key={m.id} onClick={() => onOpen(m)}><span><strong>{safe(m.concept)}</strong><small>{formatDate(m.due_date || m.movement_date)} · {safe(m.counterpart_name || m.customer?.full_name)}</small></span><span>{money(m.amount,m.currency)} <ChevronRight size={15}/></span></button>) : <div className="fdc-empty">Sin compromisos pendientes en este período.</div>}</div>}
  </div>;
}
function BalanceCard({ title, subtitle, rows, currency, kind, disabled }) {
  const [opened, setOpened] = useState(false);
  return <div className="fdc-balanceCard">
    <button type="button" className="fdc-pendingToggle" disabled={disabled} onClick={() => setOpened((v) => !v)} aria-expanded={opened}>
      <span className="fdc-pendingIcon"><Landmark size={19}/></span>
      <span className="fdc-pendingText"><strong>{title}</strong><small>{subtitle}</small></span>
      <span className="fdc-pendingSum"><strong>{money(rows.reduce((n, r) => n + number(r.balance_amount), 0), currency)}</strong><small>{rows.length} registros</small></span>
      <ChevronDown className={`fdc-chevron ${opened ? "is-open" : ""}`} size={18}/>
    </button>
    {opened && <div className="fdc-pendingBody">{rows.length ? rows.map((r) =>
      <details key={r.id} className="fdc-balanceRow"><summary><span><strong>{kind === "account" ? (r.customer?.full_name || "Cliente") : (r.supplier?.name || "Proveedor")}</strong><small>{kind === "account" ? (r.vehicle_label || r.plate || "Cuenta corriente") : (r.description || "Gasto de proveedor")}</small></span><span>{money(r.balance_amount, r.currency)} <ChevronDown size={15}/></span></summary>
        <div className="fdc-balanceRowDetail"><span>Estado: {safe(r.status)}</span>{kind === "supplier" ? <span>Vencimiento: {formatDate(r.due_date)}</span> : <span>Vehículo: {safe(r.vehicle_label || r.plate)}</span>}</div>
      </details>) : <div className="fdc-empty">Sin saldos registrados con estos filtros.</div>}</div>}
  </div>;
}
function TimelineItem({ when, title }) {
  return <div className="fdc-timelineItem"><span className="fdc-timelineDot"/><div><strong>{title}</strong><small>{when ? formatDate(when) : "Situación actual"}</small></div></div>;
}
