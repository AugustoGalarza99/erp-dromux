import { useEffect, useRef, useState } from "react";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { etapasDe } from "./etapas";

const PAGE_SIZE = 10;

/*
 * Lista de órdenes agrupadas por familia. Se muestra la orden principal; las órdenes de las
 * etapas se abren desde su avance. «Ver todas sueltas» muestra cada orden por separado.
 */
export default function JobFamilies({ families, jobs, items, focusJob, renderJob }) {
  const [search, setSearch] = useState("");
  const [flat, setFlat] = useState(false);
  const [opened, setOpened] = useState(() => new Set());
  const focused = useRef(null);
  const itemById = new Map(items.map((item) => [item.id, item]));
  const hasStages = families.some((family) => family.ordenes.length > 1);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (job) => {
    const item = itemById.get(job.product_id);
    const text = `of ${job.number} ${item?.code ?? ""} ${item?.name ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const rows = flat
    ? families.flatMap((family) => family.ordenes)
      .filter(matches)
      .sort((a, b) => b.number - a.number)
      .map((job) => ({ clave: job.id, principal: job, ordenes: [job] }))
    : families.filter((family) => family.ordenes.some(matches));
  const pager = usePagedList(rows, { pageSize: PAGE_SIZE, resetKey: `${search}|${flat}` });

  // Al llegar desde un aviso o desde otra orden: ir a su página, abrirla y mostrarla.
  const target = rows.findIndex((family) => family.ordenes.some((job) => job.id === focusJob));
  useEffect(() => {
    if (!focusJob || target < 0 || focused.current === focusJob) return;
    focused.current = focusJob;
    pager.setPage(Math.floor(target / pager.size));
    if (rows[target].principal.id !== focusJob) {
      setOpened((current) => new Set(current).add(focusJob));
    }
    requestAnimationFrame(() => requestAnimationFrame(() => document
      .getElementById(`job-${focusJob}`)?.scrollIntoView({ block: "start" })));
  }, [focusJob, target]);

  function toggle(id) {
    const opening = !opened.has(id);
    setOpened((current) => {
      const next = new Set(current);
      if (opening) next.add(id);
      else next.delete(id);
      return next;
    });
    if (opening) {
      requestAnimationFrame(() => requestAnimationFrame(() => document
        .getElementById(`job-${id}`)?.scrollIntoView({ block: "nearest" })));
    }
  }

  const block = (job, className = "") => {
    const stages = flat ? [] : etapasDe(job, jobs);
    return (
      <div key={job.id} id={`job-${job.id}`}
        className={`${className} ${job.id === focusJob ? "production-job-focused" : ""}`}>
        {renderJob(job, { stages, openedStages: opened, onToggleStage: toggle })}
      </div>
    );
  };

  return (
    <>
      {(hasStages || families.length > PAGE_SIZE) && (
        <div className="production-list-tools">
          <label>
            Buscar orden
            <input type="search" value={search} placeholder="Número, producto o código"
              onChange={(event) => setSearch(event.target.value)} />
          </label>
          {hasStages && (
            <label className="job-stages-check">
              <input type="checkbox" checked={flat} onChange={(event) => setFlat(event.target.checked)} />
              Ver todas las órdenes sueltas
            </label>
          )}
        </div>
      )}
      {pager.visible.map((family) => (
        <div className="production-family" key={family.clave}>
          {block(family.principal)}
          {!flat && family.ordenes
            .filter((job) => job.id !== family.principal.id && opened.has(job.id))
            .sort((a, b) => a.number - b.number)
            .map((job) => block(job, "production-family-stage"))}
        </div>
      ))}
      {families.length > 0 && !rows.length && (
        <p className="production-muted">Ninguna orden coincide con la búsqueda.</p>
      )}
      {/* Agrupadas, cada fila es una orden principal con sus etapas. */}
      <ListPager pager={pager} noun={rows.length === 1 ? "orden" : "órdenes"} sizes={[10, 25, 50]} />
    </>
  );
}
