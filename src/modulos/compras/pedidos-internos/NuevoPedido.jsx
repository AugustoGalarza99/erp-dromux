import { useEffect, useRef, useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, fecha, hoy } from '../../../compartido/utilidades/formato';
import { LINE_LIMITS } from '../../../compartido/utilidades/limits';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { createPurchaseRequest } from './purchaseRequests';
import PurchaseRequestLinesEditor from './PurchaseRequestLinesEditor';

/* Alta de un pedido: 1) qué hace falta; 2) revisar y enviar. El borrador se conserva al cerrar. */
export default function NuevoPedido({ abierto, onCerrar, onCreado }) {
  const { activeCompanyId, user } = useAuth();
  const [priority, setPriority] = useState('normal');
  const [neededBy, setNeededBy] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([]);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submission = useRef({ fingerprint: null, id: crypto.randomUUID() });

  function clear() {
    setLines([]);
    setNote('');
    setNeededBy('');
    setPriority('normal');
    setReview(false);
    setError('');
  }

  useEffect(() => {
    clear();
    submission.current = { fingerprint: null, id: crypto.randomUUID() };
  }, [activeCompanyId]);

  function close() {
    setReview(false);
    onCerrar();
  }

  function goToReview(event) {
    event.preventDefault();
    if (!lines.length) { notifyError(new Error('Agregá al menos un material al pedido.')); return; }
    if (lines.some((line) => !(Number(line.quantity) > 0))) {
      notifyError(new Error('Revisá que todas las líneas tengan una cantidad mayor que cero.'));
      return;
    }
    setError('');
    setReview(true);
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const values = { note, neededBy, priority, lines };
      const fingerprint = JSON.stringify([note.trim(), neededBy, priority,
        lines.map((line) => [line.item_id, line.name, line.unit, line.quantity, line.note])]);
      if (submission.current.fingerprint !== fingerprint) {
        submission.current = { fingerprint, id: crypto.randomUUID() };
      }
      await createPurchaseRequest(activeCompanyId, values, submission.current.id);
      submission.current = { fingerprint: null, id: crypto.randomUUID() };
      await onCreado();
      notifySuccess(
        'Pedido enviado a Compras',
        `${contar(lines.length, 'línea', 'líneas')}${priority === 'urgente' ? ' · marcado como urgente' : ''}. Compras lo va a revisar.`,
      );
      clear();
      onCerrar();
    } catch (failure) {
      setError(notifyError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      ancho
      abierto={abierto}
      titulo="Nuevo pedido"
      pasos={['Qué necesitás', 'Revisar']}
      paso={review ? 1 : 0}
      ocupado={busy}
      onCerrar={close}
      pie={review ? (
        <>
          <Boton disabled={busy} onClick={() => setReview(false)}>Volver</Boton>
          <Boton variante="principal" cargando={busy} onClick={submit}>Enviar pedido</Boton>
        </>
      ) : (
        <>
          <Boton onClick={close}>Cerrar y conservar borrador</Boton>
          <Boton variante="principal" type="submit" form="nuevo-pedido" disabled={!lines.length}>Revisar</Boton>
        </>
      )}
    >
      <form id="nuevo-pedido" onSubmit={goToReview} hidden={review} className="cmp-oculta">
        <div className="cmp-pares">
          <label>
            Prioridad
            <select value={priority} onChange={(event) => setPriority(event.target.value)}>
              <option value="normal">Normal</option>
              <option value="urgente">Urgente (frena el trabajo)</option>
            </select>
          </label>
          <label>
            Lo necesito para el (opcional)
            <input type="date" min={hoy()} value={neededBy} onChange={(event) => setNeededBy(event.target.value)} />
          </label>
        </div>
        <label>
          ¿Para qué lo necesitás? (opcional)
          <textarea rows={2} maxLength={500} value={note} placeholder="Ej.: para la orden de fabricación de esta semana"
            onChange={(event) => setNote(event.target.value)} />
        </label>
        <PurchaseRequestLinesEditor
          companyId={activeCompanyId} userId={user?.id} lines={lines}
          limit={LINE_LIMITS.purchaseOrder} disabled={busy} onChange={setLines}
        />
      </form>

      {review && (
        <section className="cmp-bloque">
          <p>
            <strong>{contar(lines.length, 'línea', 'líneas')}</strong>
            {priority === 'urgente' ? ', marcado como urgente' : ''}
            {neededBy ? `, para el ${fecha(neededBy)}` : ''}. No se compra nada hasta que Compras lo apruebe.
          </p>
          <ul className="cmp-filas cmp-desplazable">
            {lines.map((line) => (
              <li key={line.id} className="cmp-par">
                <span>{line.name}</span>
                <span>{cantidad(line.quantity, { unidad: line.unit })}</span>
              </li>
            ))}
          </ul>
          {error && <p className="cmp-error" role="alert">{error}</p>}
        </section>
      )}
    </Dialogo>
  );
}
