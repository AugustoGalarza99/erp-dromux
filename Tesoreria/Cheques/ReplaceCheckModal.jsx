import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { money } from "../financeHelpers";
import { formatDateAR, todayAR } from "./checkUtils";

/**
 * Carga el cheque nuevo que reemplaza a uno rechazado (cheques de tercero en pesos).
 * Baja la deuda que dejó el rechazo y deja los dos cheques unidos. Se puede usar más de una vez (dos cheques por uno).
 */
export default function ReplaceCheckModal({ check, accountId, dealershipId, banks, onClose, onDone }) {
  const accId = accountId || check.rejection_current_account_id;
  const [account, setAccount] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({
    number: "",
    amount: "",
    due_date: "",
    received_date: todayAR(),
    bank_id: check.bank_id || "",
    issuer_name: check.issuer_name || "",
    issuer_document: check.issuer_document || "",
    format: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!accId) {
        setLoadError("Este rechazo no dejó una deuda del cliente para pagar con otro cheque.");
        return;
      }
      const { data, error } = await supabase
        .from("finance_current_accounts")
        .select("id,balance_amount,currency,status")
        .eq("id", accId)
        .eq("dealership_id", dealershipId)
        .maybeSingle();
      if (!alive) return;
      if (error || !data) return setLoadError(error?.message || "No se encontró la deuda del cliente");
      setAccount(data);
      setForm((f) => (f.amount ? f : { ...f, amount: String(Number(data.balance_amount || 0)) }));
    })();
    return () => {
      alive = false;
    };
  }, [accId, dealershipId]);

  const remaining = Number(account?.balance_amount || 0);

  const submit = async (e) => {
    e.preventDefault();
    if (busyRef.current) return;
    const amount = Number(form.amount);
    if (!form.number.trim()) return toast.warning("Escribí el número del cheque nuevo");
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7)
      return toast.warning("El importe tiene que ser mayor a cero, con hasta dos decimales");
    if (amount > remaining + 0.001)
      return toast.warning(`El cheque no puede ser por más de lo que falta cobrar (${money(remaining, "ARS")})`);
    if (!form.due_date) return toast.warning("Indicá la fecha de vencimiento del cheque");
    if (!form.received_date) return toast.warning("Indicá el día en que lo recibiste");

    busyRef.current = true;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("finance_replace_rejected_check_v1", {
        p_check_id: check.id,
        p_number: form.number.trim(),
        p_amount: amount,
        p_due_date: form.due_date,
        p_received_date: form.received_date,
        p_bank_id: form.bank_id || null,
        p_issuer_name: form.issuer_name.trim() || null,
        p_issuer_document: form.issuer_document.trim() || null,
        p_format: form.format || null,
        p_notes: form.notes.trim() || null,
      });
      if (error) throw error;
      const left = Number(data?.remaining ?? 0);
      toast.success(
        left > 0
          ? `Cheque de reemplazo cargado. Todavía faltan ${money(left, "ARS")}`
          : "Cheque de reemplazo cargado. La deuda quedó saldada",
      );
      onDone?.(data);
      onClose();
    } catch (err) {
      console.error(err);
      toast.error(err.message || "No se pudo cargar el reemplazo");
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="fin-modalOverlay fin-chkOverlay" onClick={() => !busy && onClose()}>
      <div
        className="fin-modal fin-chkModal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="chk-repl-title"
      >
        <div className="fin-chkModalHead">
          <div>
            <h3 id="chk-repl-title">Cheque de reemplazo</h3>
            <p>
              Reemplaza al cheque rechazado N° {check.number} ({money(check.amount, check.currency)}
              {check.rejection_date ? `, rechazado el ${formatDateAR(check.rejection_date)}` : ""})
            </p>
          </div>
          <button type="button" className="fin-chkClose" onClick={onClose} aria-label="Cerrar" disabled={busy}>
            <X size={20} />
          </button>
        </div>

        {loadError ? (
          <div className="fin-chkBox bad">
            <p>{loadError}</p>
            <div className="fin-chkActions">
              <button type="button" className="mini-btn" onClick={onClose}>
                Cerrar
              </button>
            </div>
          </div>
        ) : !account ? (
          <p className="fin-chkTimelineNote">Cargando...</p>
        ) : remaining <= 0 ? (
          <div className="fin-chkBox good">
            <strong>La deuda de este rechazo ya está saldada.</strong>
            <div className="fin-chkActions">
              <button type="button" className="mini-btn" onClick={onClose}>
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="fin-formGrid">
            <div className="fin-chkBox info full">
              Falta cobrar <strong>{money(remaining, "ARS")}</strong> de esta deuda. El cheque nuevo queda como cheque
              de tercero pendiente y la deuda del cliente baja por ese importe.
            </div>
            <div className="fin-field">
              <label>Número del cheque nuevo</label>
              <input value={form.number} disabled={busy} onChange={(e) => set("number", e.target.value)} />
            </div>
            <div className="fin-field">
              <label>Importe</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={form.amount}
                disabled={busy}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => set("amount", e.target.value)}
              />
            </div>
            <div className="fin-field">
              <label>Día en que lo recibiste</label>
              <input
                type="date"
                value={form.received_date}
                min={check.rejection_date || undefined}
                max={todayAR()}
                disabled={busy}
                onChange={(e) => set("received_date", e.target.value)}
              />
            </div>
            <div className="fin-field">
              <label>Fecha de pago / vencimiento</label>
              <input
                type="date"
                value={form.due_date}
                disabled={busy}
                onChange={(e) => set("due_date", e.target.value)}
              />
            </div>
            <div className="fin-field">
              <label>Banco</label>
              <select value={form.bank_id} disabled={busy} onChange={(e) => set("bank_id", e.target.value)}>
                <option value="">Sin banco</option>
                {(banks || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="fin-field">
              <label>Físico o eCheq</label>
              <select value={form.format} disabled={busy} onChange={(e) => set("format", e.target.value)}>
                <option value="">Sin indicar</option>
                <option value="physical">Cheque físico (papel)</option>
                <option value="echeq">eCheq (electrónico)</option>
              </select>
            </div>
            <div className="fin-field">
              <label>Quién lo emitió</label>
              <input value={form.issuer_name} disabled={busy} onChange={(e) => set("issuer_name", e.target.value)} />
            </div>
            <div className="fin-field">
              <label>Documento del emisor</label>
              <input
                value={form.issuer_document}
                disabled={busy}
                onChange={(e) => set("issuer_document", e.target.value)}
              />
            </div>
            <div className="fin-field full">
              <label>Notas (opcional)</label>
              <textarea value={form.notes} disabled={busy} onChange={(e) => set("notes", e.target.value)} />
            </div>
            <div className="fin-chkActions full">
              <button type="button" className="fin-btn-light" disabled={busy} onClick={onClose}>
                Cancelar
              </button>
              <button type="submit" className="mini-btn" disabled={busy}>
                {busy ? "Guardando..." : "Cargar reemplazo"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
