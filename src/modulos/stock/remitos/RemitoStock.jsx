import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { LINE_LIMITS } from '../../../compartido/utilidades/limits';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { contar } from '../../../compartido/utilidades/plural';
import { issueDeliveryNote } from './deliveryNotes';
import { formatQuantity } from '../compartido/stockNumber';
import RenglonRemito, { lineaIncompleta, newLine } from './RenglonRemito';
import RevisionRemito from './RevisionRemito';

/* Salida de materiales o de productos por remito. selector es el «qué vas a entregar». */
export default function RemitoStock({
  items,
  warehouses,
  kind,
  selector,
  onIssued,
  onCancel,
  onBusyChange,
}) {
  const { activeCompanyId, can } = useAuth();
  const [recipient, setRecipient] = useState('');
  const [note, setNote] = useState('Entrega de mercadería');
  const [lines, setLines] = useState([newLine()]);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    onBusyChange?.(busy);
    // Al emitir, el formulario se cierra: sin esto la pantalla quedaría ocupada.
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  const allowedItems = items.filter((item) =>
    kind === 'productos'
      ? ['semielaborado', 'producto_terminado'].includes(item.item_type)
      : ['materia_prima', 'semielaborado', 'insumo'].includes(item.item_type),
  );

  // Solo se reinicia al cambiar de empresa.
  const shownCompany = useRef(activeCompanyId);
  useEffect(() => {
    if (shownCompany.current === activeCompanyId) return;
    shownCompany.current = activeCompanyId;
    setRequestId(crypto.randomUUID());
    setLines([newLine()]);
  }, [activeCompanyId]);

  const reviewRows = reviewing
    ? lines.map((line) => {
        const found = items.find((entry) => entry.id === line.itemId);
        return {
          key: line.key,
          name: found ? `${found.code} · ${found.name}` : 'Material',
          warehouse: warehouses.find((entry) => entry.id === line.warehouseId)?.name ?? '',
          lot: line.lotCode,
          quantity: `${formatQuantity(line.quantity)} ${found?.units?.symbol ?? ''}`,
        };
      })
    : [];

  // Un remito puede tener cientos de líneas: se muestran (y consultan stock) de a una página.
  const linePager = usePagedList(lines, { pageSize: 10, resetKey: kind });
  const reviewPager = usePagedList(reviewRows, { pageSize: 25, resetKey: String(reviewing) });
  const withoutWarehouse = lines.filter((line) => line.itemId && !line.warehouseId).length;
  const isIncomplete = (line) => lineaIncompleta(line, allowedItems, items);

  function addLine() {
    setLines((current) => [...current, newLine()]);
    linePager.setPage(Math.floor(lines.length / linePager.size));
  }

  function removeWithoutWarehouse() {
    setLines((current) => {
      const kept = current.filter((line) => !line.itemId || line.warehouseId);
      return kept.length ? kept : [newLine()];
    });
    linePager.setPage(0);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !lines.length || lines.some(isIncomplete)) {
      const first = lines.findIndex(isIncomplete);
      if (first >= 0) linePager.setPage(Math.floor(first / linePager.size));
      notifyError(
        new Error(
          first >= 0
            ? `Revisá el renglón ${first + 1}: falta elegir material, depósito, lote o cantidad.`
            : 'Revisá el destino, materiales, depósitos, lotes y cantidades.',
        ),
      );
      return;
    }
    // Primer envío: se muestra el resumen. Recién el segundo emite el remito.
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    setBusy(true);
    try {
      const id = await issueDeliveryNote(
        activeCompanyId,
        { kind, jobId: null, recipient, note, lines },
        requestId,
      );
      setRequestId(crypto.randomUUID());
      notifySuccess('Remito emitido', 'Se registró la entrega y se descontó el stock una sola vez.');
      await onIssued(id);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stk-composicion" onSubmit={submit}>
      {selector(reviewing)}
      <div hidden={reviewing}>
        <div className="stk-pares">
          <Campo
            etiqueta="Destinatario / sector"
            required
            minLength={3}
            maxLength={120}
            value={recipient}
            placeholder="Nombre de quien recibe o sector"
            onChange={(event) => setRecipient(event.target.value)}
          />
          <Campo
            etiqueta="Motivo / observaciones"
            required
            minLength={3}
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
        {kind === 'productos' && (
          <p className="stk-aviso">
            La entrega descuenta el stock del semielaborado o producto elegido. Sus componentes ya se
            consumieron al fabricarlo.
          </p>
        )}
        {lines.length > linePager.size && (
          <div className="stk-titulo">
            <p>
              <strong>{contar(lines.length, 'renglón', 'renglones')}</strong>
              {withoutWarehouse > 0 && ` · ${withoutWarehouse} sin depósito elegido`}
            </p>
            {withoutWarehouse > 0 && (
              <Boton onClick={removeWithoutWarehouse}>
                {withoutWarehouse === 1
                  ? 'Quitar el que no tiene depósito'
                  : `Quitar los ${withoutWarehouse} sin depósito`}
              </Boton>
            )}
          </div>
        )}
        {linePager.visible.map((line, index) => (
          <RenglonRemito
            key={line.key}
            companyId={activeCompanyId}
            line={line}
            index={linePager.page * linePager.size + index}
            items={allowedItems}
            warehouses={warehouses}
            onUpdate={(values) =>
              setLines((current) =>
                current.map((entry) => (entry.key === line.key ? { ...entry, ...values } : entry)),
              )
            }
            onRemove={() =>
              setLines((current) =>
                current.length > 1 ? current.filter((entry) => entry.key !== line.key) : current,
              )
            }
          />
        ))}
        {lines.length > linePager.size && (
          <ListPager pager={linePager} noun={['renglón', 'renglones']} sizes={[10, 25, 50]} />
        )}
        <Boton disabled={lines.length >= LINE_LIMITS.deliveryNote} onClick={addLine}>
          <Plus size={16} aria-hidden="true" /> Agregar renglón
        </Boton>
      </div>

      {reviewing && (
        <RevisionRemito
          encabezado={(
            <>
              Para <strong>{recipient}</strong> · {note}
            </>
          )}
          pager={reviewPager}
          total={reviewRows.length}
          efecto="Al confirmar se descuenta el stock una sola vez. Si hay un error, el remito se anula y el stock vuelve."
        />
      )}

      <div className="dx-dialogo-pie">
        <Boton disabled={busy} onClick={reviewing ? () => setReviewing(false) : onCancel}>
          {reviewing ? 'Volver a editar' : 'Cancelar'}
        </Boton>
        <Boton type="submit" variante="principal" cargando={busy} disabled={!can('stock', 'crear')}>
          {!reviewing ? 'Revisar entrega' : 'Confirmar y descontar stock'}
        </Boton>
      </div>
    </form>
  );
}
