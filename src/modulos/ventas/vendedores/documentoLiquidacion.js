/* PDF de una liquidación de comisiones, tal como se hizo. Sin React. */
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { dibujarLogo } from '../../../compartido/utilidades/pdfLogo.js';
import { dinero, fecha, porcentaje } from '../../../compartido/utilidades/formato.js';
import { PAPELES } from './comisiones.js';

const MARGEN = 14;
const ANCHO = 196;

export function armarLiquidacionPdf(liquidacion, empresa, logo = '') {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const conLogo = dibujarLogo(pdf, logo, { x: MARGEN, y: 12, maxWidth: 62, maxHeight: 23 });
  pdf.setTextColor(21, 47, 57);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(conLogo ? 10 : 14);
  pdf.text(pdf.splitTextToSize(empresa || 'Empresa', 80).slice(0, 1), MARGEN, conLogo ? 41 : 20);
  pdf.setFontSize(14);
  pdf.text('LIQUIDACIÓN DE COMISIONES', ANCHO, 20, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  const periodo = liquidacion.desde
    ? `${fecha(liquidacion.desde)} a ${fecha(liquidacion.hasta)}` : `Hasta el ${fecha(liquidacion.hasta)}`;
  pdf.text(`Nº ${liquidacion.numero} · ${periodo}`, ANCHO, 28, { align: 'right' });
  pdf.setDrawColor(190, 203, 208);
  pdf.line(MARGEN, 45, ANCHO, 45);
  pdf.text(`Para: ${liquidacion.nombre}`, MARGEN, 53);
  if (liquidacion.pagar_desde) pdf.text(`A pagar desde el ${fecha(liquidacion.pagar_desde)}`, ANCHO, 53, { align: 'right' });

  autoTable(pdf, {
    startY: 58,
    theme: 'striped',
    headStyles: { fillColor: [22, 135, 124] },
    margin: { left: MARGEN, right: MARGEN, bottom: 24 },
    styles: { fontSize: 8, cellPadding: 2 },
    head: [['Venta', 'Fecha', 'Cliente', 'Cobra', 'Sobre', '%', 'Comisión']],
    body: liquidacion.lineas.map((linea) => [
      `Nº ${linea.numero}`, fecha(linea.fecha), linea.cliente, PAPELES[linea.papel] ?? linea.papel,
      dinero(linea.base), porcentaje(linea.porcentaje, { vacio: 'Varios' }), dinero(linea.importe),
    ]),
    foot: [['', '', '', '', '', 'Total', dinero(liquidacion.importe)]],
    showFoot: 'lastPage',
    footStyles: { fillColor: [235, 241, 242], textColor: [21, 47, 57] },
    didParseCell: (celda) => { if ([4, 5, 6].includes(celda.column.index)) celda.cell.styles.halign = 'right'; },
  });

  let y = pdf.lastAutoTable.finalY + 10;
  if (y > 250) { pdf.addPage(); y = 24; }
  pdf.setTextColor(21, 47, 57);
  pdf.setFontSize(9);
  pdf.text('«Sobre» es lo que entra en esta liquidación, sin IVA. Un importe negativo descuenta algo pagado antes de más.', MARGEN, y);
  const pago = liquidacion.pagos.find((entrada) => !entrada.anulado_en);
  if (pago) pdf.text(`Pagada el ${fecha(pago.fecha)} · ${dinero(pago.importe)}`, MARGEN, y + 7);
  pdf.text(`Liquidó: ${liquidacion.hecha_por || '____________________'}`, MARGEN, y + 22);
  pdf.text('Recibí conforme: ____________________', 110, y + 22);
  if (liquidacion.anulada_en) {
    pdf.setTextColor(177, 48, 54);
    pdf.setFont('helvetica', 'bold');
    pdf.text(`ANULADA · ${liquidacion.motivo_anulacion}`, MARGEN, y + 32);
  }

  const total = pdf.internal.getNumberOfPages();
  for (let pagina = 1; pagina <= total; pagina += 1) {
    pdf.setPage(pagina);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(94, 109, 115);
    pdf.text(`Liquidación Nº ${liquidacion.numero} - Página ${pagina} de ${total}`, ANCHO, 289, { align: 'right' });
  }
  return pdf;
}
