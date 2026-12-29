import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HandCoins, X } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "../../../supabaseClient";
import { useAuth } from "../../../context/AuthContext";
import { fetchAllFinanceRows, money } from "../financeHelpers";

// Créditos de ventas (banco / financiera) que todavía no ingresaron a la caja.
// Son movimientos pendientes creados desde Ventas: no suman al saldo hasta
// que se marcan como cobrados acá o en Movimientos.
const CREDIT_SELECT = `
  id, entity_id, concept, amount, currency, due_date, movement_date,
  counterpart_name, original_amount,
  entity:finance_entities(id, name)
`;

const CLOSED_MODAL = {
  mode: null, // settle | date
  credit: null,
  entityId: "",
  amount: "",
  date: "",
  note: "",
  saving: false,
};

// Fecha de hoy según el reloj del usuario (no en UTC).
const todayString = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};

const formatDate = (value) => {
  if (!value) return "sin fecha";
  const [year, month, day] = String(value).slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
};

export default function SaleCreditsPanel({ dealershipId, entities = [], onChanged }) {
  const { user, profile } = useAuth();
  const [credits, setCredits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [modal, setModal] = useState(CLOSED_MODAL);
  // Seguro contra doble clic: el estado tarda un instante en actualizarse.
  const savingRef = useRef(false);

  const fetchCredits = useCallback(
    () =>
      fetchAllFinanceRows(
        () =>
          supabase
            .from("finance_movements")
            .select(CREDIT_SELECT)
            .eq("dealership_id", dealershipId)
            .eq("settlement_status", "pending")
            .eq("status", "pending")
            .eq("direction", "in")
            .eq("source_table", "ventas")
            .eq("counterpart_type", "financiera")
            .order("due_date", { ascending: true })
            .order("id", { ascending: true }),
        "Créditos por cobrar"
      ),
    [dealershipId]
  );

  const reload = useCallback(async () => {
    try {
      setCredits(await fetchCredits());
      setLoadError(false);
    } catch (error) {
      console.error("Error cargando créditos por cobrar:", error);
      setLoadError(true);
    }
  }, [fetchCredits]);

  useEffect(() => {
    if (!dealershipId) return undefined;
    let live = true;

    setCredits([]);
    setLoading(true);
    setLoadError(false);

    fetchCredits()
      .then((rows) => live && setCredits(rows))
      .catch((error) => {
        console.error("Error cargando créditos por cobrar:", error);
        if (live) setLoadError(true);
      })
      .finally(() => live && setLoading(false));

    return () => {
      live = false;
    };
  }, [dealershipId, fetchCredits]);

  const today = todayString();

  // Nunca se suman pesos con dólares.
  const totals = useMemo(
    () =>
      credits.reduce((acc, credit) => {
        acc[credit.currency] =
          (acc[credit.currency] || 0) + Number(credit.amount || 0);
        return acc;
      }, {}),
    [credits]
  );

  const openModal = (mode, credit) =>
    setModal({
      ...CLOSED_MODAL,
      mode,
      credit,
      entityId: credit.entity_id || "",
      amount: String(credit.amount ?? ""),
      date: mode === "settle" ? today : credit.due_date || today,
    });

  const closeModal = () => {
    if (!modal.saving) setModal(CLOSED_MODAL);
  };

  const patch = (changes) => setModal((prev) => ({ ...prev, ...changes }));

  const oldAmount = Number(modal.credit?.amount || 0);
  const newAmount = Number(modal.amount);
  const amountChanged = modal.mode === "settle" && newAmount !== oldAmount;

  const save = async (event) => {
    event.preventDefault();
    const { mode, credit } = modal;
    if (!credit || modal.saving || savingRef.current) return;

    if (!modal.date) {
      toast.warning("Seleccioná una fecha");
      return;
    }

    let changes = { due_date: modal.date };

    if (mode === "settle") {
      const entity = entities.find((item) => item.id === modal.entityId);

      if (!entity || entity.currency !== credit.currency) {
        toast.warning("Seleccioná la caja o cuenta donde ingresó el dinero");
        return;
      }
      if (!Number.isFinite(newAmount) || newAmount <= 0) {
        toast.warning("Ingresá el monto que realmente ingresó");
        return;
      }
      if (modal.date > today) {
        toast.warning("La fecha del cobro no puede ser futura");
        return;
      }

      changes = {
        entity_id: entity.id,
        amount: newAmount,
        status: "posted",
        settlement_status: "settled",
        affects_balance: true,
        settled_at: modal.date,
        movement_date: modal.date,
      };

      if (amountChanged) {
        Object.assign(changes, {
          original_amount: credit.original_amount ?? oldAmount,
          last_amount_before_edit: oldAmount,
          edited_at: new Date().toISOString(),
          edited_by: user?.id || null,
          edited_by_name: profile?.name || user?.email || "Usuario",
          edit_note:
            modal.note.trim() ||
            "El monto acreditado por la financiera fue distinto al estimado",
        });
      }
    }

    savingRef.current = true;
    patch({ saving: true });

    try {
      // Solo si sigue pendiente: evita cobrarlo dos veces desde otra pestaña.
      const { data, error } = await supabase
        .from("finance_movements")
        .update(changes)
        .eq("id", credit.id)
        .eq("dealership_id", dealershipId)
        .eq("settlement_status", "pending")
        .select("id");

      if (error) throw error;

      if (data?.length) {
        toast.success(
          mode === "settle"
            ? "Crédito cobrado: ya se sumó a la caja"
            : "Fecha estimada actualizada"
        );
      } else {
        toast.warning("Este crédito ya no está pendiente");
      }

      setModal(CLOSED_MODAL);
      reload();
      onChanged?.();
    } catch (error) {
      console.error("Error actualizando crédito:", error);
      toast.error(error.message || "No se pudo guardar el cambio");
      patch({ saving: false });
    } finally {
      savingRef.current = false;
    }
  };

  return (
    <div className="fin-panel">
      <div className="fin-sectionTitle">
        <div className="fin-sectionIcon">
          <HandCoins size={18} />
        </div>
        <div>
          <h3>Créditos por cobrar</h3>
          <p>
            Plata de ventas financiadas que todavía no entró. No está sumada en
            los saldos.
          </p>
        </div>
      </div>

      {credits.length > 0 && (
        <p className="fin-saleCreditsTotal">
          Total pendiente:{" "}
          {Object.entries(totals).map(([currency, total]) => (
            <strong key={currency}>{money(total, currency)} </strong>
          ))}
        </p>
      )}

      <div className="fin-cardList">
        {loading && <p className="fin-empty">Cargando créditos...</p>}

        {!loading && loadError && (
          <p className="fin-empty">
            No se pudieron cargar los créditos por cobrar.{" "}
            <button type="button" className="mini-btn" onClick={reload}>
              Reintentar
            </button>
          </p>
        )}

        {!loading && !loadError && credits.length === 0 && (
          <p className="fin-empty">No hay créditos pendientes de cobro.</p>
        )}

        {credits.map((credit) => {
          const late = credit.due_date && credit.due_date < today;

          return (
            <div
              key={credit.id}
              className={`fin-itemCard ${late ? "fin-saleCreditLate" : ""}`}
            >
              <div>
                <strong>{credit.counterpart_name || "Financiera"}</strong>
                <p>
                  {String(credit.concept || "").replace(
                    "Crédito / financiera por venta · ",
                    ""
                  )}{" "}
                  · {credit.entity?.name || "Sin cuenta"}
                </p>
                <p>
                  {late ? "Atrasado: se esperaba el " : "Ingreso estimado: "}
                  {formatDate(credit.due_date)}
                </p>
              </div>

              <div className="fin-saleCreditSide">
                <div className="fin-amount">
                  {money(credit.amount, credit.currency)}
                </div>
                <div className="fin-saleCreditActions">
                  <button
                    type="button"
                    className="mini-btn fin-btn-light"
                    onClick={() => openModal("date", credit)}
                  >
                    Cambiar fecha
                  </button>
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => openModal("settle", credit)}
                  >
                    Marcar cobrado
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {modal.credit && (
        <div className="fin-modalOverlay" onClick={closeModal}>
          <form
            className="fin-modal fin-settleMovementModal"
            onClick={(event) => event.stopPropagation()}
            onSubmit={save}
          >
            <div className="fin-modalHeader">
              <div>
                <h3>
                  {modal.mode === "settle"
                    ? "Confirmar cobro del crédito"
                    : "Cambiar fecha estimada"}
                </h3>
                <p>
                  {modal.credit.counterpart_name || "Financiera"} ·{" "}
                  {money(modal.credit.amount, modal.credit.currency)}
                </p>
              </div>
              <button
                type="button"
                className="fin-modalClose"
                onClick={closeModal}
                disabled={modal.saving}
                aria-label="Cerrar"
              >
                <X size={20} />
              </button>
            </div>

            <div className="fin-formGrid">
              {modal.mode === "settle" && (
                <>
                  <div className="fin-field full">
                    <label>Caja o cuenta donde ingresó</label>
                    <select
                      value={modal.entityId}
                      onChange={(event) => patch({ entityId: event.target.value })}
                      disabled={modal.saving}
                    >
                      <option value="">Seleccionar caja o cuenta</option>
                      {entities
                        .filter((item) => item.currency === modal.credit.currency)
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="fin-field full">
                    <label>Monto que realmente ingresó</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={modal.amount}
                      onWheel={(event) => event.currentTarget.blur()}
                      onChange={(event) => patch({ amount: event.target.value })}
                      disabled={modal.saving}
                    />
                  </div>

                  {amountChanged && (
                    <div className="fin-field full">
                      <label>¿Por qué cambió el monto? (opcional)</label>
                      <input
                        value={modal.note}
                        onChange={(event) => patch({ note: event.target.value })}
                        placeholder="Ej: la financiera descontó gastos"
                        disabled={modal.saving}
                      />
                    </div>
                  )}
                </>
              )}

              <div className="fin-field full">
                <label>
                  {modal.mode === "settle"
                    ? "Fecha real del cobro"
                    : "Nueva fecha estimada de ingreso"}
                </label>
                <input
                  type="date"
                  value={modal.date}
                  max={modal.mode === "settle" ? today : undefined}
                  onChange={(event) => patch({ date: event.target.value })}
                  disabled={modal.saving}
                />
              </div>
            </div>

            <div className="fin-modalActions">
              <button
                type="button"
                className="fin-btn-light"
                onClick={closeModal}
                disabled={modal.saving}
              >
                Cancelar
              </button>
              <button type="submit" disabled={modal.saving}>
                {modal.saving
                  ? "Guardando..."
                  : modal.mode === "settle"
                    ? "Confirmar cobro"
                    : "Guardar fecha"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
