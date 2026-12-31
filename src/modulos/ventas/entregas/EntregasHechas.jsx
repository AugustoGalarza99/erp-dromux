import { useState } from 'react';
import { FileDown, Undo2, UserCheck } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Insignia from '../../../compartido/componentes/Insignia';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { logoDocumentos } from '../../../compartido/servicios/logoDocumentos';
import { cantidad, dinero, fechaHora } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { situacionMarca } from '../../facturacion/compartido/estados';
import { getMarcas } from '../../facturacion/compartido/facturacion';
import { confirmReceipt } from './entregas';
import { remitoDeEntrega } from './entregaDocumento';

const A_LA_VISTA = 5;
const PRODUCTOS_A_LA_VISTA = 25;

export function useRemitoPdf() {
  const { activeCompanyId, activeCompany, planIncluye } = useAuth();
  return async (entrega, pedido) => {
    try {
      const vigentes = planIncluye('facturacion') ? await getMarcas(activeCompanyId, [pedido.id], []) : {};
      const marca = situacionMarca(vigentes[pedido.id])?.nombre ?? '';
      const { downloadDeliveryNotePdf } = await import('../../stock/remitos/deliveryNotePdf');
      downloadDeliveryNotePdf(remitoDeEntrega(entrega, pedido, marca), activeCompany?.name, '',
        await logoDocumentos(activeCompanyId));
    } catch (error) {
      notifyError(error);
    }
  };
}

/* Productos de una entrega: de a 25. */
function Productos({ lineas }) {
  const [todos, setTodos] = useState(false);
  return (
    <details>
      <summary>{contar(lineas.length, 'renglón', 'renglones')}</summary>
      <ul className="dx-renglones">
        {(todos ? lineas : lineas.slice(0, PRODUCTOS_A_LA_VISTA)).map((l) => (
          <li key={l.linea} className="dx-renglon">
            <div>
              {l.item_nombre}
              <span className="dx-sub">
                {l.deposito_codigo || 'Sin depósito'}
                {l.lote_codigo ? ` · lote ${l.lote_codigo}` : ''}
                {Number(l.devuelto) > 0 ? ` · devuelto ${cantidad(l.devuelto, { unidad: l.unidad_simbolo })}` : ''}
              </span>
            </div>
            <span className="dx-cifra">{cantidad(l.cantidad, { unidad: l.unidad_simbolo })}</span>
          </li>
        ))}
      </ul>
      {lineas.length > PRODUCTOS_A_LA_VISTA && (
        <Boton variante="texto" onClick={() => setTodos(!todos)}>
          {todos ? 'Ver menos' : `Ver los ${lineas.length} renglones`}
        </Boton>
      )}
    </details>
  );
}

/*
 * Entregas ya hechas de un pedido: PDF, quién recibió y, si quien mira puede, devolver o anular.
 * pedido: { id, numero, cliente_nombre, marca }.
 */
export default function EntregasHechas({ pedido, entregas, onCambio, onDevolver }) {
  const { activeCompanyId, can } = useAuth();
  const pdf = useRemitoPdf();
  const [todas, setTodas] = useState(false);
  const [recibiendo, setRecibiendo] = useState(null);
  const [nombre, setNombre] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  if (!entregas.length) return null;

  async function guardar(evento) {
    evento.preventDefault();
    if (ocupado || nombre.trim().length < 3) return;
    setOcupado(true);
    setError('');
    try {
      await confirmReceipt(activeCompanyId, recibiendo.remito_id, nombre.trim());
      await onCambio();
      notifySuccess('Quedó anotado quién recibió', `Remito Nº ${recibiendo.remito_numero}`);
      setRecibiendo(null);
    } catch (fallo) {
      setError(friendlyError(fallo));
    } finally {
      setOcupado(false);
    }
  }

  const anotar = (entrega) => {
    setNombre(entrega.recibido_por ?? '');
    setError('');
    setRecibiendo(entrega);
  };

  return (
    <section className="dx-bloque">
      <h3>Entregas ({entregas.length})</h3>
      <ul className="dx-renglones holgados">
        {(todas ? entregas : entregas.slice(0, A_LA_VISTA)).map((e) => (
          <li key={e.venta_id} className="dx-bloque">
            <div className="dx-renglon">
              <div>
                <strong>{e.remito_numero ? `Remito Nº ${e.remito_numero}` : `Venta Nº ${e.numero}`}</strong>
                <span className="dx-sub">
                  {fechaHora(e.creado_en)} · entregó {e.entregado_por} · venta Nº {e.numero}
                  {e.total_a_cobrar !== undefined ? ` · ${dinero(e.total_a_cobrar)}` : ''}
                  {Number(e.devuelto_a_cobrar) > 0 ? ` · devuelto ${dinero(e.devuelto_a_cobrar)}` : ''}
                </span>
                <span className="dx-sub">
                  {e.recibido_por ? `Recibió ${e.recibido_por}` : 'Sin anotar quién recibió'}
                </span>
              </div>
              <div className="dx-grupo">
                {e.anulada && <Insignia estado="urgente">Anulada</Insignia>}
                {e.remito_id && (
                  <Boton onClick={() => pdf(e, pedido)} aria-label={`Descargar el remito Nº ${e.remito_numero}`}>
                    <FileDown size={16} aria-hidden="true" /> PDF
                  </Boton>
                )}
                {e.remito_id && e.remito_estado === 'emitido' && can('ventas_entregas', 'crear')
                  && (!e.recibido_por || can('ventas_entregas', 'gestionar')) && (
                  <Boton onClick={() => anotar(e)}>
                    <UserCheck size={16} aria-hidden="true" /> {e.recibido_por ? 'Corregir quién recibió' : 'Quién recibió'}
                  </Boton>
                )}
                {onDevolver && !e.anulada && (
                  <Boton onClick={() => onDevolver(e)}>
                    <Undo2 size={16} aria-hidden="true" /> Devolver o anular
                  </Boton>
                )}
              </div>
            </div>
            <Productos lineas={e.lineas ?? []} />
          </li>
        ))}
      </ul>
      {entregas.length > A_LA_VISTA && (
        <Boton variante="texto" onClick={() => setTodas(!todas)}>
          {todas ? 'Ver menos' : `Ver las ${entregas.length} entregas`}
        </Boton>
      )}

      <Dialogo
        abierto={Boolean(recibiendo)}
        ocupado={ocupado}
        titulo={`Quién recibió el remito Nº ${recibiendo?.remito_numero ?? ''}`}
        onCerrar={() => setRecibiendo(null)}
        pie={(
          <>
            <Boton disabled={ocupado} onClick={() => setRecibiendo(null)}>Volver</Boton>
            <Boton type="submit" form="quien-recibio" variante="principal" cargando={ocupado}
              disabled={nombre.trim().length < 3}>
              Guardar
            </Boton>
          </>
        )}
      >
        <form id="quien-recibio" className="dx-bloque" onSubmit={guardar}>
          <Campo etiqueta="Nombre de quien recibió" required minLength={3} maxLength={120} value={nombre}
            onChange={(evento) => setNombre(evento.target.value)} />
          {error && <p role="alert" className="dx-error">{error}</p>}
        </form>
      </Dialogo>
    </section>
  );
}
