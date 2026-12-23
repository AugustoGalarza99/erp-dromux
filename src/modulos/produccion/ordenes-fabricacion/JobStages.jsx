import { useState } from "react";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import Avance from "../../../compartido/componentes/Avance";
import Boton from "../../../compartido/componentes/Boton";
import Insignia from "../../../compartido/componentes/Insignia";
import { cantidad } from "../../../compartido/utilidades/formato";
import { ordenActiva, pedidoPorMadre } from "./etapas";
import { nombrePaso } from "./situacionOrden";
import { unidadDeCarga } from "../compartido/unidadCarga";

const PRIORIDAD = { en_proceso: 0, pendiente: 1, terminada: 2, cancelada: 3 };
const TONO = { en_proceso: "atencion", terminada: "bien", cancelada: "urgente" };

/* Etapas de una orden en orden de fabricación: resumen y filas compactas, lo pendiente primero. */
export default function JobStages({ stages, jobs, items, onVer }) {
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
    <section className="orden-bloque" aria-label="Etapas">
      <h3>Etapas</h3>
      <Avance hecho={done} total={live.length}
        texto={`terminadas${cancelled > 0 ? ` · ${cancelled} cancelada(s)` : ""}`} />
      {stages.length > 10 && (
        <div className="orden-herramientas">
          <label>
            <span className="dx-solo-lector">Buscar etapa</span>
            <input type="search" value={search} placeholder="Buscar etapa"
              onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="dx-casilla">
            <input type="checkbox" checked={onlyPending} onChange={(event) => setOnlyPending(event.target.checked)} />
            Solo sin terminar
          </label>
        </div>
      )}
      <ul className="orden-historial">
        {pager.visible.map((job) => {
          const item = itemById.get(job.product_id);
          const unit = item?.units?.symbol ?? "";
          const required = pedidoPorMadre(job, jobs);
          const missing = job.status === "terminada" && required != null
            ? required - Number(job.actual_quantity ?? 0)
            : 0;
          return (
            <li key={job.id}>
              <div>
                <strong>OF {job.number} · {item?.name ?? "Semielaborado"}</strong>
                <small>
                  {job.status === "terminada"
                    ? `Obtenido ${cantidad(job.actual_quantity, { unidad: unit })}`
                    : `A fabricar ${cantidad(job.planned_quantity, { unidad: unidadDeCarga(job.load_unit, item) })}`}
                  {` · para OF ${numberOf.get(job.parent_id) ?? job.parent_number ?? "—"}`}
                  {missing > 0.000001 && (
                    <span className="orden-error"> · faltan {cantidad(missing.toFixed(6), { unidad: unit })}</span>
                  )}
                </small>
              </div>
              <Insignia estado={TONO[job.status]}>{nombrePaso(job)}</Insignia>
              <Boton variante="texto" onClick={() => onVer(job.id)}>Ver etapa</Boton>
            </li>
          );
        })}
      </ul>
      {!rows.length && <p className="dx-nota">Ninguna etapa coincide.</p>}
      <ListPager pager={pager} noun={["etapa", "etapas"]} sizes={[10, 25, 50]} />
    </section>
  );
}
