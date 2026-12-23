/*
 * Lee la primera hoja de un .xlsx. Devuelve [{ number, values: { A: '…' }, numericColumns }].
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
