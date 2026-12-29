import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Insignia from '../../../compartido/componentes/Insignia';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { leerHojaExcel } from '../../../compartido/utilidades/excel';
import { friendlyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { listCustomers } from '../compartido/sales';
import { saveCustomer } from './clientes';
import { MAXIMO_FILAS, importarClientes, leerFilas, revisarFilas } from './importacionClientes';

const ESTADOS = { error: ['urgente', 'Corregir'], nuevo: ['bien', 'Se crea'], repetido: ['', 'Ya está'] };
const ORDEN = { error: 0, nuevo: 1, repetido: 2 };

export default function ImportarClientes({ contexto, onImportado, onCerrar }) {
  const { activeCompanyId } = useAuth();
  const input = useRef(null);
  const [archivo, setArchivo] = useState('');
  const [filas, setFilas] = useState([]);
  const [resultado, setResultado] = useState(null);
  const [avance, setAvance] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function elegirArchivo(file) {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    setFilas([]);
    setResultado(null);
    setArchivo(file.name);
    try {
      const leidas = leerFilas(await leerHojaExcel(file));
      if (!leidas.length || leidas.length > MAXIMO_FILAS) {
        throw new Error(`El archivo debe tener entre 1 y ${MAXIMO_FILAS} filas con datos.`);
      }
      // Se vuelve a leer la lista de clientes: otra persona pudo haber cargado alguno.
      const existentes = await listCustomers(activeCompanyId);
      setFilas(revisarFilas(leidas, { ...contexto, existentes }));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function confirmar() {
    setBusy(true);
    try {
      const hecho = await importarClientes(
        filas,
        (datos) => saveCustomer(activeCompanyId, null, datos),
        (van, total) => setAvance(`${van} de ${total}`),
      );
      setResultado(hecho);
      await onImportado();
      if (!hecho.cortado && !hecho.fallas.length) {
        notifySuccess('Importación completada', contar(hecho.creados, 'cliente creado.', 'clientes creados.'));
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
      setAvance('');
    }
  }

  const cuantas = (estado) => filas.filter((fila) => fila.estado === estado).length;
  const errores = cuantas('error');
  const nuevas = cuantas('nuevo');
  const listo = nuevas > 0 && !errores && !resultado;
  const ordenadas = [...filas].sort((a, b) => ORDEN[a.estado] - ORDEN[b.estado] || a.number - b.number);

  return (
    <Dialogo
      abierto
      ancho
      titulo="Importar clientes desde Excel"
      onCerrar={onCerrar}
      ocupado={busy}
      pasos={['Elegir el archivo', 'Revisar y confirmar']}
      paso={filas.length ? 1 : 0}
      pie={(
        <>
          <Boton onClick={onCerrar} disabled={busy}>{resultado ? 'Cerrar' : 'Cancelar'}</Boton>
          {!resultado && (
            <Boton variante="principal" onClick={confirmar} cargando={busy} disabled={!listo}>
              {avance ? `Creando ${avance}` : listo ? `Crear ${contar(nuevas, 'cliente', 'clientes')}` : 'Confirmar'}
            </Boton>
          )}
        </>
      )}
    >
      <div className="dx-grupo">
        <a className="dx-boton" href="/plantillas/importacion-clientes.xlsx" download>
          <Download size={17} aria-hidden="true" /> Descargar plantilla
        </a>
        <Boton onClick={() => input.current?.click()} disabled={busy}>
          <Upload size={17} aria-hidden="true" /> Elegir archivo .xlsx
        </Boton>
        <input ref={input} type="file" accept=".xlsx" hidden disabled={busy}
          onChange={(event) => elegirArchivo(event.target.files?.[0])} />
      </div>
      <p className="dx-nota">
        Solo «nombre» es obligatorio. Se crean clientes nuevos; los que ya están no se modifican.
        Hasta {MAXIMO_FILAS} filas.
        {contexto.autoriza
          ? ' En «listas_precios» podés poner varias separadas por punto y coma; la primera es la principal.'
          : ' Dejá vacías las columnas desde «tipo_cliente» en adelante: las completa quien autoriza.'}
      </p>
      {error && <p role="alert" className="vta-aviso">{error}</p>}
      {resultado && (
        <p role="status" className="vta-confirmar">
          {contar(resultado.creados, 'cliente creado', 'clientes creados')}.
          {resultado.repetidos > 0 && ` ${contar(resultado.repetidos, 'ya estaba', 'ya estaban')}.`}
          {resultado.fallas.length > 0 && ` ${contar(resultado.fallas.length, 'fila no se pudo crear', 'filas no se pudieron crear')}.`}
          {resultado.cortado && ' Se cortó la conexión: volvé a elegir el mismo archivo para completar; no se duplica.'}
        </p>
      )}
      {resultado?.fallas.length > 0 && (
        <Tabla clave="number" filas={resultado.fallas}
          columnas={[
            { clave: 'number', titulo: 'Fila', render: (f) => `Fila ${f.number}` },
            { clave: 'message', titulo: 'Qué pasó' },
          ]} />
      )}
      {filas.length > 0 && !resultado && (
        <>
          <p role="status">
            <FileSpreadsheet size={17} aria-hidden="true" /> <strong>{archivo}</strong> ·{' '}
            {contar(nuevas, 'nuevo', 'nuevos')} · {contar(cuantas('repetido'), 'ya está', 'ya están')} ·{' '}
            {contar(errores, 'con error', 'con errores')}
          </p>
          {errores > 0 && (
            <p role="alert" className="vta-aviso">Corregí las filas marcadas en Excel y volvé a elegir el archivo.</p>
          )}
          <Tabla
            key={archivo}
            clave="number"
            filas={ordenadas}
            columnas={[
              { clave: 'nombre', titulo: 'Nombre', render: (f) => f.data.nombre || '—' },
              { clave: 'fila', titulo: 'Fila', render: (f) => f.number },
              { clave: 'documento', titulo: 'Documento', render: (f) => f.data.documento || '—' },
              { clave: 'estado', titulo: 'Estado', render: (f) => <Insignia estado={ESTADOS[f.estado][0]}>{ESTADOS[f.estado][1]}</Insignia> },
              { clave: 'mensaje', titulo: 'Detalle', render: (f) => f.mensaje || '—' },
            ]}
          />
        </>
      )}
    </Dialogo>
  );
}
