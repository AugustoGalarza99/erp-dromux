import { jsPDF } from 'jspdf';
import { dateTimeEs } from '../../../compartido/utilidades/display.js';
import { autoTable } from 'jspdf-autotable';
import { dibujarLogo } from '../../../compartido/utilidades/pdfLogo.js';

const amount = (value) => Number(value).toLocaleString('es-AR', {
  maximumFractionDigits: 6,
});

export function buildDeliveryNotePdf(note, companyName, jobLabel, logo = '') {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  pdf.setFillColor(22, 56, 68);
  pdf.rect(0, 0, 210, 7, 'F');
  pdf.setTextColor(21, 47, 57);

  // Encabezado: logo y empresa a la izquierda; tipo y número del documento a la derecha.
  const hasLogo = dibujarLogo(pdf, logo, { x: 16, y: 12, maxWidth: 62, maxHeight: 23 });
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(hasLogo ? 10 : 15);
  pdf.text(
    pdf.splitTextToSize(companyName || 'Empresa', 90).slice(0, hasLogo ? 1 : 3),
    16,
    hasLogo ? 41 : 20,
  );
  pdf.setFontSize(17);
  pdf.text('REMITO DE ENTREGA', 194, 20, { align: 'right' });
  pdf.setFontSize(13);
  pdf.text(`Nº ${note.number}`, 194, 28, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(dateTimeEs(note.created_at), 194, 34, { align: 'right' });
  pdf.setDrawColor(190, 203, 208);
  pdf.line(16, 45, 194, 45);

  pdf.setFontSize(10);
  const lines = [
    `Destino: ${note.recipient}`,
    ...(note.address ? [`Dirección de entrega: ${note.address}`] : []),
    `Tipo: ${{ produccion: 'Para fabricación', materiales: 'Materiales',
      productos: 'Semielaborados y productos', venta: 'Entrega de venta' }[note.kind]}`,
    ...(note.sale?.number ? [`Venta Nº ${note.sale.number} · ${note.sale.customer_name}`] : []),
    ...(jobLabel ? [`Orden de fabricación: ${jobLabel}`] : []),
    `Observaciones: ${note.note}`,
    ...(note.mark ? [`${note.mark} · Documento no válido como factura`] : []),
  ];
  let y = 53;
  for (const line of lines) {
    const parts = pdf.splitTextToSize(line, 178);
    pdf.text(parts, 16, y);
    y += parts.length * 5 + 2;
  }
  autoTable(pdf, {
    startY: y + 4,
    head: [['CÓDIGO / ÍTEM', 'CANTIDAD', 'ORIGEN', 'LOTE']],
    body: [...(note.delivery_note_lines ?? [])]
      .sort((a, b) => a.line_no - b.line_no)
      .map((entry) => [
        `${entry.item_code} · ${entry.item_name}`,
        `${amount(entry.quantity)} ${entry.unit_symbol}`,
        entry.warehouse_name || '—',
        entry.lot_code || '—',
      ]),
    theme: 'striped',
    headStyles: { fillColor: [22, 135, 124] },
    margin: { left: 16, right: 16, bottom: 36 },
    styles: { fontSize: 9, cellPadding: 3 },
  });
  let signY = (pdf.lastAutoTable?.finalY ?? y) + 20;
  if (signY > 256) { pdf.addPage(); signY = 34; }
  pdf.setTextColor(21, 47, 57);
  pdf.setFontSize(9);
  pdf.text('Entregó: ____________________   Recibió: ____________________', 16, signY);
  pdf.text('Aclaración: __________________   Fecha: _____________________', 16, signY + 9);
  if (note.received_by) pdf.text(`Recibió: ${note.received_by}`, 16, signY + 16);
  if (note.status === 'anulado') {
    pdf.setTextColor(177, 48, 54);
    pdf.setFont('helvetica', 'bold');
    pdf.text('ANULADO · Documento sin vigencia', 16, signY + 23);
  }
  const pages = pdf.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(94, 109, 115);
    pdf.setFontSize(8);
    pdf.text(`Remito Nº ${note.number} - Página ${page} de ${pages}`, 194, 289, { align: 'right' });
  }
  return pdf;
}

export function downloadDeliveryNotePdf(note, companyName, jobLabel, logo) {
  buildDeliveryNotePdf(note, companyName, jobLabel, logo).save(`remito-${note.number}.pdf`);
}
