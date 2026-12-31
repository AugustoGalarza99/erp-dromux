/* Cómo se nombran los estados y las marcas. Sin React. */

export const ESTADOS_COMPROBANTE = {
  pendiente: { nombre: 'Sin enviar', insignia: 'atencion' },
  enviado: { nombre: 'Esperando a ARCA', insignia: 'atencion' },
  autorizado: { nombre: 'Autorizado', insignia: 'bien' },
  rechazado: { nombre: 'Rechazado', insignia: 'urgente' },
  descartado: { nombre: 'Descartado', insignia: '' },
};

export const CONDICION_IVA = {
  responsable_inscripto: 'Responsable Inscripto',
  monotributista: 'Monotributista',
  exento: 'Exento',
  consumidor_final: 'Consumidor final',
  no_categorizado: 'Sin categorizar',
};

export const DOCUMENTOS = { 80: 'CUIT', 86: 'CUIL', 96: 'DNI' };

/* marca: lo que devuelve facturacion_marcas para un pedido o una venta. */
export function situacionMarca(marca) {
  if (!marca?.situacion) return null;
  const situaciones = {
    facturado: { nombre: 'Facturado', insignia: 'bien' },
    facturado_en_parte: { nombre: 'Facturado en parte', insignia: 'atencion' },
    por_facturar: { nombre: 'Por facturar', insignia: 'atencion' },
    presupuesto: { nombre: 'Presupuesto', insignia: '' },
  };
  if (marca.a_acreditar) return { nombre: 'Falta nota de crédito', insignia: 'urgente' };
  const base = situaciones[marca.situacion];
  if (!base) return null;
  return marca.en_tramite ? { ...base, nombre: `${base.nombre} · en trámite` } : base;
}

/* Días que faltan hasta una fecha "aaaa-mm-dd", contados desde hoy. */
export const diasHasta = (limite, hoy) => Math.round((Date.parse(limite) - Date.parse(hoy)) / 86400000);

export const URGENTE_DIAS = 5;
