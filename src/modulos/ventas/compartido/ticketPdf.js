/* Ticket de una venta para impresora de 80 mm. No es una factura. Sin React. */
import { jsPDF } from 'jspdf';
import { cantidad, dinero, fechaHora } from '../../../compartido/utilidades/formato.js';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores.js';

const ANCHO = 80;
const MARGEN = 4;

function renglones(t) {
  const filas = [
    { texto: t.empresa || 'Empresa', centro: true, fuerte: true, tamano: 12 },
    { texto: `Venta Nº ${t.numero}`, centro: true, fuerte: true },
    { texto: fechaHora(t.fecha), centro: true },
    { texto: `Cliente: ${t.cliente}${t.documento ? ` · ${t.documento}` : ''}` },
    { raya: true },
  ];
  for (const l of t.lineas) {
    filas.push({ texto: l.nombre, fuerte: true });
    filas.push({ texto: `${cantidad(l.cantidad, { unidad: l.unidad })} x ${dinero(l.precio)}`, derecha: dinero(l.total) });
  }
  filas.push({ raya: true });
  if (Number(t.iva) > 0) {
    filas.push({ texto: 'Subtotal', derecha: dinero(Number(t.total) - Number(t.iva)) }, { texto: 'IVA', derecha: dinero(t.iva) });
  }
  filas.push({ texto: 'TOTAL', derecha: dinero(t.total), fuerte: true, tamano: 12 });
  for (const m of t.medios ?? []) filas.push({ texto: MEDIO_PAGO_ETIQUETA[m.medio] ?? m.medio, derecha: dinero(m.importe) });
  if (Number(t.vuelto) > 0) filas.push({ texto: 'Vuelto', derecha: dinero(t.vuelto) });
  if (Number(t.falta) > 0) filas.push({ texto: 'Queda por cobrar', derecha: dinero(t.falta), fuerte: true });
  filas.push({ raya: true }, { texto: 'Documento no válido como factura', centro: true });
  return filas;
}

function dibujar(pdf, filas) {
  let y = 8;
  for (const f of filas) {
    if (f.raya) {
      pdf.line(MARGEN, y - 2, ANCHO - MARGEN, y - 2);
      y += 3;
      continue;
    }
    const tamano = f.tamano ?? 9;
    pdf.setFont('helvetica', f.fuerte ? 'bold' : 'normal');
    pdf.setFontSize(tamano);
    const partes = pdf.splitTextToSize(f.texto, ANCHO - MARGEN * 2 - (f.derecha ? pdf.getTextWidth(f.derecha) + 2 : 0));
    pdf.text(partes, f.centro ? ANCHO / 2 : MARGEN, y, { align: f.centro ? 'center' : 'left' });
    if (f.derecha) pdf.text(f.derecha, ANCHO - MARGEN, y, { align: 'right' });
    y += partes.length * tamano * 0.43 + 1;
  }
  return y;
}

/* t: { empresa, numero, fecha, cliente, documento, lineas, iva, total, medios, vuelto, falta } */
export function armarTicketPdf(t) {
  const filas = renglones(t);
  const hoja = (alto) => new jsPDF({ unit: 'mm', format: [ANCHO, alto], compress: true });
  // Primero se mide y después se dibuja en un papel del largo justo.
  const alto = dibujar(hoja(200), filas) + 6;
  const pdf = hoja(Math.max(alto, ANCHO + 1));
  dibujar(pdf, filas);
  return pdf;
}

/* Abre el ticket listo para imprimir; si el navegador no deja abrir la ventana, lo descarga. */
export function imprimirTicket(t) {
  const pdf = armarTicketPdf(t);
  pdf.autoPrint();
  const direccion = pdf.output('bloburl');
  if (!window.open(direccion, '_blank')) pdf.save(`ticket-venta-${t.numero}.pdf`);
}
