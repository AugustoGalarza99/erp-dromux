import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Vistas from '../../../compartido/componentes/Vistas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { cantidad, dinero, hoy as diaDeHoy } from '../../../compartido/utilidades/formato';
import { friendlyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { parseAmount } from '../../ventas/compartido/pricing';
import { crearComprobante, enviarAArca, getOpciones, getVentaMostrador, revisarComprobante } from './facturacion';
import { CONDICION_IVA, DOCUMENTOS } from './estados';

const A_LA_VISTA = 25;
const ALICUOTAS = [21, 10.5, 27, 5, 2.5, 0];
const conceptoNuevo = () => ({ clave: crypto.randomUUID(), descripcion: '', importe: '', iva: 21 });

const diasAtras = (fecha, dias) => new Date(Date.parse(fecha) - dias * 86400000).toISOString().slice(0, 10);

const TITULOS = { factura: 'Facturar', nota_credito: 'Nota de crédito', nota_debito: 'Nota de débito' };

/*
 * Arma una factura o una nota, muestra lo que va a salir (lo calcula el servidor) y la manda a ARCA.
 * origen: { pedido_id } | { venta_id } para facturar; { comprobante_id } para una nota.
 * porProductos: la nota de crédito puede elegir productos (la factura que corrige los tiene).
 */
export default function DialogoComprobante({ clase, origen, titulo, porProductos = false, onCerrar, onHecho }) {
  const { activeCompanyId, user } = useAuth();
  const client = useQueryClient();
  const hoy = diaDeHoy();
  const esNota = clase !== 'factura';
  const [modo, setModo] = useState(clase === 'nota_debito' || !porProductos ? 'importe' : 'productos');
  const conConceptos = esNota && modo === 'importe';
  const [punto, setPunto] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [motivo, setMotivo] = useState('');
  const [conceptos, setConceptos] = useState([conceptoNuevo()]);
  const [cambios, setCambios] = useState({});
  const [buscar, setBuscar] = useState('');
  const [todos, setTodos] = useState(false);
  const [confirma, setConfirma] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);
  const solicitud = useRef({ datos: '', id: '' });
  const creado = useRef('');
  const [receptor, setReceptor] = useState(null);
  const receptorListo = useDebouncedValue(receptor);
  const motivoListo = useDebouncedValue(motivo.trim());

  const opciones = useQuery({
    queryKey: ['facturacion-opciones', user?.id, activeCompanyId],
    queryFn: () => getOpciones(activeCompanyId),
    retry: false,
  });

  const mostrador = useQuery({
    queryKey: ['venta-mostrador', user?.id, activeCompanyId, origen.venta_id],
    queryFn: () => getVentaMostrador(activeCompanyId, origen.venta_id),
    enabled: !esNota && Boolean(origen.venta_id),
    retry: false,
  });
  const quien = receptor ?? {
    nombre: mostrador.data?.nombre ?? '', documento_tipo: mostrador.data?.documento_tipo ?? 'dni', documento: mostrador.data?.documento ?? '',
  };
  const cambiarQuien = (campo) => (e) => setReceptor({ ...quien, [campo]: e.target.value });

  const base = useMemo(() => ({
    clase,
    ...origen,
    ...(punto && { punto_venta_id: punto }),
    ...(fecha !== hoy && { fecha }),
    ...(esNota && { motivo: motivoListo }),
    ...(receptorListo && { receptor: receptorListo }),
  }), [clase, origen, punto, fecha, motivoListo, receptorListo]);

  const conceptosListos = conceptos
    .filter((c) => c.descripcion.trim().length >= 3 && parseAmount(c.importe) > 0)
    .map((c) => ({ descripcion: c.descripcion.trim(), importe: parseAmount(c.importe), impuesto_porcentaje: Number(c.iva) }));
  const conceptosDemorados = useDebouncedValue(JSON.stringify(conceptosListos));
  const faltaMotivo = esNota && motivoListo.length < 5;

  // Todo lo que falta facturar o acreditar: de acá salen los productos y sus máximos.
  const completo = useQuery({
    queryKey: ['facturacion-revisar', user?.id, activeCompanyId, base],
    queryFn: () => revisarComprobante(activeCompanyId, base),
    enabled: !conConceptos && !faltaMotivo && !resultado,
    retry: false,
    placeholderData: (previa) => previa,
  });
  const disponibles = completo.data?.lineas ?? [];

  const elegidas = disponibles.map((l) => {
    const escrito = cambios[l.origen_linea];
    if (escrito === undefined) return { linea: l.origen_linea, cantidad: Number(l.cantidad), valida: true };
    const valor = escrito.trim() === '' ? 0 : parseAmount(escrito);
    return { linea: l.origen_linea, cantidad: valor, valida: valor !== null && valor >= 0 && valor <= Number(l.cantidad) };
  });
  const hayCambios = Object.keys(cambios).length > 0;
  const invalidas = elegidas.filter((l) => !l.valida).length;
  const lineas = elegidas.filter((l) => l.valida && l.cantidad > 0).map(({ linea, cantidad: c }) => ({ linea, cantidad: c }));
  const lineasDemoradas = useDebouncedValue(JSON.stringify(lineas));

  const datos = useMemo(() => {
    if (conConceptos) return { ...base, conceptos: JSON.parse(conceptosDemorados) };
    return hayCambios ? { ...base, lineas: JSON.parse(lineasDemoradas) } : base;
  }, [base, conConceptos, conceptosDemorados, lineasDemoradas, hayCambios]);

  const sinContenido = conConceptos ? !datos.conceptos.length : hayCambios && !datos.lineas?.length;
  const revision = useQuery({
    queryKey: ['facturacion-revisar', user?.id, activeCompanyId, datos],
    queryFn: () => revisarComprobante(activeCompanyId, datos),
    enabled: !faltaMotivo && !sinContenido && !invalidas && !resultado,
    retry: false,
    placeholderData: (previa) => previa,
  });
  const previa = faltaMotivo || sinContenido || invalidas ? null : revision.data;
  const calculando = revision.isFetching
    || lineasDemoradas !== JSON.stringify(lineas)
    || (conConceptos && conceptosDemorados !== JSON.stringify(conceptosListos))
    || (esNota && motivoListo !== motivo.trim())
    || receptorListo !== receptor;

  const sumaCuenta = Number(previa?.suma_a_cuenta ?? 0);
  const preguntaSuma = clase === 'factura' && sumaCuenta > 0;
  const incompletos = conConceptos && conceptosListos.length !== conceptos.length;
  const puede = Boolean(previa) && !calculando && !revision.error && !incompletos && (!preguntaSuma || confirma);

  const puntos = (opciones.data?.puntos_venta ?? []).filter((p) => p.activo);
  const faltanDatos = (opciones.data?.faltan ?? []).length > 0;

  const termino = buscar.trim().toLowerCase();
  const filtradas = disponibles.filter((l) => `${l.item_codigo} ${l.descripcion}`.toLowerCase().includes(termino));
  const visibles = todos ? filtradas : filtradas.slice(0, A_LA_VISTA);

  async function enviar() {
    if (ocupado || (!puede && !creado.current)) return;
    setOcupado(true);
    setError('');
    try {
      if (!creado.current) {
        const completos = {
          ...datos,
          total_esperado: previa.total,
          suma_a_cuenta_esperada: previa.suma_a_cuenta,
        };
        const texto = JSON.stringify(completos);
        if (solicitud.current.datos !== texto) solicitud.current = { datos: texto, id: crypto.randomUUID() };
        creado.current = await crearComprobante(activeCompanyId, completos, solicitud.current.id);
      }
      const respuesta = await enviarAArca(activeCompanyId, creado.current);
      setResultado(respuesta);
      if (respuesta.estado === 'autorizado') notifySuccess('ARCA autorizó el comprobante');
    } catch (fallo) {
      // Si ya quedó guardado, no se vuelve a armar: se muestra para consultarlo desde Comprobantes.
      if (creado.current) setResultado({ estado: 'pendiente', mensaje: friendlyError(fallo) });
      else setError(friendlyError(fallo));
    } finally {
      setOcupado(false);
      await client.invalidateQueries();
    }
  }

  const cambiarConcepto = (clave, campo, valor) =>
    setConceptos((actuales) => actuales.map((c) => (c.clave === clave ? { ...c, [campo]: valor } : c)));

  return (
    <Dialogo
      abierto
      ancho
      ocupado={ocupado}
      titulo={titulo ?? TITULOS[clase]}
      onCerrar={onCerrar}
      pie={resultado ? (
        <>
          <Boton onClick={onCerrar}>Cerrar</Boton>
          <Boton variante="principal" onClick={() => onHecho(creado.current)}>Ver el comprobante</Boton>
        </>
      ) : (
        <>
          <Boton onClick={onCerrar} disabled={ocupado}>Volver</Boton>
          <Boton variante="principal" cargando={ocupado} disabled={!puede} onClick={enviar}>
            {previa ? `Emitir ${previa.nombre} por ${dinero(previa.total)}` : 'Emitir'}
          </Boton>
        </>
      )}
    >
      {resultado ? (
        <p className={resultado.estado === 'autorizado' ? 'fac-bien' : 'fac-atencion'} role="status">
          {resultado.mensaje}
        </p>
      ) : (
        <div className="dx-bloque">
          {opciones.data?.entorno === 'prueba' && (
            <p className="fac-atencion" role="note">Modo de prueba: lo que emitas no es una factura válida.</p>
          )}
          {faltanDatos && (
            <p className="fac-error" role="alert">Faltan datos para facturar. Completalos en Facturación › Puntos de venta.</p>
          )}

          {esNota && (
            <>
              {clase === 'nota_credito' && porProductos && (
                <Vistas etiqueta="Cómo corregir" valor={modo} onCambiar={setModo}
                  opciones={[{ valor: 'productos', nombre: 'Por productos' }, { valor: 'importe', nombre: 'Por un importe' }]} />
              )}
              <label>Motivo (sale impreso)
                <input value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ej.: mercadería devuelta" />
              </label>
            </>
          )}

          <div className="dx-pares">
            {puntos.length > 1 && (
              <label>Punto de venta
                <select value={punto || (previa?.punto_venta_id ?? '')} onChange={(e) => setPunto(e.target.value)}>
                  {puntos.map((p) => <option key={p.id} value={p.id}>{p.numero} · {p.nombre}</option>)}
                </select>
              </label>
            )}
            <label>Fecha
              <input type="date" value={fecha} min={diasAtras(hoy, 5)} max={hoy}
                onChange={(e) => setFecha(e.target.value || hoy)} />
            </label>
          </div>

          {mostrador.data && (
            <div className="dx-pares">
              <label>Nombre de quien compra
                <input value={quien.nombre} maxLength={160} onChange={cambiarQuien('nombre')} />
              </label>
              <label>Documento
                <select value={quien.documento_tipo ?? 'dni'} onChange={cambiarQuien('documento_tipo')}>
                  <option value="dni">DNI</option><option value="cuit">CUIT</option><option value="cuil">CUIL</option>
                </select>
              </label>
              <label>Número (obligatorio si el importe es alto)
                <input inputMode="numeric" value={quien.documento} maxLength={20} onChange={cambiarQuien('documento')} />
              </label>
            </div>
          )}

          {conConceptos && (
            <div className="dx-bloque">
              {conceptos.map((c, posicion) => (
                <div key={c.clave} className="fac-renglon">
                  <label className="fac-ancho">Concepto {posicion + 1}
                    <input value={c.descripcion} maxLength={200}
                      onChange={(e) => cambiarConcepto(c.clave, 'descripcion', e.target.value)} />
                  </label>
                  <label>Importe {previa?.letra === 'C' ? '' : 'sin IVA'}
                    <input inputMode="decimal" value={c.importe}
                      onChange={(e) => cambiarConcepto(c.clave, 'importe', e.target.value)} />
                  </label>
                  {previa?.letra !== 'C' && (
                    <label>IVA
                      <select value={c.iva} onChange={(e) => cambiarConcepto(c.clave, 'iva', e.target.value)}>
                        {ALICUOTAS.map((a) => <option key={a} value={a}>{a} %</option>)}
                      </select>
                    </label>
                  )}
                  {conceptos.length > 1 && (
                    <Boton variante="texto" aria-label={`Quitar el concepto ${posicion + 1}`}
                      onClick={() => setConceptos((actuales) => actuales.filter((x) => x.clave !== c.clave))}>
                      <Trash2 size={16} aria-hidden="true" />
                    </Boton>
                  )}
                </div>
              ))}
              {conceptos.length < 20 && (
                <Boton onClick={() => setConceptos((actuales) => [...actuales, conceptoNuevo()])}>
                  <Plus size={16} aria-hidden="true" /> Otro concepto
                </Boton>
              )}
            </div>
          )}

          {!conConceptos && faltaMotivo && <p className="dx-nota">Escribí el motivo para ver los productos.</p>}
          {!conConceptos && !faltaMotivo && completo.isPending && <Esqueleto />}

          {!conConceptos && disponibles.length > 0 && (
            <details>
              <summary>
                {hayCambios ? `${lineas.length} de ${disponibles.length} renglones elegidos`
                  : `Todo lo que falta: ${contar(disponibles.length, 'renglón', 'renglones')}`} · cambiar cantidades
              </summary>
              <div className="dx-bloque">
                {disponibles.length > A_LA_VISTA && (
                  <label>Buscar producto
                    <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
                  </label>
                )}
                <div className="dx-grupo">
                  <Boton onClick={() => setCambios({})} disabled={!hayCambios}>Todo</Boton>
                  <Boton onClick={() => setCambios(Object.fromEntries(disponibles.map((l) => [l.origen_linea, ''])))}>
                    Ninguno
                  </Boton>
                </div>
                <ul className="dx-renglones">
                  {visibles.map((l) => {
                    const escrito = cambios[l.origen_linea];
                    const mal = elegidas.find((e) => e.linea === l.origen_linea)?.valida === false;
                    return (
                      <li key={l.origen_linea} className="dx-renglon">
                        <div>
                          {l.descripcion}
                          <span className="dx-sub">
                            Hasta {cantidad(l.cantidad, { unidad: l.unidad_simbolo })} · {dinero(l.precio_unitario)} c/u
                          </span>
                          {mal && <span className="fac-error" role="alert">La cantidad no puede pasar de ese máximo.</span>}
                        </div>
                        <input className="fac-cantidad" inputMode="decimal" aria-label={`Cantidad de ${l.descripcion}`}
                          aria-invalid={mal || undefined} value={escrito ?? String(Number(l.cantidad)).replace('.', ',')}
                          onChange={(e) => setCambios((actuales) => ({ ...actuales, [l.origen_linea]: e.target.value }))} />
                      </li>
                    );
                  })}
                </ul>
                {filtradas.length > A_LA_VISTA && (
                  <Boton variante="texto" onClick={() => setTodos(!todos)}>
                    {todos ? 'Ver menos' : `Ver los ${filtradas.length} renglones`}
                  </Boton>
                )}
              </div>
            </details>
          )}

          {(revision.error || completo.error) && !faltaMotivo && !sinContenido && (
            <AvisoError titulo="No se puede emitir" texto={friendlyError(revision.error ?? completo.error)} />
          )}

          {previa && (
            <>
              <div className="vta-datos">
                <Datos datos={[
                  { nombre: 'Sale como', valor: previa.nombre },
                  ...(previa.letra === 'C' ? [] : [
                    { nombre: 'Neto', valor: dinero(Number(previa.total) - Number(previa.total_impuesto)) },
                    { nombre: 'IVA', valor: dinero(previa.total_impuesto) },
                  ]),
                  { nombre: 'Total', valor: dinero(previa.total) },
                ]} />
              </div>
              <p className="dx-nota">
                Para {previa.receptor.nombre} · {CONDICION_IVA[previa.receptor.condicion_iva] ?? previa.receptor.condicion_iva}
                {DOCUMENTOS[previa.receptor.documento_codigo]
                  ? ` · ${DOCUMENTOS[previa.receptor.documento_codigo]} ${previa.receptor.documento}` : ''}
              </p>
              {preguntaSuma && (
                <label className="vta-marcar">
                  <input type="checkbox" checked={confirma} onChange={(e) => setConfirma(e.target.checked)} />
                  Se suman {dinero(sumaCuenta)} de IVA a lo que debe el cliente. Estoy de acuerdo.
                </label>
              )}
              {sumaCuenta < 0 && <p className="dx-nota">Se le descuentan {dinero(-sumaCuenta)} de lo que debe.</p>}
              {previa.avisos?.includes('posible_mipyme') && (
                <p className="fac-atencion" role="note">
                  Por el importe puede corresponder una Factura de Crédito MiPyME, que este sistema no emite. Consultalo con tu contador.
                </p>
              )}
            </>
          )}
          {error && <p role="alert" className="dx-error">{error}</p>}
        </div>
      )}
    </Dialogo>
  );
}
