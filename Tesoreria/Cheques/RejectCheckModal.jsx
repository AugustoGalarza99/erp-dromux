import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { fetchAllFinanceRows, money } from "../financeHelpers";
import { REJECTION_CASE_LABELS, describeRejection, todayAR } from "./checkUtils";

// Lista con buscador: hay concesionarios con miles de clientes.
function PickerList({ label, items, value, onChange, disabled, placeholder }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const base = t ? items.filter((i) => i.name.toLowerCase().includes(t)) : items;
    const list = base.slice(0, 100);
    const selected = items.find((i) => i.id === value);
    return selected && !list.some((i) => i.id === selected.id) ? [selected, ...list] : list;
  }, [items, q, value]);
  return (
    <div className="fin-field full">
      <label>{label}</label>
      <input
        type="search"
        value={q}
        disabled={disabled}
        placeholder="Escribí para buscar por nombre"
        onChange={(e) => setQ(e.target.value)}
      />
      <select value={value || ""} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{placeholder}</option>
        {shown.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      {items.length > 100 && !q.trim() && (
        <small className="fin-helpText">Se muestran los primeros 100. Usá el buscador para ver el resto.</small>
      )}
    </div>
  );
}

/**
 * "Rechazado": 1) muestra qué va a pasar (vista previa de la base, sin guardar nada), 2) confirma, 3) ofrece cargar el reemplazo.
 * El rechazo NO se puede deshacer (C-28).
 */
export default function RejectCheckModal({ check, dealershipId, entities, onClose, onRejected, onStartReplacement }) {
  const [plan, setPlan] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [customers, setCustomers] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [customerId, setCustomerId] = useState("");
  const [noCustomer, setNoCustomer] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [noSupplier, setNoSupplier] = useState(false);
  const [rejectDate, setRejectDate] = useState(todayAR());
  const [reason, setReason] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeEntityId, setFeeEntityId] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const busyRef = useRef(false);
  // El estado que la persona estaba viendo al abrir: si cambió mientras tanto, la base frena el rechazo.
  const seenStatus = useRef(check.status);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [prev, cust, supp] = await Promise.all([
          supabase.rpc("finance_check_rejection_preview_v1", { p_check_id: check.id }),
          fetchAllFinanceRows(
            () =>
              supabase
                .from("finance_customers")
                .select("id,full_name")
                .eq("dealership_id", dealershipId)
                .order("full_name")
                .order("id"),
            "Clientes",
          ),
          fetchAllFinanceRows(
            () =>
              supabase
                .from("finance_suppliers")
                .select("id,name")
                .eq("dealership_id", dealershipId)
                .order("name")
                .order("id"),
            "Proveedores",
          ),
        ]);
        if (prev.error) throw prev.error;
        if (!alive) return;
        const p = prev.data;
        if (!p) throw new Error("No se encontró el cheque");
        setPlan(p);
        setCustomers(cust.map((c) => ({ id: c.id, name: c.full_name || "(sin nombre)" })));
        setSuppliers(supp.map((s) => ({ id: s.id, name: s.name || "(sin nombre)" })));
        setCustomerId(p.customer_id || "");
        setSupplierId(p.supplier_id || "");
        setFeeEntityId(p.cash?.[0]?.entity_id || check.entity_id || "");
      } catch (e) {
        if (alive) setLoadError(e.message || "No se pudo preparar el rechazo");
      }
    })();
    return () => {
      alive = false;
    };
  }, [check.id, check.entity_id, dealershipId]);

  const feeEntities = useMemo(
    () => (entities || []).filter((e) => e.currency === check.currency),
    [entities, check.currency],
  );
  const customerName =
    customers.find((c) => c.id === customerId)?.name || (plan?.customer_id === customerId ? plan?.customer_name : "");
  const supplierName = suppliers.find((s) => s.id === supplierId)?.name || "";
  const feeEntityName = feeEntities.find((e) => e.id === feeEntityId)?.name || "";

  const needsCustomer = Boolean(plan?.needs_customer);
  const needsSupplier = Boolean(plan?.needs_supplier) && !plan?.credit_lender;
  const lines = describeRejection(plan, {
    customerName,
    noCustomer,
    supplierName,
    noSupplier,
    feeAmount,
    feeEntityName,
  });

  const submit = async () => {
    if (busyRef.current || !plan) return;
    if (reason.trim().length < 3) return toast.warning("Escribí el motivo del rechazo (por ejemplo: sin fondos)");
    if (needsCustomer && !noCustomer && !customerId)
      return toast.warning("Elegí el cliente que te vuelve a deber o marcá que no se cree la deuda");
    if (needsSupplier && !noSupplier && !supplierId)
      return toast.warning("Elegí el proveedor al que le volvés a deber o marcá que no se cree la deuda");
    const fee = feeAmount === "" ? 0 : Number(feeAmount);
    if (!Number.isFinite(fee) || fee < 0 || Math.abs(fee * 100 - Math.round(fee * 100)) > 1e-7)
      return toast.warning("El gasto del banco tiene que ser cero o más, con hasta dos decimales");
    if (fee > 0 && !feeEntityId) return toast.warning("Elegí de qué cuenta salió el gasto del banco");
    if (!understood) return toast.warning("Marcá la casilla que confirma que entendés que no se puede deshacer");

    busyRef.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("finance_reject_check_v1", {
        p_check_id: check.id,
        p_expected_status: seenStatus.current,
        p_reject_date: rejectDate || null,
        p_reason: reason.trim(),
        p_customer_id: needsCustomer && !noCustomer ? customerId : null,
        p_no_customer_debt: needsCustomer ? noCustomer : false,
        p_supplier_id: needsSupplier && !noSupplier ? supplierId : null,
        p_no_supplier_debt: needsSupplier ? noSupplier : false,
        p_fee_amount: fee > 0 ? fee : null,
        p_fee_entity_id: fee > 0 ? feeEntityId : null,
      });
      if (error) throw error;
      toast.success("Cheque rechazado");
      setDone(data);
      onRejected?.(data);
    } catch (e) {
      console.error(e);
      toast.error(e.message || "No se pudo rechazar el cheque");
      busyRef.current = false;
      setBusy(false);
      return;
    }
    // Queda "ocupado" para siempre en esta ventana: ya se rechazó. No hay segundo intento posible.
  };

  const closeIfFree = () => {
    if (!busy || done) onClose();
  };

  const canReplace = done && check.check_type === "third_party" && check.currency === "ARS" && done.current_account_id;

  return (
    <div className="fin-modalOverlay fin-chkOverlay" onClick={closeIfFree}>
      <div
        className="fin-modal fin-chkModal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="chk-reject-title"
      >
        <div className="fin-chkModalHead">
          <div>
            <h3 id="chk-reject-title">Rechazar cheque {check.number}</h3>
            <p>
              {check.check_type === "own" ? "Cheque propio" : "Cheque de tercero"} ·{" "}
              {money(check.amount, check.currency)}
            </p>
          </div>
          <button
            type="button"
            className="fin-chkClose"
            onClick={closeIfFree}
            aria-label="Cerrar"
            disabled={busy && !done}
          >
            <X size={20} />
          </button>
        </div>

        {done ? (
          <div className="fin-chkDone">
            <div className="fin-chkBox good">
              <strong>El cheque quedó rechazado.</strong>
              <p>La caja y las deudas ya se corrigieron. Podés ver todo en el recorrido del cheque.</p>
            </div>
            {canReplace ? (
              <>
                <p>
                  <strong>¿El cliente te dio otro cheque?</strong> Cargalo ahora: baja la deuda y los dos cheques quedan
                  unidos.
                </p>
                <div className="fin-chkActions">
                  <button type="button" className="fin-btn-light" onClick={onClose}>
                    Más tarde
                  </button>
                  <button type="button" className="mini-btn" onClick={() => onStartReplacement?.(done)}>
                    Cargar el cheque de reemplazo
                  </button>
                </div>
              </>
            ) : (
              <>
                {check.check_type === "own" && done.supplier_expense_id && (
                  <p>
                    Para reemplazarlo, pagá la deuda nueva «Cheque rechazado N° {check.number}» desde{" "}
                    <strong>Proveedores</strong> (con otro cheque propio, transferencia o efectivo).
                  </p>
                )}
                {check.check_type === "third_party" && done.current_account_id && check.currency !== "ARS" && (
                  <p>
                    El reemplazo con un botón es solo para cheques en pesos. Para cobrar esta deuda en dólares usá{" "}
                    <strong>Cuentas corrientes</strong>.
                  </p>
                )}
                <div className="fin-chkActions">
                  <button type="button" className="mini-btn" onClick={onClose}>
                    Listo
                  </button>
                </div>
              </>
            )}
          </div>
        ) : loadError ? (
          <div className="fin-chkBox bad">
            <strong>No se puede rechazar este cheque ahora.</strong>
            <p>{loadError}</p>
            <div className="fin-chkActions">
              <button type="button" className="mini-btn" onClick={onClose}>
                Cerrar
              </button>
            </div>
          </div>
        ) : !plan ? (
          <p className="fin-chkTimelineNote">Calculando qué pasaría...</p>
        ) : !plan.can_reject ? (
          <div className="fin-chkBox bad">
            <strong>Este cheque ya está {plan.status === "rejected" ? "rechazado" : "anulado"}.</strong>
            <div className="fin-chkActions">
              <button type="button" className="mini-btn" onClick={onClose}>
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="fin-chkBox info">
              <strong>{REJECTION_CASE_LABELS[plan.case] || "Cheque"}</strong>
              <span> · Esto es lo que va a pasar si confirmás:</span>
            </div>
            <ul className="fin-chkWhat">
              {lines.map((l, i) => (
                <li key={`${l.title}-${i}`} className={l.kind}>
                  <strong>{l.title}:</strong> {l.text}
                </li>
              ))}
            </ul>

            {plan.credit_lender && (
              <div className="fin-chkBox warn">
                <strong>Atención:</strong> este cheque se usó para pagar un crédito de la empresa ({plan.credit_lender}
                ). Después del rechazo tenés que revisar ese crédito a mano.
              </div>
            )}

            <div className="fin-formGrid">
              {needsCustomer && (
                <>
                  {!noCustomer && (
                    <PickerList
                      label="Cliente que te vuelve a deber"
                      items={customers}
                      value={customerId}
                      onChange={setCustomerId}
                      disabled={busy}
                      placeholder={
                        plan.suggested_name
                          ? `Elegir cliente (el cheque dice: ${plan.suggested_name})`
                          : "Elegir cliente"
                      }
                    />
                  )}
                  <label className="fin-chkCheck full">
                    <input
                      type="checkbox"
                      checked={noCustomer}
                      disabled={busy}
                      onChange={(e) => setNoCustomer(e.target.checked)}
                    />
                    <span>No crear la deuda del cliente (la anoto yo a mano)</span>
                  </label>
                </>
              )}
              {needsSupplier && (
                <>
                  {!noSupplier && (
                    <PickerList
                      label="Proveedor al que le volvés a deber"
                      items={suppliers}
                      value={supplierId}
                      onChange={setSupplierId}
                      disabled={busy}
                      placeholder={
                        plan.delivered_to
                          ? `Elegir proveedor (se le entregó a: ${plan.delivered_to})`
                          : "Elegir proveedor"
                      }
                    />
                  )}
                  <label className="fin-chkCheck full">
                    <input
                      type="checkbox"
                      checked={noSupplier}
                      disabled={busy}
                      onChange={(e) => setNoSupplier(e.target.checked)}
                    />
                    <span>No crear la deuda con el proveedor (la anoto yo a mano)</span>
                  </label>
                </>
              )}
              <div className="fin-field">
                <label>Fecha del rechazo</label>
                <input
                  type="date"
                  value={rejectDate}
                  min={check.received_date || undefined}
                  max={todayAR()}
                  disabled={busy}
                  onChange={(e) => setRejectDate(e.target.value)}
                />
              </div>
              <div className="fin-field">
                <label>Gasto del banco (opcional)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={feeAmount}
                  disabled={busy}
                  placeholder="0"
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setFeeAmount(e.target.value)}
                />
              </div>
              {Number(feeAmount) > 0 && (
                <div className="fin-field full">
                  <label>Cuenta de la que salió el gasto del banco</label>
                  <select value={feeEntityId} disabled={busy} onChange={(e) => setFeeEntityId(e.target.value)}>
                    <option value="">Elegir cuenta</option>
                    {feeEntities.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="fin-field full">
                <label>Motivo del rechazo</label>
                <textarea
                  value={reason}
                  disabled={busy}
                  placeholder="Por ejemplo: sin fondos, cuenta cerrada, firma no coincide"
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </div>

            <div className="fin-chkBox bad">
              <strong>Esto no se puede deshacer.</strong>
              <p>
                Una vez confirmado, el cheque no puede volver a su estado anterior ni se puede borrar. Si te equivocás,
                hay que corregirlo con movimientos a mano.
              </p>
              <label className="fin-chkCheck">
                <input
                  type="checkbox"
                  checked={understood}
                  disabled={busy}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />
                <span>Entiendo que no se puede deshacer</span>
              </label>
            </div>

            <div className="fin-chkActions">
              <button type="button" className="fin-btn-light" disabled={busy} onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className="mini-btn fin-chkDanger" disabled={busy || !understood} onClick={submit}>
                {busy ? "Rechazando..." : "Confirmar rechazo"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
