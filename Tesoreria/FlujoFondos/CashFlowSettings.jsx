import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { Modal } from "../CierreCaja/closingUi";
import { formatDate, fullMoney } from "./cashFlowUtils";

/*
 * Gastos fijos, reserva y botones. Se guarda SOLO con las funciones de la base (037):
 * finance_save_flow_settings_v1 y finance_save_recurring_item_v1. La pantalla no calcula nada.
 */

const emptyForm = (today) => ({
  id: null,
  direction: "out",
  name: "",
  amount: "",
  currency: "ARS",
  month_day: "1",
  scope: "agency",
  starts_on: today,
  ends_on: "",
  paid_through: "",
  is_active: true,
  notes: "",
});

const toNumber = (text) => {
  const clean = String(text ?? "").trim().replace(/\./g, "").replace(",", ".");
  if (clean === "") return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
};

const amountText = (value) => (value === null || value === undefined ? "" : String(value).replace(".", ","));

export default function CashFlowSettings({ dealershipId, today, settings, onChanged }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [reserveArs, setReserveArs] = useState(amountText(settings.reserve_ars));
  const [reserveUsd, setReserveUsd] = useState(amountText(settings.reserve_usd));

  useEffect(() => {
    setReserveArs(amountText(settings.reserve_ars));
    setReserveUsd(amountText(settings.reserve_usd));
  }, [settings.reserve_ars, settings.reserve_usd]);

  const loadItems = useCallback(async () => {
    const { data, error } = await supabase
      .from("finance_recurring_items")
      .select("id, direction, name, amount, currency, month_day, scope, starts_on, ends_on, paid_through, is_active, notes")
      .eq("dealership_id", dealershipId)
      .order("is_active", { ascending: false })
      .order("name");
    if (error) toast.error("No se pudieron leer los gastos fijos");
    else setItems(data || []);
    setLoading(false);
  }, [dealershipId]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const guarded = async (action) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await action();
    } catch (error) {
      toast.error(error.message || "No se pudo guardar");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const saveSettings = (next) =>
    guarded(async () => {
      const { error } = await supabase.rpc("finance_save_flow_settings_v1", {
        p_dealership_id: dealershipId,
        p_reserve_ars: next.reserve_ars,
        p_reserve_usd: next.reserve_usd,
        p_include_personal: next.include_personal,
        p_show_stock: next.show_stock,
      });
      if (error) throw error;
      toast.success("Guardado");
      await onChanged();
    });

  const current = () => ({
    reserve_ars: Number(settings.reserve_ars || 0),
    reserve_usd: Number(settings.reserve_usd || 0),
    include_personal: settings.include_personal,
    show_stock: settings.show_stock,
  });

  const saveReserve = () => {
    const ars = toNumber(reserveArs) ?? 0;
    const usd = toNumber(reserveUsd) ?? 0;
    if (ars < 0 || usd < 0) return toast.warning("La reserva no puede ser negativa");
    return saveSettings({ ...current(), reserve_ars: ars, reserve_usd: usd });
  };

  const saveItem = () => {
    const amount = toNumber(form.amount);
    const day = Number(form.month_day);
    if (!form.name.trim()) return toast.warning("Poné un nombre");
    if (!amount || amount <= 0) return toast.warning("Poné un importe mayor a cero");
    if (!(day >= 1 && day <= 31)) return toast.warning("El día va de 1 a 31");
    if (!form.starts_on) return toast.warning("Indicá desde cuándo");
    if (form.ends_on && form.ends_on < form.starts_on) return toast.warning("El final no puede ser anterior al inicio");
    return guarded(async () => {
      const { error } = await supabase.rpc("finance_save_recurring_item_v1", {
        p_dealership_id: dealershipId,
        p_item_id: form.id,
        p_direction: form.direction,
        p_name: form.name.trim(),
        p_amount: amount,
        p_currency: form.currency,
        p_month_day: day,
        p_scope: form.scope,
        p_starts_on: form.starts_on,
        p_ends_on: form.ends_on || null,
        p_paid_through: form.paid_through || null,
        p_is_active: form.is_active,
        p_notes: form.notes.trim() || null,
      });
      if (error) throw error;
      toast.success("Guardado");
      setForm(null);
      await Promise.all([loadItems(), onChanged()]);
    });
  };

  const edit = (item) =>
    setForm({
      id: item.id,
      direction: item.direction,
      name: item.name,
      amount: amountText(item.amount),
      currency: item.currency,
      month_day: String(item.month_day),
      scope: item.scope,
      starts_on: item.starts_on,
      ends_on: item.ends_on || "",
      paid_through: item.paid_through || "",
      is_active: item.is_active,
      notes: item.notes || "",
    });

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));

  return (
    <div className="fin-flowSettings">
      <section className="fin-flowCard">
        <h4>Reserva (tu colchón)</h4>
        <p className="fin-cashNote">Es la plata que no querés tocar. Lo que "podrías usar" es lo más bajo que va a haber menos esta reserva. Empieza en 0.</p>
        <div className="fin-flowReserve">
          <label className="fin-field">
            <span>En pesos</span>
            <input inputMode="decimal" value={reserveArs} onChange={(e) => setReserveArs(e.target.value)} placeholder="0" />
          </label>
          <label className="fin-field">
            <span>En dólares</span>
            <input inputMode="decimal" value={reserveUsd} onChange={(e) => setReserveUsd(e.target.value)} placeholder="0" />
          </label>
        </div>
        <button type="button" className="fin-cashBtn" disabled={saving} onClick={saveReserve}>
          Guardar reserva
        </button>
      </section>

      <section className="fin-flowCard">
        <h4>Qué mostrar</h4>
        <label className="fin-cashCheck">
          <input
            type="checkbox"
            checked={!!settings.include_personal}
            disabled={saving}
            onChange={(e) => saveSettings({ ...current(), include_personal: e.target.checked })}
          />
          <span>
            <strong>Mostrar gastos personales</strong>
            <small>Los gastos marcados como personales cuentan en el flujo. Si lo apagás, se ocultan (y bajan los números).</small>
          </span>
        </label>
        <label className="fin-cashCheck">
          <input
            type="checkbox"
            checked={!!settings.show_stock}
            disabled={saving}
            onChange={(e) => saveSettings({ ...current(), show_stock: e.target.checked })}
          />
          <span>
            <strong>Mostrar capital en autos (estimado)</strong>
            <small>Suma el precio de ingreso de los autos propios sin vender. Es un dato estimado, no entra en la línea del gráfico.</small>
          </span>
        </label>
      </section>

      <section className="fin-flowCard">
        <div className="fin-flowCardHead">
          <h4>Gastos e ingresos fijos</h4>
          <button type="button" className="fin-cashBtn" onClick={() => setForm(emptyForm(today))}>
            <Plus size={16} /> Agregar
          </button>
        </div>
        <p className="fin-cashNote">Alquiler, sueldos, un abono: lo que se repite todos los meses. Se cuentan desde hoy.</p>
        {loading ? (
          <p className="fin-flowEmpty">Cargando…</p>
        ) : items.length === 0 ? (
          <p className="fin-flowEmpty">Todavía no cargaste ninguno.</p>
        ) : (
          <ul className="fin-flowItems">
            {items.map((item) => (
              <li key={item.id} className={`fin-flowItem ${item.direction} ${item.is_active ? "" : "off"}`}>
                <div className="fin-flowItemMain">
                  <strong>{item.name}</strong>
                  <small>
                    Todos los meses, día {item.month_day === 31 ? "31 (o el último del mes)" : item.month_day} · desde {formatDate(item.starts_on)}
                    {item.ends_on ? ` hasta ${formatDate(item.ends_on)}` : ""}
                    {item.paid_through ? ` · pagado hasta ${formatDate(item.paid_through)}` : ""}
                  </small>
                  <div className="fin-flowTags">
                    <span className="fin-flowTag plain">{item.direction === "in" ? "Ingreso" : "Gasto"}</span>
                    {item.scope === "personal" && <span className="fin-flowTag plain">Personal</span>}
                    {!item.is_active && <span className="fin-flowTag plain">Pausado</span>}
                  </div>
                </div>
                <div className="fin-flowItemSide">
                  <b>{fullMoney(item.amount, item.currency)}</b>
                  <button type="button" className="fin-flowGo" onClick={() => edit(item)}>
                    Editar <Pencil size={13} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {form && (
        <Modal title={form.id ? "Editar gasto o ingreso fijo" : "Nuevo gasto o ingreso fijo"} onClose={() => setForm(null)}>
          <div className="fin-cashSwitch">
            <button type="button" className={form.direction === "out" ? "active" : ""} onClick={() => setForm((f) => ({ ...f, direction: "out" }))}>
              Gasto (sale)
            </button>
            <button type="button" className={form.direction === "in" ? "active" : ""} onClick={() => setForm((f) => ({ ...f, direction: "in" }))}>
              Ingreso (entra)
            </button>
          </div>
          <label className="fin-field">
            <span>Nombre</span>
            <input value={form.name} onChange={set("name")} maxLength={120} placeholder="Ej.: Alquiler del salón" />
          </label>
          <div className="fin-cashFilters" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <label className="fin-field">
              <span>Importe</span>
              <input inputMode="decimal" value={form.amount} onChange={set("amount")} placeholder="0" />
            </label>
            <label className="fin-field">
              <span>Moneda</span>
              <select value={form.currency} onChange={set("currency")}>
                <option value="ARS">Pesos</option>
                <option value="USD">Dólares</option>
              </select>
            </label>
            <label className="fin-field">
              <span>Día del mes</span>
              <input type="number" min="1" max="31" value={form.month_day} onChange={set("month_day")} />
            </label>
            <label className="fin-field">
              <span>De quién es</span>
              <select value={form.scope} onChange={set("scope")}>
                <option value="agency">De la agencia</option>
                <option value="personal">Personal</option>
              </select>
            </label>
            <label className="fin-field">
              <span>Desde</span>
              <input type="date" value={form.starts_on} onChange={set("starts_on")} />
            </label>
            <label className="fin-field">
              <span>Hasta (opcional)</span>
              <input type="date" value={form.ends_on} onChange={set("ends_on")} />
            </label>
          </div>
          <label className="fin-field">
            <span>Pagado hasta (opcional)</span>
            <input type="date" value={form.paid_through} onChange={set("paid_through")} />
          </label>
          <p className="fin-cashNote">Si ya pagaste este mes, poné acá la fecha de ese pago para que no se cuente de nuevo. El día 29, 30 o 31 pasa al último día de los meses más cortos.</p>
          <label className="fin-field">
            <span>Nota (opcional)</span>
            <textarea value={form.notes} onChange={set("notes")} maxLength={2000} />
          </label>
          {form.id && (
            <label className="fin-cashCheck">
              <input type="checkbox" checked={form.is_active} onChange={set("is_active")} />
              <span>
                <strong>Activo</strong>
                <small>Desmarcalo para pausarlo. No se borra.</small>
              </span>
            </label>
          )}
          <div className="fin-cashActions">
            <button type="button" className="fin-cashBtn light" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <button type="button" className="fin-cashBtn" disabled={saving} onClick={saveItem}>
              {saving ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
