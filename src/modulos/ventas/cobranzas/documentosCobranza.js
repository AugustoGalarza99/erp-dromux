/* PDF del recibo y del resumen de cuenta. Sin React. */
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { dibujarLogo } from '../../../compartido/utilidades/pdfLogo.js';
import { dinero, fecha } from '../../../compartido/utilidades/formato.js';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores.js';
import { nombreMovimiento } from './calculoCobranza.js';

const MARGEN = 16;
const ANCHO = 194;

function cabecera(pdf, { empresa, logo, titulo, subtitulo }) {
  const conLogo = dibujarLogo(pdf, logo, { x: MARGEN, y: 12, maxWidth: 62, maxHeight: 23 });
  pdf.setTextColor(21, 47, 57);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(conLogo ? 10 : 15);
  pdf.text(pdf.splitTextToSize(empresa || 'Empresa', 90).slice(0, conLogo ? 1 : 3), MARGEN, conLogo ? 41 : 20);
  pdf.setFontSize(17);
  pdf.text(titulo, ANCHO, 20, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(subtitulo, ANCHO, 28, { align: 'right' });
  pdf.setDrawColor(190, 203, 208);
  pdf.line(MARGEN, 45, ANCHO, 45);
}

function renglones(pdf, lineas, desde) {
  let y = desde;
  pdf.setFontSize(10);
  for (const linea of lineas) {
    const partes = pdf.splitTextToSize(linea, ANCHO - MARGEN);
    pdf.text(partes, MARGEN, y);
    y += partes.length * 5 + 2;
  }
  return y;
}

const tabla = (pdf, opciones) => {
  autoTable(pdf, {
    theme: 'striped',
    headStyles: { fillColor: [22, 135, 124] },
    margin: { left: MARGEN, right: MARGEN, bottom: 24 },
    styles: { fontSize: 9, cellPadding: 2.5 },
    ...opciones,
  });
  return pdf.lastAutoTable.finalY;
};

// Alinea a la derecha las columnas de importes, encabezado incluido.
const derecha = (columnas) => ({
  didParseCell: (celda) => { if (columnas.includes(celda.column.index)) celda.cell.styles.halign = 'right'; },
});

function paginar(pdf, nombre) {
  const total = pdf.internal.getNumberOfPages();
  for (let pagina = 1; pagina <= total; pagina += 1) {
    pdf.setPage(pagina);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(94, 109, 115);
    pdf.text(`${nombre} - Página ${pagina} de ${total}`, ANCHO, 289, { align: 'right' });
  }
}

const medioEnPalabras = (medio) => {
  const cheque = medio.cheque
    ? ` · ${medio.cheque.banco} Nº ${medio.cheque.numero} · cobro ${fecha(medio.cheque.fecha_cobro)}` : '';
  return `${MEDIO_PAGO_ETIQUETA[medio.medio_pago] ?? medio.medio_pago}${cheque}${
    medio.referencia && !medio.cheque ? ` · ${medio.referencia}` : ''}`;
};

export function armarReciboPdf(recibo, empresa, logo = '') {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  cabecera(pdf, { empresa, logo, titulo: 'RECIBO', subtitulo: `Nº ${recibo.numero} · ${fecha(recibo.fecha)}` });
  let y = renglones(pdf, [
    `Recibimos de: ${recibo.cliente_nombre}${recibo.cliente_identificacion_fiscal ? ` · ${recibo.cliente_identificacion_fiscal}` : ''}`,
    `Importe: ${dinero(recibo.importe)}`,
    ...(recibo.pedido_numero ? [`Seña del pedido Nº ${recibo.pedido_numero}`] : []),
    ...(recibo.nota ? [`Observaciones: ${recibo.nota}`] : []),
    'Documento no válido como factura',
  ], 53);
  y = tabla(pdf, {
    startY: y + 4,
    head: [['Medio de pago', 'Importe']],
    body: (recibo.medios ?? []).map((m) => [medioEnPalabras(m), dinero(m.importe)]),
    ...derecha([1]),
  });
  if (recibo.ventas?.length) {
    y = tabla(pdf, {
      startY: y + 6,
      head: [['Se aplica a', 'Importe']],
      body: recibo.ventas.map((v) => [`Venta Nº ${v.numero}`, dinero(v.importe)]),
      ...derecha([1]),
    });
  }
  if (Number(recibo.a_favor) > 0) y = renglones(pdf, [`Queda a favor: ${dinero(recibo.a_favor)}`], y + 8);
  let firma = y + 20;
  if (firma > 262) { pdf.addPage(); firma = 34; }
  pdf.setTextColor(21, 47, 57);
  pdf.setFontSize(9);
  pdf.text(`Recibió: ${recibo.autor_nombre || '____________________'}`, MARGEN, firma);
  pdf.text('Firma: ____________________', 120, firma);
  if (recibo.anulado_en) {
    pdf.setTextColor(177, 48, 54);
    pdf.setFont('helvetica', 'bold');
    pdf.text(`ANULADO · ${recibo.motivo_anulacion}`, MARGEN, firma + 10);
  }
  paginar(pdf, `Recibo Nº ${recibo.numero}`);
  return pdf;
}

/* movimientos: del más viejo al más nuevo. */
export function armarResumenPdf({ cuenta, movimientos, desde, hasta, hoy }, empresa, logo = '') {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const periodo = desde || hasta ? `${desde ? fecha(desde) : 'Inicio'} a ${fecha(hasta || hoy)}` : `Al ${fecha(hoy)}`;
  cabecera(pdf, { empresa, logo, titulo: 'RESUMEN DE CUENTA', subtitulo: periodo });
  const { cliente } = cuenta;
  let y = renglones(pdf, [
    `Cliente: ${cliente.nombre}${cliente.identificacion ? ` · ${cliente.identificacion}` : ''}`,
    `Debe: ${dinero(cuenta.pendiente)} · Vencido: ${dinero(cuenta.vencido)} · A favor: ${dinero(cuenta.a_favor)}`,
    ...(movimientos.some((m) => Number(m.saldo) < 0) ? ['Un saldo negativo es dinero a favor del cliente.'] : []),
  ], 53);
  if (cuenta.pendientes.length) {
    y = tabla(pdf, {
      startY: y + 4,
      head: [['Venta pendiente', 'Vence', 'Total', 'Pagado', 'Falta']],
      body: cuenta.pendientes.map((v) => [
        `Nº ${v.numero}${v.vencida ? ' (vencida)' : ''}`, fecha(v.vence_en), dinero(v.a_cobrar), dinero(v.pagado), dinero(v.pendiente),
      ]),
      ...derecha([2, 3, 4]),
    });
  }
  const anterior = desde ? [['', 'Saldo anterior', '', '', dinero(cuenta.saldo_anterior)]] : [];
  tabla(pdf, {
    startY: y + 8,
    head: [['Fecha', 'Movimiento', 'Debe', 'Haber', 'Saldo']],
    body: [...anterior, ...movimientos.map((m) => [
      fecha(m.fecha), nombreMovimiento(m),
      Number(m.debe) ? dinero(m.debe) : '', Number(m.haber) ? dinero(m.haber) : '', dinero(m.saldo),
    ])],
    ...derecha([2, 3, 4]),
  });
  paginar(pdf, `Resumen de cuenta de ${cliente.nombre}`);
  return pdf;
}

/* Nombre de archivo sin caracteres que el equipo no acepte. */
export const nombreArchivo = (texto) => `${String(texto).normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase()}.pdf`;
