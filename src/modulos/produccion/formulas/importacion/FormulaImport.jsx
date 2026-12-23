import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import Boton from '../../../../compartido/componentes/Boton';
import Datos from '../../../../compartido/componentes/Datos';
import Dialogo from '../../../../compartido/componentes/Dialogo';
import Filtros from '../../../../compartido/componentes/Filtros';
import Insignia from '../../../../compartido/componentes/Insignia';
import ListPager, { usePagedList } from '../../../../compartido/componentes/ListPager';
import { useAuth } from '../../../../compartido/contextos/AuthContext';
import { leerHojaExcel } from '../../../../compartido/utilidades/excel';
import { cantidad as formatoCantidad } from '../../../../compartido/utilidades/formato';
import { friendlyError, notifySuccess } from '../../../../compartido/utilidades/notifications';
import { contar } from '../../../../compartido/utilidades/plural';
import { guardarFormula, leerCatalogo } from './guardarImportacion';
import { clave, filasDeHoja, MAX_FILAS, revisarImportacion } from './formulaImportSchema';

const ESTADOS = {
  error: { nombre: 'Con errores', insignia: 'urgente', orden: 0 },
  cambia: { nombre: 'Ya existe y cambia', insignia: 'atencion', orden: 1 },
  nueva: { nombre: 'Nueva', insignia: 'bien', orden: 2 },
  igual: { nombre: 'Ya está igual', insignia: '', orden: 3 },
};
const RESULTADOS = {
  fallo: { nombre: 'No se guardó', insignia: 'urgente', orden: 0 },
  pendiente: { nombre: 'Sin guardar todavía', insignia: 'atencion', orden: 1 },
  guardada: { nombre: 'Guardada', insignia: 'bien', orden: 2 },
  salteada: { nombre: 'Sin tocar', insignia: '', orden: 3 },
};

/* Una fórmula en una línea; sus componentes y errores quedan plegados. */
function Fila({ formula, estado, detalle }) {
  const grupos = formula.procesos.length ? formula.procesos : [{ nombre: '', lineas: formula.lineas }];
  return (
    <li>
      <details>
        <summary>
          <span className="dx-fila-texto">
            <strong>{formula.codigo} · {formula.nombre}</strong>
            <small>
              {contar(formula.componentes.size, 'componente', 'componentes')}
              {formula.procesos.length > 0 && ` · ${contar(formula.procesos.length, 'proceso', 'procesos')}`}
              {formula.base ? ` · Carga ${formatoCantidad(formula.base, { unidad: formula.unidadCarga })}` : ''}
              {formula.base && formula.rendimiento
                ? ` · Factor ${formatoCantidad(formula.factor)} · Salen ${formatoCantidad((formula.base * formula.factor).toFixed(6), { unidad: formula.unidadSalida })}`
                : ''}
              {formula.errores.length > 0 && ` · Fila ${formula.errores[0].fila}: ${formula.errores[0].mensaje}`}
            </small>
          </span>
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
        </summary>
        <div className="formula-importar-detalle">
          {detalle && <p className="formula-error">{detalle}</p>}
          {formula.errores.length > 0 && (
            <ul className="formula-error">
              {formula.errores.map((error, indice) => (
                <li key={indice}>Fila {error.fila}: {error.mensaje}</li>
              ))}
            </ul>
          )}
          {grupos.map((grupo, indice) => (
            <div key={indice}>
              {grupo.nombre && <h3>{grupo.nombre}</h3>}
              {grupo.instrucciones && <p className="formula-importar-texto">{grupo.instrucciones}</p>}
              <ul>
                {grupo.lineas.map((linea) => (
                  <li key={linea.fila}>
                    {linea.nombre}: {linea.cantidad ? formatoCantidad(linea.cantidad) : '—'}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </details>
    </li>
  );
}

export default function FormulaImport({ onClose }) {
  const { activeCompanyId, user } = useAuth();
  const client = useQueryClient();
  const input = useRef(null);
  const detener = useRef(false);
  const empresa = useRef(activeCompanyId);
  empresa.current = activeCompanyId;
  const [archivo, setArchivo] = useState('');
  const [revision, setRevision] = useState(null);
  const [reemplazar, setReemplazar] = useState(false);
  const [resultados, setResultados] = useState(null);
  const [avance, setAvance] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [texto, setTexto] = useState('');
  const [filtro, setFiltro] = useState('todas');

  useEffect(() => {
    setRevision(null);
    setResultados(null);
    setArchivo('');
    setError('');
  }, [activeCompanyId]);

  // Aviso del navegador si se cierra la pestaña a mitad de la carga.
  useEffect(() => {
    if (!avance) return undefined;
    const avisar = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [avance]);

  const elegir = async (file) => {
    if (!file || busy) return;
    const companyId = activeCompanyId;
    setBusy(true);
    setError('');
    setRevision(null);
    setResultados(null);
    setReemplazar(false);
    setFiltro('todas');
    setTexto('');
    setArchivo(file.name);
    try {
      const filas = filasDeHoja(await leerHojaExcel(file));
      if (!filas.length || filas.length > MAX_FILAS) {
        throw new Error(`El archivo debe tener entre 1 y ${MAX_FILAS} renglones con datos.`);
      }
      const catalogo = await leerCatalogo(companyId);
      if (empresa.current === companyId) setRevision(revisarImportacion(filas, catalogo));
    } catch (motivo) {
      if (empresa.current === companyId) setError(friendlyError(motivo));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const formulas = revision?.formulas ?? [];
  const seGuarda = (formula) => formula.estado === 'nueva' || (reemplazar && formula.estado === 'cambia');
  const porGuardar = formulas.filter(seGuarda);
  const cuantas = (estado) => formulas.filter((formula) => formula.estado === estado).length;

  const importar = async () => {
    if (busy || !porGuardar.length) return;
    const companyId = activeCompanyId;
    const nuevos = Object.fromEntries(formulas.map((formula) => [
      formula.productId,
      { estado: seGuarda(formula) ? 'pendiente' : formula.estado === 'error' ? 'fallo' : 'salteada' },
    ]));
    detener.current = false;
    setBusy(true);
    setFiltro('todas');
    setTexto('');
    setResultados({ ...nuevos });
    let guardadas = 0;
    for (const [indice, formula] of porGuardar.entries()) {
      if (detener.current || empresa.current !== companyId) break;
      setAvance({ hecho: indice, total: porGuardar.length });
      try {
        await guardarFormula(companyId, formula);
        nuevos[formula.productId] = { estado: 'guardada' };
        guardadas += 1;
      } catch (motivo) {
        nuevos[formula.productId] = { estado: 'fallo', detalle: friendlyError(motivo) };
        // Sin conexión no tiene sentido seguir probando una por una.
        if (/fetch|network/i.test(motivo?.message ?? '')) {
          setError('Se cortó la conexión. Tocá Terminar, volvé a importar el mismo archivo y seguí: lo ya guardado no se repite.');
          break;
        }
      }
      setResultados({ ...nuevos });
    }
    setResultados({ ...nuevos });
    setAvance(null);
    await Promise.all(['production-formulas', 'production-items', 'product-costs'].map((llave) =>
      client.invalidateQueries({ queryKey: llave === 'production-formulas' ? [llave, user?.id, companyId] : [llave] })));
    setBusy(false);
    if (guardadas) {
      notifySuccess('Importación terminada', contar(guardadas, 'fórmula guardada.', 'fórmulas guardadas.'));
    }
  };

  const estadoDe = (formula) => (resultados
    ? RESULTADOS[resultados[formula.productId].estado]
    : ESTADOS[formula.estado]);
  const opciones = Object.entries(resultados ? RESULTADOS : ESTADOS)
    .map(([valor, { nombre }]) => ({
      valor,
      nombre,
      cantidad: formulas.filter((formula) =>
        (resultados ? resultados[formula.productId].estado : formula.estado) === valor).length,
    }))
    .filter((opcion) => opcion.cantidad > 0);
  const buscado = clave(texto);
  const visibles = formulas
    .filter((formula) => (filtro === 'todas'
      || (resultados ? resultados[formula.productId].estado : formula.estado) === filtro)
      && clave(`${formula.codigo} ${formula.nombre}`).includes(buscado))
    .sort((a, b) => estadoDe(a).orden - estadoDe(b).orden || a.nombre.localeCompare(b.nombre));
  const pager = usePagedList(visibles, { pageSize: 25, resetKey: `${texto}|${filtro}` });
  const sueltos = revision?.sueltos ?? [];

  return (
    <Dialogo
      abierto
      ancho
      titulo="Importar fórmulas desde Excel"
      onCerrar={onClose}
      ocupado={busy}
      pasos={['Elegir el archivo', 'Revisar y confirmar', 'Resultado']}
      paso={resultados ? 2 : revision ? 1 : 0}
      pie={resultados ? (
        busy
          ? <Boton onClick={() => { detener.current = true; }}>Detener</Boton>
          : <Boton variante="principal" onClick={onClose}>Terminar</Boton>
      ) : (
        <>
          <Boton onClick={onClose} disabled={busy}>Cancelar</Boton>
          <Boton variante="principal" onClick={importar} cargando={busy} disabled={!porGuardar.length}>
            {porGuardar.length
              ? `Guardar ${contar(porGuardar.length, 'fórmula', 'fórmulas')}`
              : 'Guardar fórmulas'}
          </Boton>
        </>
      )}
    >
      {!resultados && (
        <>
          <div className="formula-importar-acciones">
            <a className="dx-boton" href="/plantillas/importacion-formulas.xlsx" download>
              <Download size={17} aria-hidden="true" /> Descargar plantilla
            </a>
            <Boton onClick={() => input.current?.click()} disabled={busy}>
              <Upload size={17} aria-hidden="true" /> {busy ? 'Revisando…' : 'Elegir archivo .xlsx'}
            </Boton>
            <input ref={input} type="file" accept=".xlsx" hidden disabled={busy}
              onChange={(event) => elegir(event.target.files?.[0])} />
          </div>
          <details className="formula-importar-ayuda">
            <summary>Cómo completar la plantilla</summary>
            <p className="dx-nota">
              Va un renglón por cada material de cada fórmula, y el producto se repite en todos. Los
              productos y materiales tienen que estar cargados antes en Stock: se buscan por código o
              por nombre. La cantidad base alcanza con ponerla en un renglón. «unidad_carga» y
              «factor» son opcionales: se usan cuando se carga en una unidad y sale en otra.
              «proceso» e «instrucciones» también son opcionales. Los decimales van con coma o punto,
              sin separador de miles. Nada se guarda hasta que confirmes.
            </p>
          </details>
        </>
      )}
      {error && <p role="alert" className="formula-error">{error}</p>}
      {avance && (
        <p role="status">
          Guardando {avance.hecho + 1} de {avance.total}. No cierres esta ventana.
        </p>
      )}
      {revision && (
        <>
          <p>
            <FileSpreadsheet size={17} aria-hidden="true" /> <strong>{archivo}</strong> ·{' '}
            {contar(formulas.length, 'fórmula', 'fórmulas')}
          </p>
          {!resultados && (
            <Datos datos={[
              { nombre: 'Nuevas', valor: cuantas('nueva') },
              { nombre: 'Ya existen y cambian', valor: cuantas('cambia') },
              { nombre: 'Ya están iguales', valor: cuantas('igual') },
              { nombre: 'Con errores', valor: cuantas('error'), urgente: cuantas('error') > 0 },
            ]} />
          )}
          {!resultados && cuantas('cambia') > 0 && (
            <label className="dx-casilla">
              <input type="checkbox" checked={reemplazar} disabled={busy}
                onChange={(event) => setReemplazar(event.target.checked)} />
              Reemplazar las fórmulas que ya existen con las del archivo (si no, quedan como están)
            </label>
          )}
          {!resultados && cuantas('error') + sueltos.length > 0 && porGuardar.length > 0 && (
            <p className="dx-nota">
              Lo que tiene errores no se guarda. Podés corregirlo en Excel y volver a elegir el
              archivo: lo ya guardado no se repite.
            </p>
          )}
          {sueltos.length > 0 && (
            <details className="formula-importar-ayuda">
              <summary>{contar(sueltos.length, 'renglón sin fórmula', 'renglones sin fórmula')}</summary>
              <ul className="formula-error">
                {sueltos.slice(0, 100).map((entrada) => (
                  <li key={entrada.fila}>Fila {entrada.fila}: {entrada.mensaje}</li>
                ))}
              </ul>
              {sueltos.length > 100 && <p className="dx-nota">Se muestran los primeros 100.</p>}
            </details>
          )}
          {formulas.length > 0 && (
            <>
              <Filtros texto={texto} onBuscar={setTexto} etiqueta="Buscar producto o código"
                valor={filtro} onFiltrar={setFiltro}
                opciones={[{ valor: 'todas', nombre: 'Todas', cantidad: formulas.length }, ...opciones]} />
              {!visibles.length && <p className="dx-nota">Ninguna fórmula coincide.</p>}
              <ul className="formula-importar-lista">
                {pager.visible.map((formula) => (
                  <Fila key={formula.productId} formula={formula} estado={estadoDe(formula)}
                    detalle={resultados?.[formula.productId].detalle} />
                ))}
              </ul>
              <ListPager pager={pager} noun={['fórmula', 'fórmulas']} />
            </>
          )}
        </>
      )}
    </Dialogo>
  );
}
