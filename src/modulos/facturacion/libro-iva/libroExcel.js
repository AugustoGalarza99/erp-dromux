/* El Libro IVA Ventas en Excel, para el contador. Sin React. */
import { descargarExcel } from '../../../compartido/utilidades/excel';
import { porcentaje } from '../../../compartido/utilidades/formato';
import { CONDICION_IVA, DOCUMENTOS } from '../compartido/estados';

const dinero = (titulo) => ({ titulo, tipo: 'dinero', ancho: 16 });

export function hojasLibro(libro) {
  const { filas, totales, alicuotas } = libro;
  const de = (fila, porciento, campo) => fila.alicuotas
    .filter((a) => Number(a.porcentaje) === Number(porciento))
    .reduce((suma, a) => suma + Number(a[campo]), 0);

  const columnas = [
    { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
    { titulo: 'Comprobante', ancho: 22 },
    { titulo: 'Código ARCA', tipo: 'numero', ancho: 13 },
    { titulo: 'Número', ancho: 17 },
    { titulo: 'Cliente', ancho: 34 },
    { titulo: 'Documento', ancho: 11 },
    { titulo: 'Número de documento', ancho: 21 },
    { titulo: 'Condición de IVA', ancho: 24 },
    dinero('Neto gravado'),
    ...alicuotas.flatMap((a) => [dinero(`Neto ${porcentaje(a.porcentaje)}`), dinero(`IVA ${porcentaje(a.porcentaje)}`)]),
    dinero('Exento'), dinero('No gravado'), dinero('IVA total'), dinero('Total'),
    { titulo: 'CAE', ancho: 17 },
    { titulo: 'Vence el CAE', tipo: 'fecha', ancho: 13 },
  ];
  const renglones = filas.map((fila) => [
    fila.fecha, fila.nombre, fila.codigo_arca, fila.numero, fila.cliente_nombre,
    DOCUMENTOS[fila.documento_codigo] ?? 'Sin identificar',
    fila.documento_codigo === 99 ? '' : fila.documento,
    CONDICION_IVA[fila.condicion_iva] ?? fila.condicion_iva,
    fila.neto_gravado,
    ...alicuotas.flatMap((a) => [de(fila, a.porcentaje, 'base'), de(fila, a.porcentaje, 'impuesto')]),
    fila.exento, fila.no_gravado, fila.total_impuesto, fila.total, fila.cae, fila.cae_vence,
  ]);
  renglones.push([
    '', 'TOTAL', '', '', `${totales.cantidad} comprobantes`, '', '', '', totales.neto_gravado,
    ...alicuotas.flatMap((a) => [a.base, a.impuesto]),
    totales.exento, totales.no_gravado, totales.total_impuesto, totales.total, '', '',
  ]);

  return [
    { nombre: 'Libro IVA Ventas', columnas, filas: renglones },
    {
      nombre: 'Por alícuota',
      columnas: [{ titulo: 'Alícuota', ancho: 14 }, dinero('Neto gravado'), dinero('IVA')],
      filas: alicuotas.map((a) => [porcentaje(a.porcentaje), a.base, a.impuesto]),
    },
  ];
}

export const descargarLibro = (libro, desde, hasta) => descargarExcel(
  `libro-iva-ventas_${desde}_${hasta}${libro.entorno === 'prueba' ? '_PRUEBA' : ''}.xlsx`, hojasLibro(libro));
