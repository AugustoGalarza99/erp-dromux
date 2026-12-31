/* PDF de factura y notas. Sin React: también se prueba suelto con Node. */
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import qrcode from 'qrcode-generator';
import { dibujarLogo } from '../../../compartido/utilidades/pdfLogo.js';
import { textoQr } from './datosQr.js';

const MARGEN = 14;
const ANCHO = 196;

const CONDICION = {
  responsable_inscripto: 'IVA Responsable Inscripto',
  monotributista: 'Responsable Monotributo',
  exento: 'IVA Sujeto Exento',
  consumidor_final: 'Consumidor Final',
  no_categorizado: 'Sujeto no categorizado',
};
const DOCUMENTO = { 80: 'CUIT', 86: 'CUIL', 96: 'DNI' };
const LEYENDA_MONOTRIBUTO = 'El crédito fiscal discriminado en el presente comprobante, solo podrá ser computado a efectos del '
  + 'Régimen de Sostenimiento e Inclusión Fiscal para Pequeños Contribuyentes de la Ley Nº 27.618';

const plata = (v) => Number(v).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numero = (v) => Number(v).toLocaleString('es-AR', { maximumFractionDigits: 6 });
const dia = (v) => String(v ?? '').slice(0, 10).split('-').reverse().join('/');
const centavos = (v) => Math.round(Number(v) * 100);

/*
 * En la Factura B el precio se muestra final (con IVA). El IVA se reparte entre los renglones de cada
 * alícuota y el último se lleva la diferencia de centavos: la suma es exactamente el total.
 */
export function renglonesConIva(c) {
  const finales = c.lineas.map((l) => Math.round(centavos(l.importe) * (1 + Number(l.impuesto_porcentaje) / 100)));
  for (const d of c.impuestos_detalle) {
    const indices = c.lineas.map((l, i) => (Number(l.impuesto_porcentaje) === Number(d.porcentaje) ? i : -1)).filter((i) => i >= 0);
    if (!indices.length) continue;
    const suma = indices.reduce((total, i) => total + finales[i], 0);
    finales[indices.at(-1)] += centavos(d.base) + centavos(d.impuesto) - suma;
  }
  return finales.map((v) => v / 100);
}

function dibujarQr(pdf, texto, x, y, lado) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  const paso = lado / n;
  pdf.setFillColor(0, 0, 0);
  for (let fila = 0; fila < n; fila += 1) {
    for (let col = 0; col < n; col += 1) {
      // Un poco más grande que el paso para que no queden líneas blancas entre cuadritos.
      if (qr.isDark(fila, col)) pdf.rect(x + col * paso, y + fila * paso, paso + 0.02, paso + 0.02, 'F');
    }
  }
}

function cabecera(pdf, c, logo) {
  pdf.setTextColor(20, 24, 28);
  pdf.setDrawColor(120, 130, 136);
  // Letra y código en el centro, como en cualquier comprobante fiscal.
  pdf.rect(98, 10, 14, 15);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(22);
  pdf.text(c.letra, 105, 19, { align: 'center' });
  pdf.setFontSize(7);
  pdf.text(`COD. ${String(c.codigo_arca).padStart(2, '0')}`, 105, 23, { align: 'center' });

  const conLogo = dibujarLogo(pdf, logo, { x: MARGEN, y: 10, maxWidth: 55, maxHeight: 20 });
  pdf.setFontSize(conLogo ? 10 : 14);
  const razon = pdf.splitTextToSize(c.emisor.razon_social, 80).slice(0, 2);
  pdf.text(razon, MARGEN, conLogo ? 34 : 17);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  const emisor = [c.emisor.domicilio, CONDICION[c.emisor.condicion_iva]]
    .flatMap((t) => pdf.splitTextToSize(t ?? '', 80));
  pdf.text(emisor, MARGEN, (conLogo ? 34 : 17) + razon.length * 5 + 1);

  const titulo = { factura: 'FACTURA', nota_credito: 'NOTA DE CRÉDITO', nota_debito: 'NOTA DE DÉBITO' }[c.clase];
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(titulo, 120, 16);
  pdf.setFontSize(10);
  pdf.text(`Nº ${c.numero_completo}`, 120, 22);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.text([
    `Fecha de emisión: ${dia(c.fecha)}`,
    `CUIT: ${c.emisor.cuit}`,
    `Ingresos Brutos: ${c.emisor.ingresos_brutos}`,
    `Inicio de actividades: ${dia(c.emisor.inicio_actividades)}`,
  ], 120, 28);
  pdf.line(MARGEN, 48, ANCHO, 48);

  const r = c.receptor;
  const datos = [
    `Cliente: ${r.nombre}`,
    DOCUMENTO[r.documento_codigo] ? `${DOCUMENTO[r.documento_codigo]}: ${r.documento}` : '',
    `Condición frente al IVA: ${CONDICION[r.condicion_iva] ?? r.condicion_iva}`,
    r.domicilio ? `Domicilio: ${r.domicilio}` : '',
    c.asociado ? `Comprobante asociado: ${c.asociado.nombre} ${c.asociado.numero} del ${dia(c.asociado.fecha)}` : '',
    c.motivo ? `Motivo: ${c.motivo}` : '',
  ].filter(Boolean).flatMap((t) => pdf.splitTextToSize(t, ANCHO - MARGEN));
  pdf.setFontSize(9);
  pdf.text(datos, MARGEN, 54);
  return 54 + datos.length * 4.2;
}

/* c: lo que devuelve facturacion_detalle. Solo un comprobante autorizado tiene QR y CAE. */
export function armarComprobantePdf(c, logo = '') {
  if (c.estado !== 'autorizado') throw new Error('Solo se descarga un comprobante autorizado por ARCA.');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const desde = cabecera(pdf, c, logo);
  const { letra } = c;
  const finales = letra === 'B' ? renglonesConIva(c) : c.lineas.map((l) => Number(l.importe));
  const precio = (l) => {
    if (l.precio_unitario == null) return '';
    return plata(letra === 'B' ? Number(l.precio_unitario) * (1 + Number(l.impuesto_porcentaje) / 100) : l.precio_unitario);
  };
  const conIva = letra === 'A';
  const derecha = conIva ? [2, 3, 4, 5] : [2, 3, 4];

  autoTable(pdf, {
    startY: desde + 3,
    theme: 'striped',
    margin: { left: MARGEN, right: MARGEN, bottom: 20 },
    styles: { fontSize: 8.5, cellPadding: 1.8 },
    headStyles: { fillColor: [55, 65, 81] },
    head: [['Código', 'Descripción', 'Cantidad', 'Precio unit.', ...(conIva ? ['IVA %'] : []), 'Importe']],
    body: c.lineas.map((l, i) => [
      l.item_codigo,
      l.descripcion,
      l.cantidad == null ? '' : `${numero(l.cantidad)} ${l.unidad_simbolo}`,
      precio(l),
      ...(conIva ? [numero(l.impuesto_porcentaje)] : []),
      plata(finales[i]),
    ]),
    didParseCell: (celda) => { if (derecha.includes(celda.column.index)) celda.cell.styles.halign = 'right'; },
  });

  const totales = [];
  if (letra === 'A') {
    totales.push(['Neto gravado', c.neto_gravado]);
    if (Number(c.no_gravado)) totales.push(['No gravado', c.no_gravado]);
    if (Number(c.exento)) totales.push(['Exento', c.exento]);
    for (const d of c.impuestos_detalle) totales.push([`IVA ${numero(d.porcentaje)} %`, d.impuesto]);
  }
  totales.push(['TOTAL', c.total]);

  const leyendas = [];
  if (c.transparencia_fiscal) {
    leyendas.push('Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)',
      `IVA Contenido: $ ${plata(c.transparencia_fiscal.iva_contenido)}`,
      `Otros Impuestos Nacionales Indirectos: $ ${plata(c.transparencia_fiscal.otros_impuestos)}`);
  }
  if (c.leyenda_monotributo) leyendas.push(LEYENDA_MONOTRIBUTO);

  // Totales, leyendas, QR y CAE van juntos: si no entran, pasan a otra hoja.
  let y = pdf.lastAutoTable.finalY + 6;
  const alto = totales.length * 5 + 52;
  if (y + alto > 285) { pdf.addPage(); y = 20; }
  pdf.setTextColor(20, 24, 28);
  pdf.setFontSize(9.5);
  for (const [nombre, valor] of totales) {
    pdf.setFont('helvetica', nombre === 'TOTAL' ? 'bold' : 'normal');
    pdf.text(nombre, 140, y);
    pdf.text(`$ ${plata(valor)}`, ANCHO, y, { align: 'right' });
    y += 5;
  }
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  if (leyendas.length) {
    const partes = leyendas.flatMap((t) => pdf.splitTextToSize(t, ANCHO - MARGEN));
    pdf.text(partes, MARGEN, y + 2);
    y += partes.length * 4 + 4;
  }

  const pie = Math.max(y + 3, 250);
  dibujarQr(pdf, textoQr(c), MARGEN, pie, 32);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text(`CAE Nº: ${c.cae}`, ANCHO, pie + 8, { align: 'right' });
  pdf.text(`Vencimiento del CAE: ${dia(c.cae_vence)}`, ANCHO, pie + 14, { align: 'right' });
  pdf.text('Comprobante autorizado', MARGEN + 37, pie + 8);

  const paginas = pdf.internal.getNumberOfPages();
  for (let p = 1; p <= paginas; p += 1) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(94, 109, 115);
    pdf.text(`Página ${p} de ${paginas}`, ANCHO, 292, { align: 'right' });
    if (c.entorno === 'prueba') {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(177, 48, 54);
      pdf.text('PRUEBA · SIN VALIDEZ FISCAL', MARGEN, 292);
    }
  }
  return pdf;
}

export const nombreArchivo = (c) => `${c.nombre} ${c.numero_completo}`
  .normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.pdf';
