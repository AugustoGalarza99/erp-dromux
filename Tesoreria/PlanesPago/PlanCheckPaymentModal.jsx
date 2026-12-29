import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { money } from "../financeHelpers";
import { DUE_DATE_MIN, FORMAT_LABELS, dueDateMax, dueDateProblem, todayAR } from "../Cheques/checkUtils";

const emptyCheck = (previous) => ({
  number: "",
  amount: "",
  due_date: "",
  received_date: previous?.received_date || todayAR(),
  bank_id: previous?.bank_id || "",
  issuer_name: previous?.issuer_name || "",
  issuer_document: previous?.issuer_document || "",
  holder_name: previous?.holder_name || "",
  format: previous?.format || "physical",
  notes: "",
});

const cents = (value) => Math.round(Number(value || 0) * 100);
const validAmount = (value) => /^\d+([.]\d{1,2})?$/.test(String(value).trim()) && Number(value) > 0;

/** Cobrar un plan de pago con uno o varios cheques. La caja se mueve recién cuando se cobran en Cheques. */
export default function PlanCheckPaymentModal({ plan, installments, fromInstallmentId, dealershipId, onClose, onSaved }) {
  const isDelivery = plan.plan_type === "deliveries";
  const pending = (installments || []).filter(
    (row) => !["paid", "cancelled"].includes(row.status) && cents(row.total_amount) > cents(row.paid_amount)
  );

  const [fromId, setFromId] = useState(fromInstallmentId || pending[0]?.id || "");
  const [checks, setChecks] = useState([emptyCheck()]);
  const [banks, setBanks] = useState([]);
  const [repeated, setRepeated] = useState([]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const requestRef = useRef(null);

  useEffect(() => {
    supabase
      .from("finance_banks")
      .select("id, name")
      .eq("dealership_id", dealershipId)
      .order("name")
      .then(({ data, error }) => {
        if (error) toast.error("No se pudieron cargar los bancos");
        else setBanks(data || []);
      });
  }, [dealershipId]);

  const fromNumber = pending.find((row) => row.id === fromId)?.installment_number;
  const targets = pending.filter((row) => row.installment_number >= fromNumber);
  const dueCents = isDelivery
    ? cents(plan.balance_amount ?? plan.total_amount)
    : targets.reduce((sum, row) => sum + cents(row.total_amount) - cents(row.paid_amount), 0);
  const totalCents = checks.reduce((sum, check) => sum + cents(check.amount), 0);
  const exceeds = totalCents > dueCents;

  // Cómo quedarían las cuotas con estos importes (orientativo: el cálculo definitivo lo hace la base)
  let left = totalCents;
  const allocation = [];
  if (!isDelivery && !exceeds) {
    for (const row of targets) {
      if (left <= 0) break;
      const balance = cents(row.total_amount) - cents(row.paid_amount);
      const take = Math.min(left, balance);
      allocation.push({ number: row.installment_number, take: take / 100, full: take === balance, rest: (balance - take) / 100 });
      left -= take;
    }
  }

  const update = (index, patch) => {
    setRepeated([]);
    setChecks((prev) => prev.map((check, i) => (i === index ? { ...check, ...patch } : check)));
  };

  const submit = async () => {
    if (savingRef.current) return;
    if (!isDelivery && !fromId) return toast.warning("Elegí desde qué cuota se cobra");
    for (const [index, check] of checks.entries()) {
      const label = `Cheque ${index + 1}`;
      if (!check.number.trim()) return toast.warning(`${label}: ingresá el número`);
      if (!validAmount(check.amount)) return toast.warning(`${label}: ingresá un importe con hasta dos decimales`);
      if (!check.due_date) return toast.warning(`${label}: ingresá el vencimiento`);
      const problem = dueDateProblem(check.due_date);
      if (problem) return toast.warning(`${label}: ${problem}`);
    }
    if (exceeds) return toast.warning("Los cheques superan lo que falta cobrar. No hay vuelto: ajustá los importes");

    savingRef.current = true;
    setSaving(true);
    try {
      const payload = checks.map((check) => ({
        ...check,
        number: check.number.trim(),
        amount: Number(check.amount).toFixed(2),
      }));
      const fingerprint = JSON.stringify([plan.id, fromId, payload]);

      // Aviso (no frena) si ya hay un cheque con el mismo número y banco
      if (!repeated.length && requestRef.current?.fingerprint !== fingerprint) {
        const { data, error } = await supabase
          .from("finance_checks")
          .select("number, bank_id")
          .eq("dealership_id", dealershipId)
          .neq("status", "cancelled")
          .in("number", payload.map((check) => check.number));
        if (error) throw error;
        const found = payload.filter((check) =>
          (data || []).some((row) => row.number === check.number && (row.bank_id || "") === check.bank_id)
        );
        if (found.length) {
          setRepeated(found.map((check) => check.number));
          return;
        }
      }

      // El mismo identificador en un reintento evita cargar dos veces si se cortó la conexión
      if (requestRef.current?.fingerprint !== fingerprint) {
        requestRef.current = { fingerprint, id: globalThis.crypto.randomUUID() };
      }
      const { data, error } = await supabase.rpc("finance_receive_plan_checks_v1", {
        p_operation_id: requestRef.current.id,
        p_plan_id: plan.id,
        p_from_installment_id: isDelivery ? null : fromId,
        p_payment_date: todayAR(),
        p_checks: payload,
        p_notes: null,
      });
      if (error) throw error;
      toast.success(
        data?.already_processed
          ? "Estos cheques ya se habían registrado; no se cargaron de nuevo"
          : "Cheques registrados. La caja se mueve cuando los cobres en Cheques"
      );
      await onSaved();
    } catch (error) {
      console.error("Error cobrando con cheque:", error);
      toast.error(error.message || "No se pudieron registrar los cheques");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fin-modalOverlay" onClick={() => !saving && onClose()}>
      <div
        className="fin-modal"
        style={{ maxWidth: 760, width: "min(96vw, 760px)", maxHeight: "90vh", overflowY: "auto" }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="fin-modalHeader">
          <div>
            <h3>Cobrar con cheque</h3>
            <p>{plan.customer?.full_name || "Cliente"} · {plan.plan_name}. Los cheques quedan en Cheques como pendientes.</p>
          </div>
          <button type="button" className="mini-btn fin-btn-light" disabled={saving} onClick={onClose}>Cerrar</button>
        </div>

        {!isDelivery && (
          <div className="fin-field">
            <label>Cobrar desde la cuota</label>
            <select value={fromId} disabled={saving} onChange={(e) => { setFromId(e.target.value); setRepeated([]); }}>
              {pending.map((row) => (
                <option key={row.id} value={row.id}>
                  #{row.installment_number} · falta {money((cents(row.total_amount) - cents(row.paid_amount)) / 100, "ARS")}
                </option>
              ))}
            </select>
          </div>
        )}
        <p><strong>Falta cobrar {isDelivery ? "del plan" : "desde esa cuota"}: {money(dueCents / 100, "ARS")}</strong></p>

        {checks.map((check, index) => (
          <div key={index} style={{ border: "1px solid #dce2ed", borderRadius: 12, padding: 12, marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong>Cheque {index + 1}</strong>
              {checks.length > 1 && (
                <button type="button" className="mini-btn fin-btn-light" disabled={saving} onClick={() => { setRepeated([]); setChecks((prev) => prev.filter((_, i) => i !== index)); }}>Quitar</button>
              )}
            </div>
            <div className="fin-formGrid">
              <div className="fin-field"><label>Número *</label><input value={check.number} onChange={(e) => update(index, { number: e.target.value })} /></div>
              <div className="fin-field"><label>Importe en pesos *</label><input type="number" min="0.01" step="0.01" onWheel={(e) => e.currentTarget.blur()} value={check.amount} onChange={(e) => update(index, { amount: e.target.value })} /></div>
              <div className="fin-field"><label>Vencimiento / fecha de pago *</label><input type="date" min={DUE_DATE_MIN} max={dueDateMax()} value={check.due_date} onChange={(e) => update(index, { due_date: e.target.value })} /></div>
              <div className="fin-field"><label>Banco</label>
                <select value={check.bank_id} onChange={(e) => update(index, { bank_id: e.target.value })}>
                  <option value="">Banco no especificado</option>
                  {banks.map((bank) => <option key={bank.id} value={bank.id}>{bank.name}</option>)}
                </select>
              </div>
              <div className="fin-field"><label>Librador (quien firma)</label><input placeholder={plan.customer?.full_name || ""} value={check.issuer_name} onChange={(e) => update(index, { issuer_name: e.target.value })} /></div>
              <div className="fin-field"><label>CUIT / DNI del librador</label><input value={check.issuer_document} onChange={(e) => update(index, { issuer_document: e.target.value })} /></div>
              <div className="fin-field"><label>Titular / endosante</label><input value={check.holder_name} onChange={(e) => update(index, { holder_name: e.target.value })} /></div>
              <div className="fin-field"><label>Físico / eCheq</label>
                <select value={check.format} onChange={(e) => update(index, { format: e.target.value })}>
                  {Object.entries(FORMAT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </div>
              <div className="fin-field"><label>Fecha de recepción</label><input type="date" max={todayAR()} value={check.received_date} onChange={(e) => update(index, { received_date: e.target.value })} /></div>
              <div className="fin-field full"><label>Nota</label><input value={check.notes} onChange={(e) => update(index, { notes: e.target.value })} /></div>
            </div>
          </div>
        ))}

        <button
          type="button"
          className="mini-btn fin-btn-light"
          disabled={saving || checks.length >= 30}
          onClick={() => { setRepeated([]); setChecks((prev) => [...prev, emptyCheck(prev[prev.length - 1])]); }}
        >
          + Agregar otro cheque
        </button>

        <div style={{ marginTop: 16, display: "grid", gap: 6 }}>
          <div>Total en cheques: <strong>{money(totalCents / 100, "ARS")}</strong></div>
          {isDelivery ? (
            <div>Saldo que quedaría: <strong>{money(Math.max(0, dueCents - totalCents) / 100, "ARS")}</strong></div>
          ) : (
            allocation.map((row) => (
              <div key={row.number}>
                Cuota #{row.number}: <strong>{row.full ? "queda pagada" : `parcial, faltarán ${money(row.rest, "ARS")}`}</strong>
              </div>
            ))
          )}
          {exceeds && <strong style={{ color: "#b42318" }}>Los cheques superan lo que falta cobrar. No hay vuelto.</strong>}
          {repeated.length > 0 && (
            <strong style={{ color: "#b54708" }}>
              Ojo: ya hay un cheque cargado con el número {repeated.join(", ")} en ese banco. Si está bien, tocá «Confirmar igual».
            </strong>
          )}
        </div>

        <button type="button" className="mini-btn" style={{ marginTop: 16 }} disabled={saving || totalCents <= 0 || exceeds} onClick={submit}>
          {saving ? "Registrando..." : repeated.length ? "Confirmar igual" : "Registrar cheques"}
        </button>
      </div>
    </div>
  );
}
