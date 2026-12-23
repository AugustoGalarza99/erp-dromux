import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { dibujarLogo } from '../../../compartido/utilidades/pdfLogo.js';
import { unidadDeCarga } from '../compartido/unidadCarga.js';

const quantity = (value) =>
  Number(value ?? 0).toLocaleString('es-AR', { maximumFractionDigits: 6 });
const shortDate = (value) => new Date(value).toLocaleDateString('es-AR');
const STATUS = {
  pendiente: 'En cola',
  en_proceso: 'En proceso',
  terminada: 'Completada',
  cancelada: 'Cancelada',
};

/*
 * Hoja de fabricación de una orden. «stages» son las órdenes de sus semielaborados (todos los
 * niveles) y «parent» la orden madre, cuando la orden es una etapa.
 */
export function buildProductionJobPdf(
  job, items, warehouses, companyName, settings = {}, { stages = [], parent = null, formula = null } = {},
) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const itemById = Object.fromEntries(items.map((item) => [item.id, item]));
  const nameOf = (id) => {
    const item = itemById[id];
    return item ? [item.code, item.name].filter(Boolean).join(' · ') : 'Insumo';
  };
  const unitOf = (id) => itemById[id]?.units?.symbol ?? '';
  // Lo que se carga puede ir en otra unidad que lo que sale (ej.: litros y kilos).
  const loadUnitOf = (order) => unidadDeCarga(order.load_unit, itemById[order.product_id]);
  const net = new Map();
  for (const event of job.production_job_events ?? []) {
    net.set(
      event.component_id,
      (net.get(event.component_id) ?? 0) +
        Number(event.quantity) * (event.kind === 'devolucion' ? -1 : 1),
    );
  }
  const snapshot = job.document_snapshot ?? {};
  const work = job.work_options ?? {};
  const code = snapshot.code ?? settings?.document_code ?? 'OP';
  const revision = snapshot.revision ?? settings?.revision ?? '01';
  const margin = { left: 12, right: 12, bottom: 18 };
  const style = {
    theme: 'grid',
    margin,
    styles: { fontSize: 8, cellPadding: 1.9, lineColor: [100, 115, 120], lineWidth: 0.15 },
    headStyles: { fillColor: [225, 232, 233], textColor: [20, 35, 40], fontStyle: 'bold' },
  };

  // Encabezado: logo y empresa a la izquierda; documento y producto a la derecha.
  pdf.setDrawColor(90, 105, 110);
  pdf.rect(12, 12, 186, 34);
  pdf.line(76, 12, 76, 46);
  const hasLogo = dibujarLogo(pdf, settings?.logo_data, {
    x: 16, y: 14, maxWidth: 56, maxHeight: 23, align: 'center',
  });
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(hasLogo ? 8 : 13);
  const company = pdf.splitTextToSize(companyName || 'Empresa', 56).slice(0, hasLogo ? 2 : 3);
  pdf.text(company, 44, hasLogo ? 41 : 27, { align: 'center' });
  pdf.setFontSize(13);
  pdf.text(`ORDEN DE PRODUCCIÓN Nº ${job.number ?? ''}`, 81, 20);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.text(
    pdf.splitTextToSize(`${code}  |  Revisión ${revision}  |  Fórmula ${job.formula_version}`, 112),
    81,
    25.5,
  );
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text(pdf.splitTextToSize(nameOf(job.product_id), 112).slice(0, 2), 81, 32.5);
  if (job.parent_number != null) {
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'normal');
    const forProduct = parent ? ` (${itemById[parent.product_id]?.name ?? 'producto'})` : '';
    const text = pdf.splitTextToSize(`Etapa de la orden Nº ${job.parent_number}${forProduct}`, 110);
    pdf.text(text.length > 1 ? `${text[0]}…` : text[0], 81, 43);
  }

  autoTable(pdf, {
    ...style,
    startY: 49,
    body: [
      [
        'Fecha de la orden',
        shortDate(job.created_at),
        'Fecha prevista',
        job.due_on ? shortDate(`${job.due_on}T12:00:00`) : '—',
      ],
      [
        loadUnitOf(job) === unitOf(job.product_id) ? 'Cantidad a fabricar' : 'Cantidad a cargar',
        `${quantity(job.planned_quantity)} ${loadUnitOf(job)}`,
        'Factor de rendimiento',
        quantity(job.yield_factor ?? 1),
      ],
      [
        'Salida esperada',
        `${quantity(job.expected_output ?? job.planned_quantity)} ${unitOf(job.product_id)}`,
        'Salida real',
        job.actual_quantity == null
          ? '________________'
          : `${quantity(job.actual_quantity)} ${unitOf(job.product_id)}`,
      ],
      [
        'Depósito',
        warehouses.find((entry) => entry.id === job.warehouse_id)?.name ?? 'Depósito',
        'Lote',
        job.output_lot || '________________',
      ],
      ['Estado', { content: STATUS[job.status] ?? '', colSpan: 3 }],
    ],
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 34 },
      1: { cellWidth: 59 },
      2: { fontStyle: 'bold', cellWidth: 38 },
      3: { cellWidth: 55 },
    },
  });

  const sectionTitle = (text) => {
    let y = pdf.lastAutoTable.finalY + 7;
    if (y > 262) {
      pdf.addPage();
      y = 18;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(text, 12, y);
    return y + 2;
  };
  const checkbox = (column) => (cell) => {
    if (cell.section === 'body' && cell.column.index === column && cell.cell.colSpan === 1)
      pdf.rect(cell.cell.x + 3, cell.cell.y + (cell.cell.height - 3.5) / 2, 3.5, 3.5);
  };

  // Etapas: primero las de más abajo, porque se necesitan antes.
  const numberOf = new Map([[job.id, job.number], ...stages.map((entry) => [entry.id, entry.number])]);
  if (stages.length) {
    autoTable(pdf, {
      ...style,
      startY: sectionTitle('ETAPAS: SEMIELABORADOS A FABRICAR (en este orden)'),
      head: [['N', 'OK', 'ORDEN', 'SEMIELABORADO', 'PARA ORDEN', 'A FABRICAR', 'OBTENIDO']],
      body: [...stages]
        .sort((a, b) => b.level - a.level || a.number - b.number)
        .map((stage, index) => [
          index + 1,
          '',
          `Nº ${stage.number}`,
          nameOf(stage.product_id),
          `Nº ${numberOf.get(stage.parent_id) ?? stage.parent_number ?? ''}`,
          `${quantity(stage.planned_quantity)} ${loadUnitOf(stage)}`,
          stage.status === 'cancelada'
            ? 'Cancelada'
            : stage.actual_quantity == null
              ? ''
              : `${quantity(stage.actual_quantity)} ${unitOf(stage.product_id)}`,
        ]),
      columnStyles: {
        0: { cellWidth: 9 },
        1: { cellWidth: 10 },
        2: { cellWidth: 17 },
        3: { cellWidth: 74 },
        4: { cellWidth: 22 },
        5: { cellWidth: 27 },
        6: { cellWidth: 27 },
      },
      didDrawCell: checkbox(1),
    });
  }

  // Materiales de esta orden: materias primas e insumos separados de los semielaborados.
  const materials = [...(job.formula_snapshot ?? [])];
  for (const [id] of net)
    if (!materials.some((line) => line.component_id === id))
      materials.push({ component_id: id, quantity: 0 });
  const isSemi = (line) => itemById[line.component_id]?.item_type === 'semielaborado';
  // Si la fórmula tiene procesos, se agrupa por proceso. Las cantidades de la orden son el total
  // por componente: se reparten en la proporción de cada proceso, así la suma de los procesos
  // siempre da lo previsto, y lo que ya no esté en ningún proceso va a «Otros materiales».
  const processes = [...(formula?.processes ?? [])].sort((a, b) => a.position - b.position);
  const byProcess = Boolean(formula?.uses_processes && processes.length);
  let groups;
  if (byProcess) {
    const totalOf = new Map();
    for (const process of processes)
      for (const line of process.lines)
        totalOf.set(line.component_id, (totalOf.get(line.component_id) ?? 0) + Number(line.quantity));
    const plannedOf = new Map(materials.map((line) => [line.component_id, Number(line.quantity)]));
    const placed = new Set();
    groups = processes.map((process) => {
      const lines = [...process.lines]
        .sort((a, b) => a.position - b.position)
        .filter((line) => plannedOf.has(line.component_id))
        .map((line) => {
          placed.add(line.component_id);
          const total = totalOf.get(line.component_id);
          return {
            component_id: line.component_id,
            quantity: total > 0 ? (plannedOf.get(line.component_id) * Number(line.quantity)) / total : 0,
            // Parte del total que le toca a este proceso: se usa también para la cantidad real.
            share: total > 0 ? Number(line.quantity) / total : 0,
          };
        });
      return [`PROCESO ${process.position}: ${process.name}`.toUpperCase(), lines, process.instructions];
    });
    const rest = materials.filter((line) => !placed.has(line.component_id));
    if (rest.length) groups.push(['OTROS MATERIALES', rest, '']);
    groups = groups.filter(([, lines]) => lines.length);
  } else {
    groups = [
      ['MATERIAS PRIMAS E INSUMOS', materials.filter((line) => !isSemi(line))],
      ['SEMIELABORADOS', materials.filter(isSemi)],
    ].filter(([, lines]) => lines.length);
  }
  const showTitles = byProcess || groups.some(([name]) => name === 'SEMIELABORADOS');
  const stageOf = new Map(stages
    .filter((stage) => stage.parent_id === job.id)
    .map((stage) => [stage.product_id, stage.number]));
  let position = 0;
  const rows = groups.flatMap(([title, lines, instructions]) => [
    ...(showTitles
      ? [[{ content: title, colSpan: 7, styles: { fontStyle: 'bold', fillColor: [243, 246, 247] } }]]
      : []),
    ...(byProcess && instructions
      ? [[{ content: instructions, colSpan: 7, styles: { fontStyle: 'italic' } }]]
      : []),
    ...lines.map((line) => {
      position += 1;
      const from = stageOf.get(line.component_id);
      return [
        position,
        '',
        `${nameOf(line.component_id)}${from ? ` (orden Nº ${from})` : ''}`,
        quantity(line.quantity),
        unitOf(line.component_id),
        net.has(line.component_id)
          ? quantity(net.get(line.component_id) * (line.share ?? 1))
          : '',
        '',
      ];
    }),
  ]);
  autoTable(pdf, {
    ...style,
    startY: sectionTitle('MATERIALES DE ESTA ORDEN'),
    head: [['N', 'OK', 'MATERIAL / INSUMO', 'PREVISTO', 'UNIDAD', 'REAL', 'OBSERVACIONES']],
    body: rows,
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 10 },
      2: { cellWidth: 70 },
      3: { cellWidth: 23 },
      4: { cellWidth: 16 },
      5: { cellWidth: 22 },
      6: { cellWidth: 35 },
    },
    didDrawCell: checkbox(1),
  });
  // El envasado solo aparece si la orden lo detalla: hay rubros que no envasan.
  if ((work.packaging ?? []).length) {
    autoTable(pdf, {
      ...style,
      startY: pdf.lastAutoTable.finalY + 5,
      // Entera en una hoja: que no quede el título separado de sus filas.
      pageBreak: 'avoid',
      head: [['ENVASADO', 'CAPACIDAD', 'ENVASES PREVISTOS', 'ENVASES REALES']],
      body: work.packaging.map((entry) => [
        entry.name,
        `${quantity(entry.capacity)} ${entry.unit}`,
        quantity(entry.count),
        entry.actual_count == null ? '' : quantity(entry.actual_count),
      ]),
    });
  }
  // Controles que la empresa eligió, copiados en la orden al crearla: se anotan a mano.
  const checks = snapshot.controles ?? [];
  if (checks.length) {
    autoTable(pdf, {
      ...style,
      startY: pdf.lastAutoTable.finalY + 5,
      pageBreak: 'avoid',
      head: [['CONTROL', 'UNIDAD', 'REFERENCIA', 'VALOR MEDIDO']],
      body: checks.map((check) => [check.nombre, check.unidad || '', check.referencia || '', '']),
      columnStyles: {
        0: { cellWidth: 70 },
        1: { cellWidth: 22 },
        2: { cellWidth: 44 },
        3: { cellWidth: 50 },
      },
      styles: { ...style.styles, minCellHeight: 9, valign: 'middle' },
    });
  }
  const labels = snapshot.labels ?? settings?.observation_labels ?? [];
  const controls = labels.map((label) => [label, work.observations?.[label] || '']);
  controls.push(['Observaciones del proceso', job.note || '']);
  if (job.variance_note) controls.push(['Diferencias frente a lo previsto', job.variance_note]);
  autoTable(pdf, {
    ...style,
    startY: pdf.lastAutoTable.finalY + 5,
    pageBreak: 'avoid',
    head: [['CONTROL / OBSERVACIÓN', 'RESULTADO / DETALLE']],
    body: controls,
    margin: { ...margin, bottom: 30 },
    columnStyles: { 0: { cellWidth: 60 }, 1: { cellWidth: 126 } },
    styles: { ...style.styles, minCellHeight: 12 },
  });
  let y = pdf.lastAutoTable.finalY + 12;
  if (y > 280) {
    pdf.addPage();
    y = 24;
  }
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text('Elaborado por: ____________________   Verificado por: ____________________', 12, y);
  for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
    pdf.setPage(page);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.text(`Orden Nº ${job.number ?? ''} - Página ${page} de ${pdf.getNumberOfPages()}`, 198, 289, {
      align: 'right',
    });
  }
  return pdf;
}

export function downloadProductionJobPdf(job, items, warehouses, companyName, settings, family) {
  buildProductionJobPdf(job, items, warehouses, companyName, settings, family).save(
    `orden-produccion-${job.number ?? 'documento'}.pdf`,
  );
}
