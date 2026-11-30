import { useState } from "react";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { formatQuantity } from "../../stock/compartido/stockNumber";
import { ESTADOS_ORDEN, ordenActiva, pedidoPorMadre } from "./etapas";
import "./stages.css";

const PRIORIDAD = { en_proceso: 0, pendiente: 1, terminada: 2, cancelada: 3 };

/* Avance por etapas de una orden: resumen arriba y filas compactas, lo pendiente primero. */
export default function JobStages({ stages, jobs, items, opened, onToggle }) {
  const [search, setSearch] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  const itemById = new Map(items.map((item) => [item.id, item]));
  const numberOf = new Map(jobs.map((job) => [job.id, job.number]));
  const live = stages.filter((job) => job.status !== "cancelada");
  const done = live.filter((job) => job.status === "terminada").length;
  const cancelled = stages.length - live.length;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = stages
    .filter((job) => {
      if (onlyPending && !ordenActiva(job)) return false;
      const item = itemById.get(job.product_id);
      const text = `of ${job.number} ${item?.code ?? ""} ${item?.name ?? ""}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => PRIORIDAD[a.status] - PRIORIDAD[b.status]
      // Los niveles más profundos van primero: se necesitan antes.
      || b.level - a.level || a.number - b.number);
  const pager = usePagedList(rows, { pageSize: 10, resetKey: `${search}|${onlyPending}` });

  return (
    <details className="job-stages" open={stages.length <= 6 || undefined}>
      <summary>
        <span>
          Etapas: <strong>{done} de {live.length}</strong> terminadas
          {cancelled > 0 && ` · ${cancelled} cancelada(s)`}
        </span>
        <progress max={live.length || 1} value={done} aria-label="Avance de etapas" />
      </summary>
      {stages.length > 10 && (
        <div className="job-stages-tools">
          <label>
            Buscar etapa
            <input type="search" value={search} placeholder="Número, nombre o código"
              onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="job-stages-check">
            <input type="checkbox" checked={onlyPending}
              onChange={(event) => setOnlyPending(event.target.checked)} />
            Solo sin terminar
          </label>
        </div>
      )}
      <ul>
        {pager.visible.map((job) => {
          const item = itemById.get(job.product_id);
          const unit = item?.units?.symbol ?? "";
          const required = pedidoPorMadre(job, jobs);
          const missing = job.status === "terminada" && required != null
            ? required - Number(job.actual_quantity ?? 0)
            : 0;
          return (
            <li key={job.id}>
              <div className="job-stages-name">
                <strong>OF {job.number} · {item?.name ?? "Semielaborado"}</strong>
                <small>
                  {job.status === "terminada"
                    ? `Obtenido ${formatQuantity(job.actual_quantity)} ${unit}`
                    : `A fabricar ${formatQuantity(job.planned_quantity)} ${unit}`}
                  {` · para OF ${numberOf.get(job.parent_id) ?? job.parent_number ?? "—"}`}
                  {missing > 0.000001 && (
                    <span className="job-stages-missing">
                      {` · faltan ${formatQuantity(missing.toFixed(6))} ${unit}`}
                    </span>
                  )}
                </small>
              </div>
              <span className={`production-badge ${job.status}`}>{ESTADOS_ORDEN[job.status]}</span>
              <button type="button" className="button outline" aria-expanded={opened.has(job.id)}
                onClick={() => onToggle(job.id)}>
                {opened.has(job.id) ? "Ocultar" : "Ver orden"}
              </button>
            </li>
          );
        })}
      </ul>
      {!rows.length && <p className="production-muted">Ninguna etapa coincide.</p>}
      <ListPager pager={pager} noun={["etapa", "etapas"]} sizes={[10, 25, 50]} />
    </details>
  );
}
