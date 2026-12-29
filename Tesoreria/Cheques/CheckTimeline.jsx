import { useEffect, useState } from "react";
import { supabase } from "../../../supabaseClient";
import { getCheckStatusLabel } from "../financeHelpers";
import { datesTimeline, describeEvent, formatDateAR, formatDateTimeAR } from "./checkUtils";

/**
 * Recorrido de un cheque como línea de tiempo.
 * - Desde que se aplicó la 038 la base guarda cada cosa que le pasa (quién, cuándo, qué).
 * - Para cheques anteriores no hay recorrido guardado: se muestran las fechas del cheque y se dice.
 */
export default function CheckTimeline({ check, dealershipId, refreshKey = 0 }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!check?.id || !dealershipId) return undefined;
    let alive = true;
    setEvents(null);
    setError("");
    supabase
      .from("finance_check_events")
      .select("id,event_type,from_status,to_status,detail,created_by_name,created_at")
      .eq("dealership_id", dealershipId)
      .eq("check_id", check.id)
      .order("created_at", { ascending: true })
      .limit(200)
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err) setError(err.message || "No se pudo cargar el recorrido");
        else setEvents(data || []);
      });
    return () => {
      alive = false;
    };
  }, [check?.id, dealershipId, refreshKey]);

  if (error) return <p className="fin-chkTimelineNote">{error}</p>;
  if (events === null) return <p className="fin-chkTimelineNote">Cargando recorrido...</p>;

  const hasCreated = events.some((e) => e.event_type === "created");
  const items = [];

  if (!hasCreated) {
    datesTimeline(check).forEach((it) =>
      items.push({
        key: `d-${it.title}-${it.date}`,
        ...it,
        who: null,
        when: it.date ? formatDateAR(it.date) : "sin fecha",
      }),
    );
  }
  events.forEach((ev) => {
    const d = describeEvent(ev, getCheckStatusLabel, check.currency);
    items.push({ key: ev.id, ...d, who: ev.created_by_name, when: formatDateTimeAR(ev.created_at) });
  });

  const firstEvent = events[0]?.created_at ? formatDateAR(events[0].created_at.slice(0, 10)) : null;

  return (
    <div className="fin-chkTimeline">
      {!hasCreated && (
        <p className="fin-chkTimelineNote">
          Este cheque es anterior al recorrido automático{firstEvent ? ` (empezó a guardarse el ${firstEvent})` : ""}.
          Lo que ves antes sale de las fechas cargadas en el cheque, no de un registro de quién hizo qué.
        </p>
      )}
      {items.length === 0 ? (
        <p className="fin-chkTimelineNote">Todavía no hay nada para mostrar.</p>
      ) : (
        <ol className="fin-chkTimelineList">
          {items.map((it) => (
            <li key={it.key} className={`fin-chkStep ${it.tone}`}>
              <span className="fin-chkDot" aria-hidden="true" />
              <div className="fin-chkStepBody">
                <strong>{it.title}</strong>
                <small>
                  {it.when}
                  {it.who ? ` · ${it.who}` : ""}
                </small>
                {it.lines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
