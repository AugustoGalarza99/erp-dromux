import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Filtros from '../../../compartido/componentes/Filtros';
import ListPager, { usePagedList } from '../../../compartido/componentes/ListPager';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { hasInternalId } from '../../../compartido/utilidades/display';
import { cantidad } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { findStockWarehouses, listStockLots } from '../../stock/compartido/stock';
import { subtractQuantity } from '../../stock/compartido/stockNumber';
import { getReceivableLines, receivePurchaseOrder } from '../compartido/purchases';

function LotFields({ companyId, userId, line, value, update, disabled }) {
  const query = useQuery({
    queryKey: ['stock-lots', userId, companyId, line.item_id, null],
    queryFn: () => listStockLots(companyId, line.item_id),
    enabled: Boolean(companyId && line.track_lots),
    staleTime: 15_000,
  });
  const knownLot = (query.data ?? []).find((lot) => (
    lot.code.toLocaleLowerCase() === (value.lot_code ?? '').trim().toLocaleLowerCase()
  ));

  return (
    <div className="cmp-pares">
      <label>
        Lote *
        <input required maxLength={80} disabled={disabled} value={value.lot_code ?? ''}
          list={`receipt-lots-${line.line_no}`} placeholder="Ej.: L-001"
          onChange={(event) => update(line.line_no, { lot_code: event.target.value, expires_on: '' })} />
        <datalist id={`receipt-lots-${line.line_no}`}>
          {(query.data ?? []).filter((lot) => !hasInternalId(lot.code)).map((lot) => (
            <option key={lot.id} value={lot.code} />
          ))}
        </datalist>
      </label>
      <label>
        Vencimiento (opcional)
        <input type="date" disabled={disabled || Boolean(knownLot)}
          value={knownLot ? knownLot.expires_on ?? '' : value.expires_on ?? ''}
          onChange={(event) => update(line.line_no, { expires_on: event.target.value })} />
      </label>
      {knownLot && <small>Se conserva el vencimiento registrado para este lote.</small>}
      {query.error && <small className="cmp-error">{friendlyError(query.error)}</small>}
    </div>
  );
}

/*
 * Recibir mercadería: 1) cuánto llegó (arranca con todo lo pendiente; 0 en lo que no vino);
 * 2) revisar y confirmar.
 */
export default function ReceiveOrderPanel({ order, onClose }) {
  const { activeCompanyId, user, can } = useAuth();
  const queryClient = useQueryClient();
  const requestId = useRef(crypto.randomUUID());
  const [values, setValues] = useState({});
  const [warehouseId, setWarehouseId] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState(null);
  const [warehouseSearch, setWarehouseSearch] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewRequired, setReviewRequired] = useState(false);
  const [lineSearch, setLineSearch] = useState('');
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');

  const linesQuery = useQuery({
    queryKey: ['purchase-receivable', user?.id, activeCompanyId, order.id],
    queryFn: () => getReceivableLines(activeCompanyId, order.id),
    enabled: Boolean(activeCompanyId),
  });
  const warehousesQuery = useQuery({
    queryKey: ['stock-options', user?.id, activeCompanyId, 'warehouses', warehouseSearch],
    queryFn: () => findStockWarehouses(activeCompanyId, warehouseSearch),
    enabled: Boolean(activeCompanyId && can('stock_saldos', 'ver')),
  });

  const update = (lineNo, patch) => {
    setValues((current) => ({ ...current, [lineNo]: { ...current[lineNo], ...patch } }));
  };

  const lines = linesQuery.data ?? [];
  const pending = lines
    .map((line) => ({ ...line, remaining: subtractQuantity(line.quantity, line.received_quantity) }))
    .filter((line) => line.remaining !== '0');
  const quantityOf = (line) => values[line.line_no]?.quantity ?? String(line.remaining);
  const chosen = pending.filter((line) => quantityOf(line) !== '' && Number(quantityOf(line)) !== 0);
  const shownPending = pending.filter((line) => `${line.item_code} ${line.item_name}`
    .toLowerCase().includes(lineSearch.toLowerCase()));
  const linesPager = usePagedList(shownPending, { pageSize: 10, resetKey: lineSearch });
  const setAll = (quantity) => setValues((current) => {
    const next = { ...current };
    pending.forEach((line) => {
      next[line.line_no] = { ...next[line.line_no], quantity: quantity ?? String(line.remaining) };
    });
    return next;
  });
  const warehouses = selectedWarehouse && !(warehousesQuery.data ?? []).some((entry) => entry.id === selectedWarehouse.id)
    ? [selectedWarehouse, ...(warehousesQuery.data ?? [])]
    : (warehousesQuery.data ?? []);
  const warehouseName = warehouses.find((entry) => entry.id === warehouseId)?.name ?? '';

  // «Revisar» valida y muestra el resumen; la recepción real ocurre al confirmar.
  function goToReview(event) {
    event.preventDefault();
    let problem = '';
    const missingLot = chosen.filter((line) => line.track_lots && !(values[line.line_no]?.lot_code ?? '').trim());
    const invalid = chosen.filter((line) => {
      const quantity = Number(quantityOf(line));
      return !(quantity > 0) || quantity > Number(line.remaining);
    });
    if (!chosen.length) problem = 'Cargá la cantidad de al menos un material.';
    else if (missingLot.length) {
      problem = `Falta el lote de ${contar(missingLot.length, 'material', 'materiales')}: ${missingLot[0].item_name}${missingLot.length > 1 ? ' y otros' : ''}.`;
    } else if (invalid.length) {
      problem = `Revisá la cantidad de ${invalid.length === 1 ? invalid[0].item_name : `${invalid.length} materiales`}: debe ser mayor que cero y no superar lo pendiente.`;
    }
    if (problem) {
      notifyError(new Error(problem));
      return;
    }
    setError('');
    setReview(true);
  }

  async function submit() {
    if (busy) return;
    const payload = chosen.map((line) => {
      const entry = values[line.line_no] ?? {};
      const knownLot = (queryClient.getQueryData([
        'stock-lots', user?.id, activeCompanyId, line.item_id, null,
      ]) ?? []).find((lot) => (
        lot.code.toLocaleLowerCase() === (entry.lot_code ?? '').trim().toLocaleLowerCase()
      ));

      return {
        line_no: line.line_no,
        quantity: quantityOf(line),
        warehouse_id: warehouseId,
        lot_code: line.track_lots ? entry.lot_code?.trim() : null,
        expires_on: line.track_lots ? knownLot?.expires_on ?? entry.expires_on ?? null : null,
      };
    });

    setBusy(true);
    setError('');
    try {
      await receivePurchaseOrder(activeCompanyId, order.id, requestId.current, note, payload);
      requestId.current = crypto.randomUUID();
      await Promise.allSettled([
        'purchase-orders', 'stock-summary', 'stock-balances', 'stock-lot-breakdown', 'stock-lots', 'stock-movements',
      ].map((name) => queryClient.invalidateQueries({ queryKey: [name, user?.id, activeCompanyId] })).concat(
        queryClient.invalidateQueries({ queryKey: ['purchase-receivable', user?.id, activeCompanyId, order.id] }),
        queryClient.invalidateQueries({ queryKey: ['purchase-receipts', user?.id, activeCompanyId, order.id] }),
      ));
      notifySuccess('Recepción registrada', 'El stock ya se actualizó.');
      onClose();
    } catch (failure) {
      setError(notifyError(failure));
      if (!failure?.code || /fetch|network|timeout/i.test(failure.message)) {
        setReviewRequired(true);
        setReview(false);
        await Promise.allSettled([
          queryClient.invalidateQueries({ queryKey: ['purchase-orders', user?.id, activeCompanyId] }),
          queryClient.invalidateQueries({ queryKey: ['purchase-receivable', user?.id, activeCompanyId, order.id] }),
          queryClient.invalidateQueries({ queryKey: ['purchase-receipts', user?.id, activeCompanyId, order.id] }),
        ]);
      } else {
        requestId.current = crypto.randomUUID();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      ancho
      abierto
      titulo={`Recibir mercadería · Orden Nº ${order.number}`}
      descripcion={order.supplier_name}
      pasos={['Cargar', 'Revisar']}
      paso={review ? 1 : 0}
      ocupado={busy}
      onCerrar={onClose}
      pie={review ? (
        <>
          <Boton disabled={busy} onClick={() => setReview(false)}>Volver</Boton>
          <Boton variante="principal" cargando={busy} onClick={submit}>Sí, recibir</Boton>
        </>
      ) : (
        <>
          <Boton onClick={onClose}>Cancelar</Boton>
          <Boton variante="principal" type="submit" form="recepcion"
            disabled={!pending.length || warehousesQuery.isPending || Boolean(warehousesQuery.error)}>
            Revisar
          </Boton>
        </>
      )}
    >
      {linesQuery.error && <p role="alert" className="cmp-error">{friendlyError(linesQuery.error)}</p>}
      {linesQuery.isPending && <p className="dx-nota">Buscando lo pendiente…</p>}

      <form id="recepcion" onSubmit={goToReview} hidden={review} className="cmp-oculta">
        <div className="cmp-pares">
          <label>
            Buscar depósito
            <input value={warehouseSearch} disabled={reviewRequired} placeholder="Nombre o código"
              onChange={(event) => setWarehouseSearch(event.target.value)} />
          </label>
          <label>
            Depósito de recepción *
            <select required value={warehouseId} disabled={reviewRequired}
              onChange={(event) => {
                setWarehouseId(event.target.value);
                setSelectedWarehouse(warehouses.find((entry) => entry.id === event.target.value) ?? null);
              }}>
              <option value="">Seleccionar depósito</option>
              {warehouses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
        </div>
        {warehousesQuery.error && <p className="cmp-error">{friendlyError(warehousesQuery.error)}</p>}
        {pending.length > 0 && (
          <>
            <p className="dx-nota">
              <strong>{chosen.length}</strong> de {contar(pending.length, 'material', 'materiales')} para recibir.
              Poné 0 en lo que no llegó.
            </p>
            <div className="cmp-botones">
              <Boton disabled={reviewRequired} onClick={() => setAll()}>Llegó todo lo pendiente</Boton>
              <Boton disabled={reviewRequired} onClick={() => setAll('0')}>Poner todo en 0</Boton>
            </div>
          </>
        )}
        {pending.length > 8 && <Filtros texto={lineSearch} onBuscar={setLineSearch} etiqueta="Buscar material pendiente" />}
        {!linesQuery.isPending && !linesQuery.error && !pending.length && (
          <p className="dx-nota">No quedan cantidades pendientes.</p>
        )}
        <ul className="cmp-filas">
          {linesPager.visible.map((line) => {
            const value = values[line.line_no] ?? {};
            const quantity = quantityOf(line);
            return (
              <li key={line.line_no} className="cmp-bloque">
                <label className="cmp-recibir">
                  <span>
                    {line.item_name}
                    <small className="cmp-sub">
                      {line.item_code} · pendiente {cantidad(line.remaining, { unidad: line.unit_symbol })} de {cantidad(line.quantity)}
                    </small>
                  </span>
                  <input type="number" min="0" max={line.remaining} step="0.000001" disabled={reviewRequired}
                    aria-label={`Cantidad que llegó de ${line.item_name}`} value={quantity}
                    onChange={(event) => update(line.line_no, { quantity: event.target.value })} />
                </label>
                {line.track_lots && Number(quantity) > 0 && (
                  <LotFields companyId={activeCompanyId} userId={user?.id} line={line} value={value}
                    update={update} disabled={reviewRequired} />
                )}
              </li>
            );
          })}
        </ul>
        <ListPager pager={linesPager} noun={['material pendiente', 'materiales pendientes']} sizes={[10, 25, 50]} />
        <label>
          Motivo o número de remito *
          <textarea required minLength={3} maxLength={430} rows={2} disabled={reviewRequired} value={note}
            placeholder="Ej.: Entrega parcial, remito 2841" onChange={(event) => setNote(event.target.value)} />
        </label>
        {reviewRequired && (
          <div className="cmp-aviso" role="alert">
            <p>
              Hubo un corte al confirmar. Cerrá esta ventana y revisá «Ver recepciones». Para reintentar sin
              duplicar, no cambies los datos; iniciá una solicitud nueva solo si comprobaste que no se registró.
            </p>
            <Boton onClick={() => { requestId.current = crypto.randomUUID(); setReviewRequired(false); }}>
              Ya revisé: iniciar nueva solicitud
            </Boton>
          </div>
        )}
      </form>

      {review && (
        <section className="cmp-bloque">
          <p>
            Vas a ingresar <strong>{contar(chosen.length, 'material', 'materiales')}</strong> al depósito{' '}
            <strong>{warehouseName}</strong>. El stock se actualiza ahora. <strong>Después no se puede anular.</strong>
          </p>
          <ul className="cmp-filas cmp-desplazable">
            {chosen.map((line) => (
              <li key={line.line_no} className="cmp-par">
                <span>{line.item_name}</span>
                <span>{cantidad(quantityOf(line), { unidad: line.unit_symbol })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p className="cmp-error" role="alert">{error}</p>}
    </Dialogo>
  );
}
