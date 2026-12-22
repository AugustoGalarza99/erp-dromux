/*
 * En qué paso está una orden de fabricación y qué sigue (docs/ai/diseno/procesos.md, sección 2).
 * Sin React ni consultas: se prueba con situacionOrden.prueba.mjs. Es una guía de pantalla; el que
 * controla cada operación sigue siendo el servidor.
 */
import { ordenActiva } from './etapas.js';

export const EPS = 0.000001;

export const PASOS = ['En cola', 'Materiales', 'Fabricación', 'Terminada'];

export const ESTADOS = {
  pendiente: 'En cola',
  en_proceso: 'En fabricación',
  terminada: 'Terminada',
  cancelada: 'Cancelada',
};

/* Entregado menos devuelto, por material. */
export function netoEntregado(eventos = []) {
  const neto = new Map();
  for (const evento of eventos) {
    neto.set(evento.component_id, (neto.get(evento.component_id) ?? 0)
      + (evento.kind === 'entrega' ? 1 : -1) * Number(evento.quantity));
  }
  return neto;
}

export function situacionOrden(orden) {
  const eventos = orden.production_job_events ?? [];
  const formula = orden.formula_snapshot ?? [];
  const neto = netoEntregado(eventos);
  const pendientes = formula
    .map((linea) => ({
      id: linea.component_id,
      falta: Number(linea.quantity) - (neto.get(linea.component_id) ?? 0),
    }))
    .filter((linea) => linea.falta > EPS);
  const situacion = {
    neto,
    pendientes,
    total: formula.length,
    cubiertos: formula.length - pendientes.length,
    conEntregas: [...neto.values()].some((valor) => valor > EPS),
    paso: 0,
    cortado: undefined,
  };
  if (orden.status === 'terminada') situacion.paso = 3;
  else if (orden.status === 'en_proceso') situacion.paso = pendientes.length ? 1 : 2;
  // Una orden cancelada se corta donde había llegado: con movimientos, ya estaba en materiales.
  else if (orden.status === 'cancelada') situacion.cortado = eventos.length ? 1 : 0;
  return situacion;
}

export function nombrePaso(orden, situacion = situacionOrden(orden)) {
  return orden.status === 'cancelada' ? ESTADOS.cancelada : PASOS[situacion.paso];
}

export const atrasada = (orden, hoy) => Boolean(orden.due_on) && ordenActiva(orden) && orden.due_on < hoy;

const unir = (nombres) => (nombres.length > 3
  ? `${nombres.slice(0, 3).join(', ')} y ${nombres.length - 3} más`
  : nombres.join(', '));

/*
 * Primera regla que se cumple. Devuelve { titulo, texto, accion: { id, nombre } | null }.
 *  etapas: órdenes de las que depende y siguen sin terminar.
 *  sinStock: ids de materiales pendientes sin existencias; null si no se puede saber.
 *  envasado: { queda } de una orden terminada con presentaciones; null si no aplica o no se sabe.
 */
export function loQueSigue({
  orden, situacion, etapas = [], sinStock = null, envasado = null, puede, unidad = '',
  nombreDe = () => 'Material', formatear = String,
}) {
  const { pendientes, total } = situacion;
  if (orden.status === 'cancelada') {
    return { titulo: 'Orden cancelada', texto: orden.cancel_reason || 'No sigue ningún paso.', accion: null };
  }
  if (orden.status === 'terminada') {
    if (envasado && envasado.queda > EPS) {
      const titulo = `Quedan ${formatear(envasado.queda)} ${unidad} por envasar`.replace('  ', ' ');
      return puede.envasar
        ? { titulo, texto: 'Repartí lo fabricado en sus presentaciones.', accion: { id: 'envasar', nombre: 'Envasar' } }
        : { titulo: `Falta envasar ${formatear(envasado.queda)} ${unidad}`.trim(), texto: 'Lo hace quien tiene permiso de envasado.', accion: null };
    }
    return { titulo: 'Lista', texto: 'Se sumó al stock.', accion: null };
  }

  const porEntregar = orden.status === 'pendiente' || pendientes.length > 0;
  if (porEntregar && etapas.length) {
    return {
      titulo: `Primero hay que fabricar ${unir(etapas.map((etapa) => nombreDe(etapa.product_id)))}`,
      texto: etapas.length === 1 ? 'Es una etapa de esta orden.' : `Son ${etapas.length} etapas de esta orden.`,
      accion: { id: 'ver-etapa', nombre: 'Ver etapa', etapa: etapas[0].id },
    };
  }
  if (porEntregar && pendientes.length && sinStock && sinStock.length === pendientes.length) {
    return {
      titulo: `No hay stock de ${pendientes.length} ${pendientes.length === 1 ? 'material' : 'materiales'}`,
      texto: `Falta ${unir(sinStock.map(nombreDe))}.`,
      accion: puede.verFaltantes ? { id: 'ver-faltantes', nombre: 'Ver faltantes' } : null,
    };
  }
  if (porEntregar && pendientes.length) {
    const titulo = `Entregá ${pendientes.length} de ${total} ${total === 1 ? 'material' : 'materiales'}`;
    const falta = sinStock?.length ? `No hay stock de ${unir(sinStock.map(nombreDe))}.` : '';
    if (puede.entregarRemito) {
      return { titulo, texto: falta || 'Se emite un remito y se descuenta el stock.', accion: { id: 'entregar', nombre: 'Entregar materiales' } };
    }
    if (puede.entregarSuelto) {
      return { titulo, texto: falta || 'Registrá cada material a medida que lo retirás.', accion: { id: 'entregar-uno', nombre: 'Entregar materiales' } };
    }
    return { titulo: 'Falta entregar materiales', texto: 'Lo hace quien maneja el stock.', accion: null };
  }
  if (orden.status === 'pendiente') {
    return {
      titulo: 'En cola',
      texto: 'Esta orden no pide materiales.',
      accion: puede.editar ? { id: 'iniciar', nombre: 'Iniciar' } : null,
    };
  }
  return puede.entregar
    ? { titulo: 'Los materiales están completos', texto: 'Cuando termine, cargá cuánto salió.', accion: { id: 'terminar', nombre: 'Terminar' } }
    : { titulo: 'Los materiales están completos', texto: 'Falta que quien fabrica cargue cuánto salió.', accion: null };
}

const GRUPO_ESTADO = { en_proceso: 1, pendiente: 2 };

/* Atrasadas, en fabricación, en cola; dentro de cada grupo por fecha. Las cerradas, las nuevas primero. */
export function compararOrdenes(a, b, hoy) {
  const grupo = (orden) => (atrasada(orden, hoy) ? 0 : GRUPO_ESTADO[orden.status] ?? 3);
  return grupo(a) - grupo(b)
    || (ordenActiva(a) ? (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') : 0)
    || b.number - a.number;
}

/* filtro: 'activas' | 'pendiente' | 'en_proceso' | 'terminada' | 'cancelada' */
export function cumpleFiltro(orden, filtro, soloAtrasadas, hoy) {
  if (soloAtrasadas) return atrasada(orden, hoy);
  return filtro === 'activas' ? ordenActiva(orden) : orden.status === filtro;
}
