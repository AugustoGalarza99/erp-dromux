import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { issueDeliveryNote } from './deliveryNotes';
import { formatQuantity } from '../compartido/stockNumber';
import { LINE_LIMITS } from '../../../compartido/utilidades/limits';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { contar } from '../../../compartido/utilidades/plural';
import RenglonRemito, { lineaIncompleta, newLine } from './RenglonRemito';
import RevisionRemito from './RevisionRemito';

/*
 * Entrega de materiales a una orden de fabricación: propone lo pendiente con el depósito y lote
 * asignados, se revisa y se emite un remito. selector es el «qué vas a entregar» de Remitos.
 */
export default function RemitoProduccion({
  items,
  warehouses,
  jobs,
  allocations = [],
  initialJobId = '',
  selector,
  onIssued,
  onCancel,
  onBusyChange,
}) {
  const { activeCompanyId, can } = useAuth();
  const [jobId, setJobId] = useState(initialJobId);
  const [recipient, setRecipient] = useState('Sector de producción');
  const [note, setNote] = useState('Entrega para fabricación');
  const [lines, setLines] = useState([newLine()]);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    onBusyChange?.(busy);
    // Al emitir, el formulario se cierra: sin esto la pantalla quedaría ocupada.
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  const initializedJob = useRef(null);
  const activeJobs = jobs.filter((job) => ['pendiente', 'en_proceso'].includes(job.status));
  const selectedJob = activeJobs.find((job) => job.id === jobId);
  const allowedItems = items.filter((item) =>
    ['materia_prima', 'semielaborado', 'insumo'].includes(item.item_type));

  // Solo se reinicia al cambiar de empresa. Al abrir no, porque borraría las líneas sugeridas.
  const shownCompany = useRef(activeCompanyId);
  useEffect(() => {
    if (shownCompany.current === activeCompanyId) return;
    shownCompany.current = activeCompanyId;
    setRequestId(crypto.randomUUID());
    setLines([newLine()]);
  }, [activeCompanyId]);

  useEffect(() => {
    if (
      initialJobId &&
      items.length &&
      initializedJob.current !== initialJobId &&
      activeJobs.some((job) => job.id === initialJobId)
    ) {
      initializedJob.current = initialJobId;
      selectJob(initialJobId);
    }
  }, [initialJobId, jobs, allocations, items]);

  function selectJob(id) {
    setJobId(id);
    const job = activeJobs.find((entry) => entry.id === id);
    if (!job) {
      setLines([newLine()]);
      return;
    }
    const consumed = new Map();
    for (const entry of job.production_job_events ?? []) {
      consumed.set(
        entry.component_id,
        (consumed.get(entry.component_id) ?? 0) +
          Number(entry.quantity) * (entry.kind === 'entrega' ? 1 : -1),
      );
    }
    const pending = (job.formula_snapshot ?? [])
      .map((entry) => ({
        itemId: entry.component_id,
        quantity: Math.max(0, Number(entry.quantity) - (consumed.get(entry.component_id) ?? 0)),
      }))
      .filter((entry) => entry.quantity > 0.000001);
    const suggestions = pending.flatMap((entry) => {
      let left = entry.quantity;
      const proposed = [];
      for (const slot of allocations.filter(
        (row) => row.job_id === id && row.component_id === entry.itemId,
      )) {
        const amount = Math.min(left, Number(slot.quantity));
        if (amount > 0.000001)
          proposed.push(
            newLine(
              entry.itemId,
              String(Number(amount.toFixed(6))),
              slot.warehouse_id,
              slot.lot_code ?? '',
            ),
          );
        left -= amount;
      }
      // Un material de stock infinito no tiene stock asignado: sale del depósito de la orden.
      if (!proposed.length)
        proposed.push(
          newLine(
            entry.itemId,
            String(Number(entry.quantity.toFixed(6))),
            items.find((item) => item.id === entry.itemId)?.infinite_stock ? job.warehouse_id : '',
          ),
        );
      return proposed;
    });
    setLines(suggestions.length ? suggestions : [newLine()]);
  }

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
  const linePager = usePagedList(lines, { pageSize: 10, resetKey: jobId });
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
    if (busy || !selectedJob || !lines.length || lines.some(isIncomplete)) {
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
        { kind: 'produccion', jobId, recipient, note, lines },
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
      {selector?.(reviewing)}
      <div hidden={reviewing}>
        {(selector || !initialJobId) && (
          <Campo
            etiqueta="Orden de fabricación"
            como="select"
            required
            value={jobId}
            disabled={!!initialJobId}
            onChange={(event) => selectJob(event.target.value)}
          >
            <option value="">Seleccionar orden activa…</option>
            {activeJobs.map((job) => (
              <option key={job.id} value={job.id}>
                OF {job.number}{' · '}
                {items.find((item) => item.id === job.product_id)?.name ?? 'Producto'}
                {' · '}
                {new Date(job.created_at).toLocaleDateString('es-AR')}
              </option>
            ))}
          </Campo>
        )}
        <div className="stk-pares">
          <Campo etiqueta="Destinatario / sector" required minLength={3} maxLength={120} value={recipient}
            placeholder="Nombre de quien recibe o sector"
            onChange={(event) => setRecipient(event.target.value)} />
          <Campo etiqueta="Motivo / observaciones" required minLength={3} maxLength={300} value={note}
            onChange={(event) => setNote(event.target.value)} />
        </div>
        {selectedJob && (
          <p className="stk-aviso">
            Ya están cargados los materiales pendientes, con el depósito y lote asignados a la orden.
            Podés entregar solo una parte o agregar otros.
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
              {selectedJob && ` · Orden de fabricación ${selectedJob.number}`}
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
        <Boton type="submit" variante="principal" cargando={busy}
          disabled={!can('stock', 'crear') || !can('produccion_ordenes', 'crear')}>
          {!reviewing ? 'Revisar entrega' : 'Confirmar y descontar stock'}
        </Boton>
      </div>
    </form>
  );
}
