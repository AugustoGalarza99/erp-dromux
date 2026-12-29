import { useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "../../supabaseClient";
import { useDealership } from "../../context/DealershipContext";
import { fetchAllFinanceRows, getDefaultExportRange } from "./financeHelpers";
import "./Tesoreria.css";

const TESORERIA_TABS = [
  { id: "dashboard", label: "Resumen", to: "/admin/tesoreria/resumen" },
  { id: "entities", label: "Cajas y bancos", to: "/admin/tesoreria/cajas-bancos" },
  { id: "cash_closings", label: "Cierre de caja", to: "/admin/tesoreria/cierre-caja" },
  { id: "cash_flow", label: "Flujo de fondos", to: "/admin/tesoreria/flujo-fondos" },
  { id: "movements", label: "Movimientos", to: "/admin/tesoreria/movimientos" },
  { id: "history", label: "Visión 360", to: "/admin/tesoreria/vision-360" },
  { id: "checks", label: "Cheques", to: "/admin/tesoreria/cheques" },
  { id: "money_checks", label: "Dinero y cheques", to: "/admin/tesoreria/dinero-cheques" },
  { id: "current_accounts", label: "Cuentas corrientes", to: "/admin/tesoreria/cuentas-corrientes" },
  { id: "suppliers", label: "Proveedores", to: "/admin/tesoreria/proveedores" },
  { id: "plans", label: "Planes de pago", to: "/admin/tesoreria/planes-pago" },
  { id: "company_credits", label: "Créditos empresa", to: "/admin/tesoreria/creditos-empresa" },
  { id: "instructions", label: "Instrucciones", to: "/admin/tesoreria/instrucciones" },
];
const normalizeMovementCategory=(value)=>String(value||"").trim().replace(/\s+/g," ");

export default function Tesoreria(){
 const location=useLocation(); const navigate=useNavigate(); const {dealershipId}=useDealership();
 const defaultExportRange=getDefaultExportRange();
 const [exportFrom,setExportFrom]=useState(defaultExportRange.from); const [exportTo,setExportTo]=useState(defaultExportRange.to); const [isExporting,setIsExporting]=useState(false);
 const isActiveRoute=(to)=>location.pathname===to||location.pathname.startsWith(`${to}/`);

 const handleExportFinanceExcel=async()=>{
  if(!dealershipId){toast.error("No se encontró la concesionaria");return}
  if(!exportFrom||!exportTo){toast.warning("Seleccioná fecha desde y hasta");return}
  if(exportFrom>exportTo){toast.warning("La fecha desde no puede ser mayor que la fecha hasta");return}
  try{
   setIsExporting(true);toast.info("Preparando exportación...");
   // Cada lista se lee completa en tandas de 1.000 (S9, PERF-12): antes un rango amplio podía cortar en 1.000 sin avisar.
   const all=(label,build)=>fetchAllFinanceRows(()=>build().order("id",{ascending:true}),label).then(data=>({data,error:null}));
   const [entitiesRes,banksRes,movementsRes,checksRes,plansRes,installmentsRes,currentAccountsRes,currentAccountPaymentsRes,suppliersRes,supplierExpensesRes,supplierPaymentsRes,activityPeriodRes,cashClosingsRes,cashChecksRes,cashFlowRes]=await Promise.all([

    all("finance_entities",()=>supabase.from("finance_entities").select(`id,name,entity_type,currency,opening_balance,current_balance,account_number,cbu,alias,notes,created_at,bank_id,bank:finance_banks(id,name,short_name)`).eq("dealership_id",dealershipId).order("name")),
    all("finance_banks",()=>supabase.from("finance_banks").select("id,name,short_name").eq("dealership_id",dealershipId).order("name")),
    all("finance_movements",()=>supabase.from("finance_movements").select(`id,dealership_id,entity_id,movement_type,direction,status,settlement_status,settlement_label,due_date,settled_at,affects_balance,concept,category,expense_kind,expense_scope,amount,currency,movement_date,counterpart_name,counterpart_type,reference,source_module,source_table,source_id,vehicle_id,customer_id,created_at,created_by_name,transfer_pair_id,entity:finance_entities(id,name,entity_type,currency,bank_id,bank:finance_banks(id,name,short_name)),customer:finance_customers(id,full_name)`).eq("dealership_id",dealershipId).gte("movement_date",exportFrom).lte("movement_date",exportTo).order("movement_date",{ascending:true}).order("created_at",{ascending:true})),
    all("finance_checks",()=>supabase.from("finance_checks").select(`*,bank:finance_banks(id,name,short_name),entity:finance_entities(id,name)`).eq("dealership_id",dealershipId).order("due_date",{ascending:true})),
    all("finance_payment_plans",()=>supabase.from("finance_payment_plans").select(`*,customer:finance_customers(id,full_name)`).eq("dealership_id",dealershipId).order("created_at",{ascending:false})),
    all("finance_installments",()=>supabase.from("finance_installments").select("*").eq("dealership_id",dealershipId).order("due_date",{ascending:true})),
    all("finance_current_accounts",()=>supabase.from("finance_current_accounts").select(`*,customer:finance_customers(id,full_name,phone),vehicle:vehicles(id,brand,model,plate)`).eq("dealership_id",dealershipId).order("created_at",{ascending:false})),
    all("finance_current_account_payments",()=>supabase.from("finance_current_account_payments").select(`*,entity:finance_entities(id,name,currency),check:finance_checks(id,number,amount,currency,status,due_date,issuer_name,bank:finance_banks(id,name))`).eq("dealership_id",dealershipId).order("payment_date",{ascending:true})),
    all("finance_suppliers",()=>supabase.from("finance_suppliers").select("*").eq("dealership_id",dealershipId).order("name",{ascending:true})),
    all("finance_supplier_expenses",()=>supabase.from("finance_supplier_expenses").select(`*,supplier:finance_suppliers(id,name)`).eq("dealership_id",dealershipId).order("due_date",{ascending:true})),
    all("finance_supplier_payments",()=>supabase.from("finance_supplier_payments").select(`*,supplier:finance_suppliers(id,name),expense:finance_supplier_expenses(id,description,due_date,currency),entity:finance_entities(id,name,currency),check:finance_checks(id,number,check_type,status,amount,currency,due_date,bank:finance_banks(id,name))`).eq("dealership_id",dealershipId).gte("payment_date",exportFrom).lte("payment_date",exportTo).order("payment_date",{ascending:true})),
    supabase.from("dealership_activity_periods").select("finance_movement_categories").eq("dealership_id",dealershipId).maybeSingle(),
    all("finance_cash_closings",()=>supabase.from("finance_cash_closings").select("*,entity:finance_entities(name)").eq("dealership_id",dealershipId).lte("period_from",exportTo).or(`period_to.gte.${exportFrom},period_to.is.null`).order("period_from",{ascending:true})),
    supabase.rpc("finance_cash_closings_check_v1",{p_dealership_id:dealershipId}),
    // El flujo de fondos va en una hoja aparte; si esta persona no tiene permiso o falla, el Excel sale igual sin esa hoja.
    supabase.rpc("finance_cash_flow_v1",{p_dealership_id:dealershipId,p_days:90}).then(result=>result,()=>({data:null,error:true})),
   ]);
   const results=[entitiesRes,banksRes,movementsRes,checksRes,plansRes,installmentsRes,currentAccountsRes,currentAccountPaymentsRes,suppliersRes,supplierExpensesRes,supplierPaymentsRes,activityPeriodRes,cashClosingsRes,cashChecksRes];
   const failed=results.find(result=>result?.error); if(failed?.error)throw failed.error;
   const movementCategories=Array.isArray(activityPeriodRes.data?.finance_movement_categories)?activityPeriodRes.data.finance_movement_categories.map(normalizeMovementCategory).filter(Boolean):[];
   // La librería de Excel se descarga recién acá (S9), no al abrir Tesorería.
   const {buildFinanceWorkbook,downloadFinanceWorkbook}=await import("./financeExport");
   const workbook=buildFinanceWorkbook({entities:entitiesRes.data||[],movements:movementsRes.data||[],banks:banksRes.data||[],checks:checksRes.data||[],plans:plansRes.data||[],installments:installmentsRes.data||[],currentAccounts:currentAccountsRes.data||[],currentAccountPayments:currentAccountPaymentsRes.data||[],suppliers:suppliersRes.data||[],supplierExpenses:supplierExpensesRes.data||[],supplierPayments:supplierPaymentsRes.data||[],movementCategories,cashClosings:cashClosingsRes.data||[],changedClosingIds:(cashChecksRes.data||[]).filter(row=>row.changed).map(row=>row.closing_id),cashFlow:cashFlowRes?.error?null:cashFlowRes?.data||null,fromDate:exportFrom,toDate:exportTo});
   downloadFinanceWorkbook(workbook,dealershipId,exportFrom,exportTo);toast.success("Excel exportado correctamente");
  }catch(error){console.error("Error exportando Excel:",error);toast.error(error.message||"No se pudo exportar el Excel")}finally{setIsExporting(false)}
 };

 return <div className="fin-v2-root">
  <div className="fin-v2-topbar"><div><span className="fin-eyebrow">Tesorería</span><h2>Gestión financiera</h2><p>Gestiona toda tu agencia desde un mismo lugar</p></div>
   <div className="fin-exportBar"><div className="fin-exportField"><label>Desde</label><input type="date" value={exportFrom} onChange={e=>setExportFrom(e.target.value)}/></div><div className="fin-exportField"><label>Hasta</label><input type="date" value={exportTo} onChange={e=>setExportTo(e.target.value)}/></div><button type="button" className="fin-exportBtn" onClick={handleExportFinanceExcel} disabled={isExporting}>{isExporting?"Exportando...":"Exportar Excel"}</button></div>
  </div>
  <div className="fin-v2-tabs">{TESORERIA_TABS.map(tab=><button key={tab.id} type="button" className={isActiveRoute(tab.to)?"active":""} onClick={()=>navigate(tab.to)}>{tab.label}</button>)}</div>
  <Outlet/>
 </div>;
}
