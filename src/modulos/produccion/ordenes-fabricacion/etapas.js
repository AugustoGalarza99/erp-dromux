/*
 * Familias de órdenes: la principal y las órdenes de sus semielaborados (etapas).
 * Funciones puras, usadas por la lista, las tarjetas y el PDF.
 */
export const ESTADOS_ORDEN = {
  pendiente: "En cola",
  en_proceso: "En fabricación",
  terminada: "Terminada",
  cancelada: "Cancelada",
};

export const ordenActiva = (job) => ["pendiente", "en_proceso"].includes(job.status);

/* Todas las etapas que cuelgan de una orden, cada madre antes que las suyas. */
export function etapasDe(job, jobs) {
  const porMadre = new Map();
  for (const entry of jobs) {
    if (!entry.parent_id) continue;
    if (!porMadre.has(entry.parent_id)) porMadre.set(entry.parent_id, []);
    porMadre.get(entry.parent_id).push(entry);
  }
  const salida = [];
  const recorrer = (id) => {
    const hijas = (porMadre.get(id) ?? []).sort((a, b) => a.number - b.number);
    for (const hija of hijas) {
      salida.push(hija);
      recorrer(hija.id);
    }
  };
  recorrer(job.id);
  return salida;
}

/* Agrupa las órdenes por familia: { principal, ordenes }. Las más nuevas primero. */
export function familiasDe(jobs) {
  const grupos = new Map();
  for (const job of jobs) {
    const clave = job.root_id ?? job.id;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(job);
  }
  return [...grupos.entries()]
    .map(([clave, ordenes]) => ({
      clave,
      principal: ordenes.find((job) => job.id === clave)
        ?? [...ordenes].sort((a, b) => a.number - b.number)[0],
      ordenes,
    }))
    .sort((a, b) => b.principal.number - a.principal.number);
}

/* Cuánto pidió la orden madre del producto de una etapa. */
export function pedidoPorMadre(etapa, jobs) {
  const madre = jobs.find((job) => job.id === etapa.parent_id);
  const linea = madre?.formula_snapshot?.find((entry) => entry.component_id === etapa.product_id);
  return linea ? Number(linea.quantity) : null;
}
