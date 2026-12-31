import { useState } from 'react';
import { Ban, FileDown } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { logoDocumentos } from '../../../compartido/servicios/logoDocumentos';
import { fecha } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import RemitoVenta from '../../stock/remitos/RemitoVenta';
import { voidDeliveryNote } from '../../stock/remitos/deliveryNotes';
import { situacionMarca } from '../../facturacion/compartido/estados';
import { useMarcas } from '../../facturacion/compartido/marcas';

const A_LA_VISTA = 5;

/*
 * Entregas de una venta: hacer el remito, descargarlo y anularlo sin salir de la venta.
 * Sirve también a quien no entra a Stock.
 */
export default function RemitosDeVenta({ sale, notes, remitiendo, onCerrar, onActualizar }) {
  const { activeCompanyId, activeCompany, can } = useAuth();
  const marcas = useMarcas({ ventas: [sale.id] });
  const marca = () => situacionMarca(marcas[sale.id])?.nombre ?? '';
  const [ocupado, setOcupado] = useState(false);
  const [todos, setTodos] = useState(false);
  const [anulando, setAnulando] = useState(null);
  const [motivo, setMotivo] = useState('');
  const remitos = notes.filter((note) => note.sale_id === sale.id);
  const visibles = todos ? remitos : remitos.slice(0, A_LA_VISTA);

  async function descargar(note) {
    try {
      const { downloadDeliveryNotePdf } = await import('../../stock/remitos/deliveryNotePdf');
      downloadDeliveryNotePdf({ ...note, mark: marca(note) }, activeCompany?.name, '', await logoDocumentos(activeCompanyId));
    } catch (error) {
      notifyError(error);
    }
  }

  async function anular(event) {
    event.preventDefault();
    if (ocupado || motivo.trim().length < 5) return;
    setOcupado(true);
    try {
      await voidDeliveryNote(activeCompanyId, anulando.id, motivo);
      await onActualizar();
      notifySuccess('Remito anulado', 'La venta y su stock no cambiaron.');
      setAnulando(null);
    } catch (error) {
      notifyError(error);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      {remitos.length > 0 && (
        <section className="dx-bloque">
          <h3>Remitos</h3>
          <ul className="dx-renglones holgados">
            {visibles.map((note) => (
              <li key={note.id} className="dx-renglon">
                <div>
                  <strong>Remito Nº {note.number}</strong>
                  <span className="dx-sub">
                    {fecha(note.created_at)} · {contar(note.delivery_note_lines?.length ?? 0, 'producto', 'productos')}
                  </span>
                  {note.status === 'anulado' && <span className="dx-sub dx-error">Anulado: {note.void_reason}</span>}
                </div>
                <div className="dx-grupo">
                  <Boton onClick={() => descargar(note)} aria-label={`Descargar el remito Nº ${note.number}`}>
                    <FileDown size={16} aria-hidden="true" /> PDF
                  </Boton>
                  {note.status === 'emitido' && !sale.pedido_id && can('ventas_entregas', 'gestionar') && (
                    <Boton variante="destructivo" onClick={() => { setMotivo(''); setAnulando(note); }}
                      aria-label={`Anular el remito Nº ${note.number}`}>
                      <Ban size={16} aria-hidden="true" /> Anular
                    </Boton>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {remitos.length > A_LA_VISTA && (
            <Boton variante="texto" onClick={() => setTodos(!todos)}>
              {todos ? 'Ver menos' : `Ver los ${remitos.length} remitos`}
            </Boton>
          )}
        </section>
      )}

      <Dialogo ancho abierto={remitiendo} ocupado={ocupado} titulo={`Remito de la venta Nº ${sale.number}`} onCerrar={onCerrar}>
        {remitiendo && (
          <RemitoVenta
            sales={[sale]}
            notes={notes}
            initialSaleId={sale.id}
            onBusyChange={setOcupado}
            onCancel={onCerrar}
            onIssued={async () => {
              await onActualizar();
              onCerrar();
            }}
          />
        )}
      </Dialogo>

      <Dialogo
        abierto={Boolean(anulando)}
        ocupado={ocupado}
        titulo={`¿Seguro que querés anular el remito Nº ${anulando?.number ?? ''}?`}
        descripcion="Se anula solo el documento de entrega: la venta y su stock no cambian. Queda en el historial."
        onCerrar={() => setAnulando(null)}
        pie={(
          <>
            <Boton disabled={ocupado} onClick={() => setAnulando(null)}>Volver</Boton>
            <Boton type="submit" form="anular-remito" variante="destructivo" cargando={ocupado}
              disabled={motivo.trim().length < 5}>
              Anular remito
            </Boton>
          </>
        )}
      >
        <form id="anular-remito" onSubmit={anular}>
          <label>Motivo de anulación
            <textarea required minLength={5} maxLength={300} value={motivo}
              onChange={(event) => setMotivo(event.target.value)} />
          </label>
        </form>
      </Dialogo>
    </>
  );
}
