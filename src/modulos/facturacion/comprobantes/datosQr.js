/*
 * Texto del código QR de un comprobante autorizado, según la especificación publicada por ARCA
 * (versión 1): https://www.arca.gob.ar/fe/qr/?p= y los datos en Base64.
 */
export function textoQr(c) {
  const datos = {
    ver: 1,
    fecha: c.fecha,
    cuit: Number(c.emisor.cuit),
    ptoVta: c.punto_venta,
    tipoCmp: c.codigo_arca,
    nroCmp: Number(c.numero),
    importe: Number(c.total),
    moneda: 'PES',
    ctz: 1,
    // Consumidor final sin identificar (99): el documento no corresponde.
    ...(Number(c.receptor.documento_codigo) !== 99 && {
      tipoDocRec: Number(c.receptor.documento_codigo),
      nroDocRec: Number(c.receptor.documento),
    }),
    tipoCodAut: 'E',
    codAut: Number(c.cae),
  };
  return `https://www.arca.gob.ar/fe/qr/?p=${btoa(JSON.stringify(datos))}`;
}
