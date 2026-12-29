import { useEffect, useRef, useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import { usePagedList } from '../../../compartido/componentes/ListPager';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { lotLabel } from '../../../compartido/utilidades/display';
import { cantidad } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { cantidadSinRemito } from '../../ventas/compartido/estadoVenta';
import { issueSaleDeliveryNote } from './deliveryNotes';
import { validAmount } from './RenglonRemito';
import RevisionRemito from './RevisionRemito';

/* Entrega de una venta: documenta lo entregado, no vuelve a descontar stock. */
export default function RemitoVenta({
  sales = [],
  notes = [],
  selector,
  initialSaleId = '',
  onIssued,
  onCancel,
  onBusyChange,
}) {
  const { activeCompanyId, can } = useAuth();
  const [saleId, setSaleId] = useState(initialSaleId);
  const [saleQuantities, setSaleQuantities] = useState({});
  const [recipient, setRecipient] = useState('');
  const [note, setNote] = useState('Entrega de mercadería');
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    onBusyChange?.(busy);
    // Al emitir, el formulario se cierra: sin esto la pantalla quedaría ocupada.
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);

  const initializedSale = useRef(null);
  const selectedSale = sales.find((sale) => sale.id === saleId);
  // Una empresa sin el módulo Stock vende sin depósito: no hubo descuento.
  const desconto = Boolean(selectedSale?.sale_lines.some((line) => line.warehouse_id));
  const saleRemaining = (sale, line) => cantidadSinRemito(sale, line, notes);
  // Solo se reinicia al cambiar de empresa. Al abrir no, porque borraría las líneas sugeridas.
  const shownCompany = useRef(activeCompanyId);
  useEffect(() => {
    if (shownCompany.current === activeCompanyId) return;
    shownCompany.current = activeCompanyId;
    setRequestId(crypto.randomUUID());
  }, [activeCompanyId]);

  useEffect(() => {
    if (
      initialSaleId &&
      initializedSale.current !== initialSaleId &&
      sales.some((sale) => sale.id === initialSaleId)
    ) {
      initializedSale.current = initialSaleId;
      selectSale(initialSaleId);
    }
  }, [initialSaleId, sales]);

  function selectSale(id) {
    setSaleId(id);
    const sale = sales.find((entry) => entry.id === id);
    if (!sale) {
      setSaleQuantities({});
      return;
    }
    setRecipient(sale.customer_name);
    setSaleQuantities(
      Object.fromEntries(
        sale.sale_lines.map((line) => [
          line.line_no,
          String(Number(saleRemaining(sale, line).toFixed(6))),
        ]),
      ),
    );
  }

  const pendientes = (selectedSale?.sale_lines ?? [])
    .filter((line) => saleRemaining(selectedSale, line) > 0.000001);
  const reviewRows = reviewing
    ? (selectedSale?.sale_lines ?? [])
        .filter((line) => Number(saleQuantities[line.line_no]) > 0)
        .map((line) => ({
          key: line.line_no,
          name: line.item_name,
          warehouse: '',
          lot: line.lot_code,
          quantity: cantidad(saleQuantities[line.line_no], { unidad: line.unit_symbol }),
        }))
    : [];
  const reviewPager = usePagedList(reviewRows, { pageSize: 25, resetKey: String(reviewing) });

  async function submit(event) {
    event.preventDefault();
    const saleLines =
      selectedSale?.sale_lines
        .filter((line) => Number(saleQuantities[line.line_no]) > 0)
        .map((line) => ({
          line_no: line.line_no,
          quantity: saleQuantities[line.line_no],
        })) ?? [];
    if (
      busy ||
      !selectedSale ||
      !saleLines.length ||
      saleLines.some(
        (line) =>
          !validAmount(line.quantity) ||
          Number(line.quantity) >
            saleRemaining(
              selectedSale,
              selectedSale.sale_lines.find((entry) => entry.line_no === line.line_no),
            ),
      )
    ) {
      notifyError(new Error('Revisá la venta y las cantidades.'));
      return;
    }
    // Primer envío: se muestra el resumen. Recién el segundo emite el remito.
    if (!reviewing) {
      setReviewing(true);
      return;
    }
    setBusy(true);
    try {
      const id = await issueSaleDeliveryNote(
        activeCompanyId,
        { saleId, recipient, note, lines: saleLines },
        requestId,
      );
      setRequestId(crypto.randomUUID());
      notifySuccess(
        'Remito emitido',
        desconto ? 'Se documentó la entrega; la venta ya había descontado el stock.' : 'Quedó documentada la entrega.',
      );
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
      <div className="dx-bloque" hidden={reviewing}>
        <label>
          Venta registrada
          <select
            required
            value={saleId}
            disabled={!!initialSaleId}
            onChange={(event) => selectSale(event.target.value)}
          >
            <option value="">Seleccionar venta…</option>
            {sales.map((sale) => (
              <option key={sale.id} value={sale.id}>
                Nº {sale.number} · {sale.customer_name}
              </option>
            ))}
          </select>
        </label>
        <div className="stk-pares">
          <label>
            Destinatario / sector
            <input
              required
              minLength={3}
              maxLength={120}
              value={recipient}
              placeholder="Nombre de quien recibe o sector"
              onChange={(event) => setRecipient(event.target.value)}
            />
          </label>
          <label>
            Motivo / observaciones
            <input
              required
              minLength={3}
              maxLength={300}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
        </div>
        {selectedSale && (
          <>
            <p className="dx-nota">
              {desconto && 'La venta ya descontó el stock: el remito no lo descuenta otra vez. '}
              Indicá cuánto entregás ahora; podés completar la venta en varias entregas.
            </p>
            {!pendientes.length && <p className="dx-nota">Esta venta ya tiene remito por todo lo vendido.</p>}
            <ul className="dx-renglones holgados">
              {pendientes.map((line) => {
                const remaining = saleRemaining(selectedSale, line);
                return (
                  <li className="dx-renglon" key={line.line_no}>
                    <div>
                      <strong>{line.item_name}</strong>
                      <span className="dx-sub">
                        Falta remitir {cantidad(remaining.toFixed(6), { unidad: line.unit_symbol })}
                        {line.lot_code && ` · Lote ${lotLabel(line.lot_code)}`}
                      </span>
                    </div>
                    <label>
                      Entregar ahora
                      <input
                        type="number"
                        min="0"
                        step="0.000001"
                        max={remaining}
                        value={saleQuantities[line.line_no] ?? ''}
                        onChange={(event) =>
                          setSaleQuantities((current) => ({
                            ...current,
                            [line.line_no]: event.target.value,
                          }))
                        }
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {reviewing && (
        <RevisionRemito
          encabezado={(
            <>
              Para <strong>{recipient}</strong> · {note}
              {selectedSale && ` · Venta Nº ${selectedSale.number}`}
            </>
          )}
          pager={reviewPager}
          total={reviewRows.length}
          efecto={desconto
            ? 'No se descuenta stock: la venta ya lo hizo. Solo queda documentada la entrega.'
            : 'Queda documentada la entrega.'}
        />
      )}

      <div className="dx-dialogo-pie">
        <Boton disabled={busy} onClick={reviewing ? () => setReviewing(false) : onCancel}>
          {reviewing ? 'Volver a editar' : 'Cancelar'}
        </Boton>
        <Boton
          type="submit"
          variante="principal"
          cargando={busy}
          disabled={!can('ventas_entregas', 'crear')}
        >
          {!reviewing ? 'Revisar entrega' : 'Emitir remito'}
        </Boton>
      </div>
    </form>
  );
}
