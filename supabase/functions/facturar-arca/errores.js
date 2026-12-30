// Lo que contesta ARCA, dicho en simple. Lo que no está acá se muestra con las palabras de ARCA.
export class ErrorArca extends Error {
  constructor(mensaje, { codigo = 'arca', detalles = [] } = {}) {
    super(mensaje);
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

const TEXTOS = {
  600: 'ARCA no reconoce la autorización de esta empresa a Dromux. Revisá que esté hecha en la página de ARCA; si es reciente, puede tardar hasta 12 horas en tomarla.',
  601: 'ARCA no reconoce la autorización de esta empresa a Dromux. Revisá que esté hecha en la página de ARCA.',
  10000: 'ARCA no habilita a esta empresa a emitir ese tipo de comprobante. Suele ser por su condición de IVA, el domicilio fiscal o la inscripción.',
  10005: 'Ese punto de venta no está dado de alta en ARCA para facturar desde un sistema.',
  10013: 'Para una Factura A el cliente tiene que tener CUIT.',
  10015: 'ARCA no encuentra el documento del cliente. Revisá el número y el tipo en su ficha.',
  10016: 'El número o la fecha no siguen al último comprobante que tiene ARCA.',
  10040: 'El comprobante que corrige la nota no es del mismo tipo.',
  10069: 'El cliente tiene el mismo CUIT que la empresa: nadie se factura a sí mismo.',
  10096: 'Una empresa exenta necesita un punto de venta del tipo «Comprobantes - Exento en IVA - Web Services».',
  10242: 'La condición de IVA del cliente no es válida. Revisala en su ficha.',
  10243: 'La condición de IVA del cliente no corresponde a este tipo de comprobante. Revisala en su ficha.',
  10246: 'Falta la condición de IVA del cliente. Cargala en su ficha.',
  10247: 'ARCA informa que el CUIT del cliente está inactivo o no es válido.',
  10248: 'ARCA informa que el CUIT del cliente tiene limitaciones y no deja facturarle.',
  11002: 'Ese punto de venta no está dado de alta en ARCA para facturar desde un sistema.',
  'coe.notAuthorized': 'El certificado de Dromux no tiene permiso para usar la facturación de ARCA. Falta el paso «Crear autorización a servicio».',
  'coe.alreadyAuthenticated': 'ARCA ya entregó un pase que sigue vigente y no da otro hasta que venza. Volvé a probar más tarde.',
  'cms.cert.expired': 'El certificado de Dromux en ARCA está vencido: hay que renovarlo.',
  'cms.cert.untrusted': 'El certificado de Dromux no sirve para este entorno de ARCA.',
};
export const INTERNOS = new Set([500, 501, 502]);
// Problemas de la empresa o de su trámite: el comprobante está bien y se puede volver a enviar cuando se arreglen.
const DE_LA_EMPRESA = new Set([600, 601, 10000, 10005, 10096, 10251, 11002]);
export const esDeLaEmpresa = (detalles) => detalles.some(({ codigo }) => DE_LA_EMPRESA.has(codigo));

export function explicar(detalles) {
  const frases = detalles.map(({ codigo, texto }) => TEXTOS[codigo] ?? `ARCA respondió: ${texto || 'sin detalle'} (código ${codigo})`);
  return [...new Set(frases)].join(' ') || 'ARCA rechazó el comprobante sin decir el motivo.';
}
