import { useCallback, useEffect, useRef, useState } from "react";
import { Settings2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { useDealership } from "../../../context/DealershipContext";
import { fetchAllFinanceRows, formatEntityType, money } from "../financeHelpers";
import ClosingHistory from "./ClosingHistory";
import { Modal, ResultBanner, resultOf } from "./closingUi";
import CashCount, { countDetail, countedValue, initialCount } from "./CashCount";
import {
  FREQUENCY_LABELS,
  WEEKDAYS,
  addDays,
  argentinaToday,
  closingDateFor,
  describeSetting,
  effectiveSetting,
  formatDate,
  proposedFrom,
  proposedTo,
} from "./cashClosingUtils";
import "./FinanceCashClosings.css";

/*
 * Cierre de caja (arqueo). La pantalla solo LEE finance_cash_settings y finance_cash_closings.
 * Toda escritura pasa por las funciones de la migración 036 (abrir, cerrar, guardar frecuencia) y lo que
 * dice el sistema y la diferencia los calcula la base (036c, vista previa). Acá solo se suman los billetes.
 */

const CLOSING_SELECT =
  "id, entity_id, currency, period_from, period_to, status, difference, adjusted, closed_by_name, opened_by_name";

export default function FinanceCashClosings() {
  const { dealershipId, dealership } = useDealership();
  const [view, setView] = useState("boxes");
  const [entities, setEntities] = useState([]);
  const [closings, setClosings] = useState([]);
  const [settings, setSettings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [openForm, setOpenForm] = useState(null);
  const [closeForm, setCloseForm] = useState(null);
  const [config, setConfig] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const today = argentinaToday();

  const load = useCallback(async () => {
    if (!dealershipId) return;
    try {
      const [entitiesRows, closingRows, settingRows] = await Promise.all([
        fetchAllFinanceRows(
          () =>
            supabase
              .from("finance_entities")
              .select("id, name, currency, entity_type, is_active")
              .eq("dealership_id", dealershipId)
              .eq("is_active", true)
              .order("name")
              .order("id"),
          "Cajas"
        ),
        fetchAllFinanceRows(
          () =>
            supabase
              .from("finance_cash_closings")
              .select(CLOSING_SELECT)
              .eq("dealership_id", dealershipId)
              .neq("status", "annulled")
              .order("period_from", { ascending: false })
              .order("id"),
          "Cierres"
        ),
        fetchAllFinanceRows(
          () =>
            supabase
              .from("finance_cash_settings")
              .select("id, entity_id, frequency, weekday, month_day")
              .eq("dealership_id", dealershipId)
              .order("id"),
          "Frecuencias"
        ),
      ]);
      setEntities(entitiesRows);
      setClosings(closingRows);
      setSettings(settingRows);
      setLoadError("");
    } catch (error) {
      setLoadError(error.message || "No se pudo cargar el cierre de caja");
    } finally {
      setLoading(false);
    }
  }, [dealershipId]);

  useEffect(() => {
    load();
  }, [load]);

  // Una sola operación a la vez (doble clic). La base además se protege sola.
  const run = async (action) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await action();
    } catch (error) {
      toast.error(error.message || "No se pudo completar la operación");
      await load();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const rpc = async (name, params) => {
    const { data, error } = await supabase.rpc(name, params);
    if (error) throw error;
    return data;
  };

  // ---------------------------------------------------------------- abrir
  const startOpen = (entity, lastTo) => {
    const setting = effectiveSetting(settings, entity.id);
    setOpenForm({
      entity,
      lastTo,
      from: proposedFrom(setting, lastTo, today),
      count: initialCount(dealershipId, entity),
      notes: "",
      result: null,
    });
  };

  const submitOpen = () =>
    run(async () => {
      const counted = countedValue(openForm.count);
      const data = await rpc("finance_open_cash_closing_v1", {
        p_entity_id: openForm.entity.id,
        p_period_from: openForm.from,
        p_counted: counted,
        p_count_detail: counted === null ? null : countDetail(openForm.count),
        p_notes: openForm.notes,
      });
      toast.success("Caja abierta");
      await load();
      if (counted === null) setOpenForm(null);
      else setOpenForm((form) => ({ ...form, result: data }));
    });

  // ---------------------------------------------------------------- cerrar
  const startClose = (entity, closing) => {
    const setting = effectiveSetting(settings, entity.id);
    setCloseForm({
      entity,
      closing,
      due: closingDateFor(setting, closing.period_from),
      to: proposedTo(setting, closing.period_from, today),
      count: initialCount(dealershipId, entity),
      reason: "",
      adjust: true,
      notes: "",
      preview: null,
      result: null,
    });
  };

  const fetchPreview = () =>
    rpc("finance_preview_cash_closing_v1", {
      p_closing_id: closeForm.closing.id,
      p_period_to: closeForm.to,
      p_counted: countedValue(closeForm.count),
    });

  const showPreview = () => {
    if (countedValue(closeForm.count) === null) {
      toast.error("Cargá lo que contaste (si no hay nada, poné 0)");
      return;
    }
    run(async () => {
      const preview = await fetchPreview();
      setCloseForm((form) => ({ ...form, preview }));
    });
  };

  const submitClose = () =>
    run(async () => {
      // Si alguien cargó un movimiento mientras se miraba el resultado, se muestra el nuevo antes de confirmar.
      const fresh = await fetchPreview();
      if (Number(fresh.expected_balance) !== Number(closeForm.preview.expected_balance)) {
        setCloseForm((form) => ({ ...form, preview: fresh }));
        toast.warning("Cambió un movimiento de la caja. Revisá el resultado y volvé a confirmar.");
        return;
      }
      const data = await rpc("finance_close_cash_closing_v1", {
        p_closing_id: closeForm.closing.id,
        p_period_to: closeForm.to,
        p_counted: countedValue(closeForm.count),
        p_count_detail: countDetail(closeForm.count),
        p_reason: Number(fresh.difference) === 0 ? "" : closeForm.reason,
        p_adjust: closeForm.adjust,
        p_notes: closeForm.notes,
      });
      toast.success("Caja cerrada");
      setCloseForm((form) => ({ ...form, result: data }));
      await load();
    });

  // ---------------------------------------------------------------- frecuencia
  const configFor = (entityId) => {
    const saved = settings.find((row) => (row.entity_id || "") === entityId);
    return {
      entityId,
      frequency: saved?.frequency || (entityId ? "general" : "daily"),
      weekday: saved?.weekday || 5,
      monthDay: saved?.month_day || 31,
    };
  };

  const submitConfig = () =>
    run(async () => {
      await rpc("finance_save_cash_settings_v1", {
        p_dealership_id: dealershipId,
        p_entity_id: config.entityId || null,
        p_frequency: config.frequency,
        p_weekday: config.frequency === "weekly" ? Number(config.weekday) : null,
        p_month_day: config.frequency === "monthly" ? Number(config.monthDay) : null,
      });
      toast.success("Frecuencia guardada");
      setConfig(null);
      await load();
    });

  // ---------------------------------------------------------------- pantalla
  const general = settings.find((row) => !row.entity_id) || null;
  const closeResult = closeForm?.result || closeForm?.preview;
  const hasDifference = closeResult && Number(closeResult.difference) !== 0;

  return (
    <section className="fin-panel fin-cash">
      <div className="fin-cashHeader">
        <div>
          <h3>Cierre de caja</h3>
          <p>Contá la plata de cada caja o banco y compará con lo que dice el sistema.</p>
        </div>
        <button type="button" className="fin-cashBtn light" onClick={() => setConfig(configFor(""))} disabled={loading || !!loadError}>
          <Settings2 size={16} /> Cada cuánto se cierra
        </button>
      </div>

      <div className="fin-cashSwitch fin-cashViews">
        <button type="button" className={view === "boxes" ? "active" : ""} onClick={() => setView("boxes")}>Cajas</button>
        <button type="button" className={view === "history" ? "active" : ""} onClick={() => setView("history")}>Historial</button>
      </div>

      {view === "history" && (
        <ClosingHistory dealershipId={dealershipId} dealershipName={dealership?.name} onChanged={load} />
      )}

      {view === "boxes" && (
        <>
      {loading && <p className="fin-empty">Cargando…</p>}
      {loadError && <p className="fin-empty">{loadError}</p>}
      {!loading && !loadError && entities.length === 0 && (
        <p className="fin-empty">Todavía no hay cajas ni cuentas activas. Se crean en “Cajas y bancos”.</p>
      )}

      <div className="fin-cashList">
        {!loadError &&
          entities.map((entity) => {
            const own = closings.filter((row) => row.entity_id === entity.id);
            const open = own.find((row) => row.status === "open");
            const last = own.find((row) => row.status === "closed");
            const setting = effectiveSetting(settings, entity.id);
            const notYet = open && open.period_from > today;
            return (
              <article className={`fin-cashCard ${open ? "open" : ""}`} key={entity.id}>
                <div className="fin-cashCardTop">
                  <div>
                    <strong>{entity.name}</strong>
                    <small>
                      {formatEntityType(entity.entity_type)} · {entity.currency === "USD" ? "Dólares" : "Pesos"} · {describeSetting(setting)}
                    </small>
                  </div>
                  <span className={`fin-cashTag ${open ? "open" : ""}`}>{open ? "Abierta" : "Sin abrir"}</span>
                </div>
                {open && <p>Período abierto desde el {formatDate(open.period_from)}{open.opened_by_name ? ` · ${open.opened_by_name}` : ""}.</p>}
                {last && (
                  <p>
                    Último cierre: {formatDate(last.period_to)} ·{" "}
                    <span className={`fin-cashInline ${resultOf(last.difference, last.currency).tone}`}>
                      {resultOf(last.difference, last.currency).title}
                      {Number(last.difference) !== 0 && ` ${resultOf(last.difference, last.currency).amount}`}
                    </span>
                  </p>
                )}
                {notYet && <p>Se va a poder cerrar a partir del {formatDate(open.period_from)}.</p>}
                <button
                  type="button"
                  className="fin-cashBtn"
                  disabled={notYet}
                  onClick={() => (open ? startClose(entity, open) : startOpen(entity, last?.period_to || null))}
                >
                  {open ? "Contar y cerrar" : "Abrir"}
                </button>
              </article>
            );
          })}
      </div>
        </>
      )}

      {openForm && (
        <Modal title={`Abrir ${openForm.entity.name}`} onClose={() => setOpenForm(null)}>
          {openForm.result ? (
            <>
              <p className="fin-cashNote">Caja abierta. Al empezar, comparado con el sistema:</p>
              <ResultBanner difference={openForm.result.opening_difference} currency={openForm.entity.currency} />
              <p className="fin-cashNote">
                El sistema decía {money(openForm.result.opening_system_balance, openForm.entity.currency)}. Abrir no corrige el saldo; la
                diferencia se resuelve al cerrar.
              </p>
              <button type="button" className="fin-cashBtn" onClick={() => setOpenForm(null)}>Listo</button>
            </>
          ) : (
            <>
              <div className="fin-field">
                <label>¿Desde qué día arranca este período?</label>
                <input
                  type="date"
                  value={openForm.from}
                  min={openForm.lastTo ? addDays(openForm.lastTo, 1) : undefined}
                  max={addDays(today, 1)}
                  onChange={(e) => setOpenForm({ ...openForm, from: e.target.value })}
                />
              </div>
              <p className="fin-cashNote">Contar al abrir es opcional. Si no querés contar, dejá las cantidades vacías.</p>
              <CashCount dealershipId={dealershipId} entity={openForm.entity} count={openForm.count} onChange={(count) => setOpenForm({ ...openForm, count })} />
              <div className="fin-field">
                <label>Nota (opcional)</label>
                <textarea value={openForm.notes} maxLength={2000} onChange={(e) => setOpenForm({ ...openForm, notes: e.target.value })} />
              </div>
              <button type="button" className="fin-cashBtn" onClick={submitOpen} disabled={saving || !openForm.from}>
                {saving ? "Abriendo…" : "Abrir caja"}
              </button>
            </>
          )}
        </Modal>
      )}

      {closeForm && (
        <Modal
          title={`Cerrar ${closeForm.entity.name}`}
          subtitle={`Desde el ${formatDate(closeForm.closing.period_from)}${closeResult ? ` al ${formatDate(closeForm.to)}` : ""}`}
          onClose={() => setCloseForm(null)}
        >
          {!closeResult && (
            <>
              <div className="fin-field">
                <label>¿Hasta qué día cerrás?</label>
                <input
                  type="date"
                  value={closeForm.to}
                  min={closeForm.closing.period_from}
                  max={today}
                  onChange={(e) => setCloseForm({ ...closeForm, to: e.target.value })}
                />
                {closeForm.due && closeForm.due > today && (
                  <small className="fin-helpText">Según la frecuencia, este período cierra el {formatDate(closeForm.due)}.</small>
                )}
              </div>
              <CashCount dealershipId={dealershipId} entity={closeForm.entity} count={closeForm.count} onChange={(count) => setCloseForm({ ...closeForm, count })} />
              <button type="button" className="fin-cashBtn" onClick={showPreview} disabled={saving || !closeForm.to}>
                {saving ? "Calculando…" : "Ver resultado"}
              </button>
              <small className="fin-helpText">Todavía no se cierra nada.</small>
            </>
          )}

          {closeResult && (
            <>
              <ResultBanner difference={closeResult.difference} currency={closeForm.entity.currency} />
              <dl className="fin-cashDetail">
                <div><dt>Al empezar había</dt><dd>{money(closeResult.start_balance, closeForm.entity.currency)}</dd></div>
                <div><dt>Entró</dt><dd>{money(closeResult.total_in, closeForm.entity.currency)}</dd></div>
                <div><dt>Salió</dt><dd>{money(closeResult.total_out, closeForm.entity.currency)}</dd></div>
                <div><dt>Debería haber</dt><dd>{money(closeResult.expected_balance, closeForm.entity.currency)}</dd></div>
                <div><dt>Contaste</dt><dd>{money(closeResult.counted_balance, closeForm.entity.currency)}</dd></div>
              </dl>
            </>
          )}

          {closeForm.preview && !closeForm.result && (
            <>
              {Number(closeForm.preview.later_net) !== 0 && (
                <p className="fin-cashWarn">
                  Ojo: después del {formatDate(closeForm.to)} hay movimientos por {money(closeForm.preview.later_net, closeForm.entity.currency)} (neto).
                  Si contaste hoy, esa plata ya está incluida en lo que contaste.
                </p>
              )}
              {hasDifference && (
                <>
                  <div className="fin-field">
                    <label>¿Por qué hay diferencia? (obligatorio)</label>
                    <textarea value={closeForm.reason} maxLength={2000} onChange={(e) => setCloseForm({ ...closeForm, reason: e.target.value })} />
                    <small className="fin-helpText">Al menos 8 letras.</small>
                  </div>
                  <label className="fin-cashCheck">
                    <input type="checkbox" checked={closeForm.adjust} onChange={(e) => setCloseForm({ ...closeForm, adjust: e.target.checked })} />
                    <span>
                      <strong>Corregir el saldo</strong>
                      <small>Carga un movimiento por la diferencia para que el sistema quede igual a lo que contaste.</small>
                    </span>
                  </label>
                </>
              )}
              <div className="fin-field">
                <label>Nota (opcional)</label>
                <textarea value={closeForm.notes} maxLength={2000} onChange={(e) => setCloseForm({ ...closeForm, notes: e.target.value })} />
              </div>
              <div className="fin-cashActions">
                <button type="button" className="fin-cashBtn light" onClick={() => setCloseForm({ ...closeForm, preview: null })} disabled={saving}>
                  Volver a contar
                </button>
                <button
                  type="button"
                  className="fin-cashBtn"
                  onClick={submitClose}
                  disabled={saving || (hasDifference && closeForm.reason.trim().length < 8)}
                >
                  {saving ? "Cerrando…" : "Confirmar cierre"}
                </button>
              </div>
            </>
          )}

          {closeForm.result && (
            <>
              <p className="fin-cashNote">
                Cierre guardado.
                {closeForm.result.adjustment_movement_id
                  ? ` Se corrigió el saldo: ahora es ${money(closeForm.result.balance_after, closeForm.entity.currency)} al ${formatDate(closeForm.to)}.`
                  : hasDifference
                    ? " El saldo del sistema no se tocó."
                    : ""}
              </p>
              <button type="button" className="fin-cashBtn" onClick={() => setCloseForm(null)}>Listo</button>
            </>
          )}
        </Modal>
      )}

      {config && (
        <Modal title="Cada cuánto se cierra" subtitle="Sirve para proponerte las fechas. Siempre las podés cambiar." onClose={() => setConfig(null)}>
          <div className="fin-field">
            <label>¿Para qué caja?</label>
            <select value={config.entityId} onChange={(e) => setConfig(configFor(e.target.value))}>
              <option value="">General (todas las que no tengan una propia)</option>
              {entities.map((entity) => (
                <option key={entity.id} value={entity.id}>{entity.name} ({entity.currency})</option>
              ))}
            </select>
          </div>
          <div className="fin-field">
            <label>Frecuencia</label>
            <select value={config.frequency} onChange={(e) => setConfig({ ...config, frequency: e.target.value })}>
              {config.entityId && <option value="general">Usar la general: {describeSetting(general)}</option>}
              {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          {config.frequency === "weekly" && (
            <div className="fin-field">
              <label>¿Qué día se cierra?</label>
              <select value={config.weekday} onChange={(e) => setConfig({ ...config, weekday: e.target.value })}>
                {WEEKDAYS.map((name, index) => (
                  <option key={name} value={index + 1}>{name}</option>
                ))}
              </select>
            </div>
          )}
          {config.frequency === "monthly" && (
            <div className="fin-field">
              <label>¿Qué día del mes se cierra?</label>
              <select value={config.monthDay} onChange={(e) => setConfig({ ...config, monthDay: e.target.value })}>
                {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
                  <option key={day} value={day}>{day === 31 ? "31 (último día del mes)" : day}</option>
                ))}
              </select>
            </div>
          )}
          <button type="button" className="fin-cashBtn" onClick={submitConfig} disabled={saving}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </Modal>
      )}
    </section>
  );
}
