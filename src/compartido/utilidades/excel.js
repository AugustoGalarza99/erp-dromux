/*
 * Excel sin librerías pesadas. leerHojaExcel lee la primera hoja de un .xlsx y devuelve [{ number, values: { A: '…' }, numericColumns }].
 * El lector de archivos comprimidos se carga recién cuando hace falta.
 */
async function loadZip() {
  if (window.JSZip) return window.JSZip;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/jszip.min.js';
    script.onload = resolve;
    script.onerror = () =>
      reject(new Error('No se pudo abrir el lector de Excel. Recargá la página.'));
    document.head.appendChild(script);
  });
  return window.JSZip;
}

export async function leerHojaExcel(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 2_000_000) {
    throw new Error('Seleccioná un archivo .xlsx de hasta 2 MB.');
  }
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(file);
  const xml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  if (!xml) throw new Error('No se encontró la primera hoja del archivo Excel.');
  const parse = (value) => {
    const document = new DOMParser().parseFromString(value, 'application/xml');
    if (document.querySelector('parsererror'))
      throw new Error('El archivo Excel no se puede leer.');
    return document;
  };
  const sharedXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  const strings = sharedXml
    ? [...parse(sharedXml).getElementsByTagNameNS('*', 'si')].map((node) =>
        [...node.getElementsByTagNameNS('*', 't')].map((text) => text.textContent).join(''),
      )
    : [];
  const document = parse(xml);
  const rows = [
    ...(document.getElementsByTagNameNS('*', 'sheetData')[0]?.getElementsByTagNameNS('*', 'row') ??
      []),
  ];
  return rows.map((row) => {
    const values = {};
    const numericColumns = [];
    for (const cell of row.getElementsByTagNameNS('*', 'c')) {
      const col = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
      if (!col) continue;
      const type = cell.getAttribute('t');
      if (!type || type === 'n') numericColumns.push(col);
      const raw = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? '';
      values[col] =
        type === 's'
          ? (strings[Number(raw)] ?? '')
          : type === 'inlineStr'
            ? (cell.getElementsByTagNameNS('*', 'is')[0]?.textContent ?? '')
            : raw;
    }
    return { number: Number(row.getAttribute('r')), values, numericColumns };
  });
}

/* ---------- Escribir un .xlsx ---------- */

const escaparXml = (texto) => String(texto)
  // Los caracteres de control no son válidos en XML y romperían el archivo.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const letraColumna = (indice) => {
  let letras = '';
  for (let n = indice + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letras = String.fromCharCode(65 + ((n - 1) % 26)) + letras;
  }
  return letras;
};

/* Número de estilo de cada tipo de columna, según styles.xml de abajo. */
const ESTILOS = { dinero: 2, fecha: 3, cantidad: 4 };

function celda(referencia, valor, tipo, titulo) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (!titulo && tipo === 'fecha') {
    // Excel guarda las fechas como días desde el 30/12/1899.
    const dias = (Date.parse(`${valor}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000;
    return `<c r="${referencia}" s="${ESTILOS.fecha}"><v>${dias}</v></c>`;
  }
  if (!titulo && tipo && tipo !== 'texto' && Number.isFinite(Number(valor))) {
    const estilo = ESTILOS[tipo] ? ` s="${ESTILOS[tipo]}"` : '';
    return `<c r="${referencia}"${estilo}><v>${Number(valor)}</v></c>`;
  }
  // Texto escrito dentro de la celda: Excel no lo interpreta como fórmula.
  return `<c r="${referencia}" t="inlineStr"${titulo ? ' s="1"' : ''}><is><t xml:space="preserve">${escaparXml(valor)}</t></is></c>`;
}

function hojaXml({ columnas, filas }) {
  const renglon = (valores, numero, titulo) => `<row r="${numero}">${valores.map((valor, i) =>
    celda(`${letraColumna(i)}${numero}`, valor, columnas[i]?.tipo, titulo)).join('')}</row>`;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho ?? 16}" customWidth="1"/>`).join('')}</cols>`
    + '<sheetData>' + renglon(columnas.map((c) => c.titulo), 1, true)
    + filas.map((fila, i) => renglon(fila, i + 2, false)).join('') + '</sheetData></worksheet>';
}

const ESTILOS_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.######"/></numFmts>'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
  + '<cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="4" applyNumberFormat="1"/>'
  + '<xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>';

/* Arma el contenido del archivo. hojas: [{ nombre, columnas: [{ titulo, tipo, ancho }], filas: [[…]] }] */
export function partesExcel(hojas) {
  const cabecera = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const paquete = 'http://schemas.openxmlformats.org/package/2006';
  const oficina = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const tipoHoja = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const partes = {
    '[Content_Types].xml': `${cabecera}<Types xmlns="${paquete}/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/xl/workbook.xml" ContentType="${tipoHoja}.sheet.main+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="${tipoHoja}.styles+xml"/>`
      + hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipoHoja}.worksheet+xml"/>`).join('')
      + '</Types>',
    '_rels/.rels': `${cabecera}<Relationships xmlns="${paquete}/relationships">`
      + `<Relationship Id="rId1" Type="${oficina}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${cabecera}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${oficina}"><sheets>`
      + hojas.map((h, i) => `<sheet name="${escaparXml(h.nombre.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + '</sheets></workbook>',
    'xl/_rels/workbook.xml.rels': `${cabecera}<Relationships xmlns="${paquete}/relationships">`
      + hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${oficina}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${hojas.length + 1}" Type="${oficina}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': ESTILOS_XML,
  };
  hojas.forEach((hoja, i) => { partes[`xl/worksheets/sheet${i + 1}.xml`] = hojaXml(hoja); });
  return partes;
}

export async function descargarExcel(nombreArchivo, hojas) {
  const JSZip = await loadZip();
  const zip = new JSZip();
  for (const [ruta, contenido] of Object.entries(partesExcel(hojas))) zip.file(ruta, contenido);
  const archivo = await zip.generateAsync({
    type: 'blob', compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const direccion = URL.createObjectURL(archivo);
  const enlace = document.createElement('a');
  enlace.href = direccion;
  enlace.download = nombreArchivo;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(direccion), 1000);
}
