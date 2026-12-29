import { useCallback, useEffect, useRef, useState } from "react";
import { FileDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../../supabaseClient";
import { fetchAllFinanceRows, money } from "../financeHelpers";
import { formatDate } from "./cashClosingUtils";
import { Modal, ResultBanner, resultOf } from "./closingUi";
import { fetchClosingChanges } from "./closingChanges";
import { STATUS_LABELS, downloadClosingPdf } from "./closingPdf";

/*
 * Historial de cierres: filtros, marca "cambió después del cierre", PDF y anulación.
 * La anulación pasa por finance_annul_cash_closing_v1 (036): nunca borra y, si hubo ajuste, carga el contrario.
 */

const dateTime = (value) =>
  value ? new Date(value).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" }) : "-";

export default function ClosingHistory({ dealershipId, dealershipName, onChanged }) {
  const [closings, setClosings] = useState([]);
  const [checks, setChecks] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filters, setFilters] = useState({ entityId: "", from: "", to: "", status: "" });
  const [detail, setDetail] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    if (!dealershipId) return;
    try {
      const [rows, checkRes] = await Promise.all([
        fetchAllFinanceRows(
          () =>
            supabase
              .from("finance_cash_closings")
              .select("*, entity:finance_entities(name)")
              .eq("dealership_id", dealershipId)
              .order("period_from", { ascending: false })
              .order("created_at", { ascending: false })
              .order("id"),
          "Cierres"
        ),
        supabase.rpc("finance_cash_closings_check_v1", { p_dealership_id: dealershipId }),
      ]);
      if (checkRes.error) throw checkRes.error;
      setClosings(rows);
      setChecks(Object.fromEntries((checkRes.data || []).map((row) => [row.closing_id, row])));
      setLoadError("");
    } catch (error) {
      setLoadError(error.message || "No se pudo cargar el historial");
    } finally {
      setLoading(false);
    }
  }, [dealershipId]);

  useEffect(() => {
    load();
  }, [load]);

  const isChanged = (closing) => Boolean(checks[closing.id]?.changed);

  // Solo se puede anular el último cierre vigente de cada caja (la base lo exige igual).
  const canAnnul = (closing) =>
    closing.status !== "annulled" &&
    !closings.some(
      (row) => row.entity_id === closing.entity_id && row.status !== "annulled" && row.id !== closing.id && row.period_from > closing.period_from
    );

  const openDetail = async (closing) => {
    setDetail({ closing, changes: null, annul: false, reason: "" });
    if (!isChanged(closing)) return;
    try {
      const changes = await fetchClosingChanges(dealershipId, closing);
      setDetail((current) => (current?.closing.id === closing.id ? { ...current, changes } : current));
    } catch (error) {
      toast.error(error.message || "No se pudo cargar lo que cambió");
      setDetail((current) => (current?.closing.id === closing.id ? { ...current, changes: [] } : current));
    }
  };

  const pdf = async (closing) => {
    try {
      await downloadClosingPdf({ closing, dealershipName });
    } catch (error) {
      console.error("Error generando PDF:", error);
      toast.error("No se pudo generar el PDF");
    }
  };

  const annul = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const { error } = await supabase.rpc("finance_annul_cash_closing_v1", {
        p_closing_id: detail.closing.id,
        p_reason: detail.reason,
      });
      if (error) throw error;
      toast.success("Cierre anulado");
      setDetail(null);
      await Promise.all([load(), onChanged()]);
    } catch (error) {
      toast.error(error.message || "No se pudo anular");
      await load();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const entityOptions = [...new Map(closings.map((row) => [row.entity_id, row.entity?.name || "-"])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1], "es")
  );

  const visible = closings.filter((row) => {
    if (filters.entityId && row.entity_id !== filters.entityId) return false;
    if (filters.status === "changed" && !isChanged(row)) return false;
    if (filters.status && filters.status !== "changed" && row.status !== filters.status) return false;
    if (filters.from && row.period_to && row.period_to < filters.from) return false;
    if (filters.to && row.period_from > filters.to) return false;
    return true;
  });

  const closing = detail?.closing;
  const check = closing ? checks[closing.id] : null;
  const annulled = closing?.status === "annulled";
  const hasFigures = closing && closing.difference !== null;

  if (loading) return <p className="fin-empty">Cargando…</p>;
  if (loadError) return <p className="fin-empty">{loadError}</p>;

  return (
    <>
      <div className="fin-cashFilters">
        <div className="fin-field">
          <label>Caja</label>
          <select value={filters.entityId} onChange={(e) => setFilters({ ...filters, entityId: e.target.value })}>
            <option value="">Todas</option>
            {entityOptions.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </div>
        <div className="fin-field">
          <label>Estado</label>
          <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">Todos</option>
            <option value="closed">Cerrados</option>
            <option value="open">Abiertos</option>
            <option value="annulled">Anulados</option>
            <option value="changed">Cambiaron después</option>
          </select>
        </div>
        <div className="fin-field">
          <label>Desde</label>
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        </div>
        <div className="fin-field">
          <label>Hasta</label>
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </div>
      </div>

      {visible.length === 0 && (
        <p className="fin-empty">{closings.length === 0 ? "Todavía no hay cierres." : "No hay cierres con esos filtros."}</p>
      )}

      <div className="fin-cashList">
        {visible.map((row) => (
          <article className={`fin-cashCard ${isChanged(row) ? "changed" : ""} ${row.status === "annulled" ? "annulled" : ""}`} key={row.id}>
            <div className="fin-cashCardTop">
              <div>
                <strong>{row.entity?.name || "-"}</strong>
                <small>
                  {row.period_to ? `${formatDate(row.period_from)} al ${formatDate(row.period_to)}` : `Desde el ${formatDate(row.period_from)}`}
                </small>
              </div>
              <span className={`fin-cashTag ${row.status === "open" ? "open" : ""}`}>{STATUS_LABELS[row.status]}</span>
            </div>
            {row.difference !== null ? (
              <>
                <p>Cerró {row.closed_by_name || "-"} · {dateTime(row.closed_at)}</p>
                <p>
                  Había {money(row.counted_balance, row.currency)} ·{" "}
                  <span className={`fin-cashInline ${resultOf(row.difference, row.currency).tone}`}>
                    {resultOf(row.difference, row.currency).title}
                    {Number(row.difference) !== 0 && ` ${resultOf(row.difference, row.currency).amount}`}
                  </span>
                </p>
              </>
            ) : (
              <p>Abrió {row.opened_by_name || "-"} · {dateTime(row.opened_at)}</p>
            )}
            {isChanged(row) && <p className="fin-cashWarn">Cambió después del cierre</p>}
            <button type="button" className="fin-cashBtn light" onClick={() => openDetail(row)}>Ver detalle</button>
          </article>
        ))}
      </div>

      {detail && (
        <Modal
          title={closing.entity?.name || "Cierre"}
          subtitle={`${STATUS_LABELS[closing.status]} · ${
            closing.period_to ? `${formatDate(closing.period_from)} al ${formatDate(closing.period_to)}` : `desde el ${formatDate(closing.period_from)}`
          }`}
          onClose={() => !saving && setDetail(null)}
        >
          {annulled && (
            <p className="fin-cashWarn">
              Anulado el {dateTime(closing.annulled_at)} por {closing.annulled_by_name || "-"}. Motivo: {closing.annul_reason}
              {closing.annul_movement_id ? " Se cargó el movimiento contrario a la corrección de saldo." : ""}
            </p>
          )}

          {hasFigures && (
            <>
              <ResultBanner difference={closing.difference} currency={closing.currency} />
              <dl className="fin-cashDetail">
                <div><dt>Al empezar había</dt><dd>{money(closing.start_balance, closing.currency)}</dd></div>
                <div><dt>Entró</dt><dd>{money(closing.total_in, closing.currency)}</dd></div>
                <div><dt>Salió</dt><dd>{money(closing.total_out, closing.currency)}</dd></div>
                <div><dt>Debería haber</dt><dd>{money(closing.expected_balance, closing.currency)}</dd></div>
                <div><dt>Se contó</dt><dd>{money(closing.counted_balance, closing.currency)}</dd></div>
                {Number(closing.difference) !== 0 && <div><dt>Se corrigió el saldo</dt><dd>{closing.adjusted ? "Sí" : "No"}</dd></div>}
              </dl>
              {closing.difference_reason && <p className="fin-cashNote">Motivo: {closing.difference_reason}</p>}
            </>
          )}
          {closing.notes && <p className="fin-cashNote">Nota: {closing.notes}</p>}
          <p className="fin-cashNote">
            Abrió {closing.opened_by_name || "-"} ({dateTime(closing.opened_at)})
            {closing.closed_at ? ` · Cerró ${closing.closed_by_name || "-"} (${dateTime(closing.closed_at)})` : ""}
          </p>

          {isChanged(closing) && (
            <div className="fin-cashChanges">
              <p className="fin-cashWarn">
                Cambió después del cierre.{" "}
                {Number(check.change_amount) !== 0
                  ? `Al cerrar quedaban ${money(check.balance_after, closing.currency)} y hoy, a esa misma fecha, hay ${money(check.balance_now, closing.currency)}.`
                  : "El saldo quedó igual, pero hay movimientos tocados."}
              </p>
              {detail.changes === null && <p className="fin-cashNote">Buscando los movimientos…</p>}
              {detail.changes?.length === 0 && <p className="fin-cashNote">No se pudo identificar qué movimiento cambió.</p>}
              {detail.changes?.map((change) => (
                <div className="fin-cashChange" key={change.id}>
                  <div>
                    <strong>{change.concept}</strong>
                    <small>
                      Del {formatDate(change.date)}{change.pending ? " · pendiente, no suma" : ""}
                    </small>
                    <small>{change.what} · {dateTime(change.when)}</small>
                  </div>
                  <span className={`fin-cashInline ${change.direction === "in" ? "ok" : "short"}`}>
                    {change.direction === "in" ? "+" : "−"}{money(change.amount, closing.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {closing.status !== "open" && (
            <button type="button" className="fin-cashBtn" onClick={() => pdf(closing)}>
              <FileDown size={16} /> PDF para imprimir y firmar
            </button>
          )}

          {!annulled && !canAnnul(closing) && (
            <small className="fin-helpText">Para anular este cierre, primero anulá los posteriores de esta caja.</small>
          )}
          {canAnnul(closing) && !detail.annul && (
            <button type="button" className="fin-cashBtn light" onClick={() => setDetail({ ...detail, annul: true })}>
              Anular
            </button>
          )}
          {canAnnul(closing) && detail.annul && (
            <>
              <p className="fin-cashNote">
                No se borra: queda en el historial como anulado.
                {closing.adjustment_movement_id
                  ? " Como se había corregido el saldo, se carga el movimiento contrario."
                  : " El saldo no cambia."}
              </p>
              <div className="fin-field">
                <label>¿Por qué lo anulás? (obligatorio)</label>
                <textarea value={detail.reason} maxLength={2000} onChange={(e) => setDetail({ ...detail, reason: e.target.value })} />
                <small className="fin-helpText">Al menos 8 letras.</small>
              </div>
              <div className="fin-cashActions">
                <button type="button" className="fin-cashBtn light" onClick={() => setDetail({ ...detail, annul: false })} disabled={saving}>
                  No anular
                </button>
                <button type="button" className="fin-cashBtn danger" onClick={annul} disabled={saving || detail.reason.trim().length < 8}>
                  {saving ? "Anulando…" : "Confirmar anulación"}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
