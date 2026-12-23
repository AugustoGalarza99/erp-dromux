import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import Boton from '../../../../compartido/componentes/Boton';
import Dialogo from '../../../../compartido/componentes/Dialogo';
import Tabla from '../../../../compartido/componentes/Tabla';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../../compartido/contextos/AuthContext';
import { leerHojaExcel } from '../../../../compartido/utilidades/excel';
import { friendlyError, notifyError, notifySuccess } from '../../../../compartido/utilidades/notifications';
import { supabase } from '../../../../compartido/utilidades/supabase';
import { mapWorkbookRows, normalizeRows, typeLabels, validateLocalRows } from './itemImportSchema';
import { refreshSupplierData } from '../../../compras/compartido/supplierUi';
import { buscarNombreExistente, completarCodigos } from '../items';
import { contar, segunCantidad } from '../../../../compartido/utilidades/plural';
import { dinero } from '../../../../compartido/utilidades/formato';

export default function ItemImport({ onClose }) {
  const { activeCompanyId, can, role, planIncluye } = useAuth();
  const queryClient = useQueryClient();
  const input = useRef(null);
  const [rows, setRows] = useState([]);
  const [normalizadas, setNormalizadas] = useState([]);
  const [preview, setPreview] = useState([]);
  const [issues, setIssues] = useState([]);
  const [filename, setFilename] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const currentCompany = useRef(activeCompanyId);
  currentCompany.current = activeCompanyId;

  useEffect(() => {
    setRows([]);
    setPreview([]);
    setIssues([]);
    setError('');
    setFilename('');
  }, [activeCompanyId]);

  // Los precios de venta solo los carga el administrador con Ventas activo: se avisa antes de enviar.
  const priceIssues = (parsed) => {
    if (role === 'administrador' && can('ventas', 'editar')) return [];
    const reason = planIncluye('ventas')
      ? 'solo un administrador puede cargar precios de venta'
      : 'tu empresa no tiene activado Ventas';
    return parsed
      .filter(({ data }) => String(data.precio_venta_ars ?? '').trim())
      .map((row) => ({
        number: row.number,
        message: `precio_venta_ars: dejalo vacío (${reason})`,
      }));
  };

  // Las filas sin código reciben uno automático; si el nombre ya existe se rechazan para no duplicar.
  const conCodigos = async (companyId, filas, origen) => {
    const repetido = await buscarNombreExistente(
      companyId,
      filas.filter((fila) => !fila.codigo).map((fila) => fila.nombre),
    );
    if (repetido) {
      const posicion = filas.findIndex((fila) => !fila.codigo && fila.nombre === repetido);
      throw new Error(`Fila ${origen[posicion]?.number}: ya existe una ficha llamada ${repetido}.`);
    }
    const codigos = await completarCodigos(companyId, filas);
    return filas.map((fila, indice) => ({ ...fila, codigo: codigos[indice] }));
  };

  const pickFile = async (file) => {
    if (!file || busy) return;
    const companyId = activeCompanyId;
    setBusy(true);
    setError('');
    setIssues([]);
    setRows([]);
    setPreview([]);
    setFilename(file.name);
    try {
      const parsed = mapWorkbookRows(await leerHojaExcel(file));
      if (currentCompany.current !== companyId) return;
      if (!parsed.length || parsed.length > 200) {
        throw new Error('El archivo debe tener entre 1 y 200 filas con datos.');
      }
      const localIssues = [...validateLocalRows(parsed), ...priceIssues(parsed)];
      setIssues(localIssues);
      setRows(parsed);
      if (!localIssues.length) {
        const filas = await conCodigos(companyId, normalizeRows(parsed), parsed);
        const { data, error: validationError } = await supabase.rpc('preview_item_import', {
          p_company: companyId,
          p_rows: filas,
        });
        if (currentCompany.current !== companyId) return;
        if (validationError) {
          const message = validationError.message?.replace(/Fila (\d+):/g, (match, number) => {
            const excelRow = parsed[Number(number) - 2]?.number;
            return excelRow ? `Fila ${excelRow}:` : match;
          });
          throw { ...validationError, message };
        }
        setNormalizadas(filas);
        setPreview(data ?? []);
      }
    } catch (err) {
      if (currentCompany.current === companyId) setError(friendlyError(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const confirm = async () => {
    if (busy || !rows.length || issues.length || error) return;
    setBusy(true);
    setError('');
    try {
      const { data, error: importError } = await supabase.rpc('import_items', {
        p_company: activeCompanyId,
        p_rows: normalizadas,
      });
      if (importError) throw importError;
      await refreshSupplierData(queryClient);
      notifySuccess('Importación completada', contar(data, 'ficha creada.', 'fichas creadas.'));
      onClose();
    } catch (err) {
      setError(notifyError(err));
    } finally {
      setBusy(false);
    }
  };

  const listo = rows.length > 0 && !issues.length && !error && preview.length === rows.length;
  const filas = rows.map(({ number, data }, index) => ({ number, data, index }));

  return (
    <Dialogo
      abierto
      ancho
      titulo="Importar desde Excel"
      onCerrar={onClose}
      ocupado={busy}
      pasos={['Elegir el archivo', 'Revisar y confirmar']}
      paso={listo ? 1 : 0}
      pie={(
        <>
          <Boton onClick={onClose} disabled={busy}>Cancelar</Boton>
          <Boton variante="principal" onClick={confirm} cargando={busy} disabled={!listo}>
            {rows.length ? `Confirmar importación (${rows.length})` : 'Confirmar importación'}
          </Boton>
        </>
      )}
    >
      <div className="stk-acciones">
        <a className="dx-boton" href="/plantillas/importacion-items.xlsx" download>
          <Download size={17} aria-hidden="true" /> Descargar plantilla
        </a>
        <Boton onClick={() => input.current?.click()} disabled={busy}>
          <Upload size={17} aria-hidden="true" /> {busy ? 'Procesando…' : 'Elegir archivo .xlsx'}
        </Boton>
        <input
          ref={input}
          type="file"
          accept=".xlsx"
          hidden
          disabled={busy}
          onChange={(event) => pickFile(event.target.files?.[0])}
        />
      </div>
      <details className="stk-plegado">
        <summary>Cómo completar la plantilla</summary>
        <p className="dx-nota">
          Reemplazá las filas de ejemplo. La columna codigo es opcional: si queda vacía se genera sola.
          Usá códigos de unidad y categoría existentes. Proveedor y tipo de dólar se identifican por su
          nombre exacto. Un costo en dólares requiere un tipo de dólar con cotización vigente; si
          completás ambos costos, se usa el de dólares. Se admiten importes como $16.500,50 y 16500.50.
          Máximo 200 filas. La importación crea fichas: el stock inicial se carga con entradas.
        </p>
      </details>
      {error && <p role="alert" className="stk-error">{error}</p>}
      {rows.length > 0 && (
        <>
          <p role="status">
            <FileSpreadsheet size={17} aria-hidden="true" /> <strong>{filename}</strong> · {contar(rows.length, 'fila', 'filas')}
          </p>
          {issues.length ? (
            <>
              <p role="alert" className="stk-error">
                Hay {contar(issues.length, 'error', 'errores')}. Corregilos en Excel y volvé a elegir el archivo.
              </p>
              <Tabla
                clave="clave"
                filas={issues.map((issue, index) => ({ ...issue, clave: index }))}
                columnas={[
                  { clave: 'number', titulo: 'Fila', render: (issue) => `Fila ${issue.number}` },
                  { clave: 'message', titulo: 'Qué corregir' },
                ]}
              />
            </>
          ) : error ? (
            <p className="dx-nota">Corregí el problema indicado y volvé a elegir el archivo para validarlo.</p>
          ) : listo && (
            <>
              <p className="stk-aviso">
                Al confirmar se {segunCantidad(rows.length, 'crea', 'crean')} {contar(rows.length, 'ficha', 'fichas')} juntas.
                Las filas con proveedor lo dejan como principal.
              </p>
              <Tabla
                clave="number"
                filas={filas}
                columnas={[
                  { clave: 'nombre', titulo: 'Nombre', render: ({ data }) => data.nombre },
                  { clave: 'fila', titulo: 'Fila', render: ({ number }) => number },
                  { clave: 'codigo', titulo: 'Código', render: ({ data, index }) => data.codigo || normalizadas[index]?.codigo },
                  { clave: 'tipo', titulo: 'Tipo', render: ({ data }) => typeLabels[data.tipo] },
                  { clave: 'proveedor', titulo: 'Proveedor', render: ({ data }) => data.proveedor || 'Sin proveedor' },
                  { clave: 'usd', titulo: 'Costo USD', numero: true, render: ({ data }) => (data.costo_usd === '' ? '—' : dinero(data.costo_usd, { moneda: 'USD' })) },
                  { clave: 'dolar', titulo: 'Tipo de dólar', render: ({ data }) => data.tipo_dolar || '—' },
                  { clave: 'pesos', titulo: 'Costo en pesos', numero: true, render: ({ index }) => (preview[index]?.cost_ars == null ? 'Sin costo' : dinero(preview[index].cost_ars)) },
                  { clave: 'stock', titulo: 'Stock', render: ({ data }) => (data.stock_infinito.toUpperCase() === 'SI' ? 'Infinito' : 'Controlado') },
                ]}
              />
            </>
          )}
        </>
      )}
    </Dialogo>
  );
}
