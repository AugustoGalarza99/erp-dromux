import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha, hoy } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { listPurchaseOrders } from '../../compras/compartido/purchases';
import { TIPOS_MOVIMIENTO } from './movimientos';
import { postTreasuryEntry } from './treasury';

const vacio = () => ({ kind: 'egreso', accountId: '', targetId: '', orderId: '', amount: '', note: '', date: hoy() });

/*
 * Gasto, ingreso, pago a proveedor o transferencia: cargar → revisar → confirmar.
 * Queda montado aunque se cierre; el request_id no se regenera al reintentar.
 */
export default function NuevoMovimiento({ abierto, accounts, onCerrar, onRegistrado }) {
  const { activeCompanyId, user, can } = useAuth();
  const [entry, setEntry] = useState(vacio);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [paso, setPaso] = useState(0);
  const [busy, setBusy] = useState(false);
  const orders = useQuery({
    queryKey: ['treasury-orders', user?.id, activeCompanyId],
    queryFn: () => listPurchaseOrders(activeCompanyId),
    enabled: Boolean(abierto && activeCompanyId && can('compras_ordenes', 'ver')),
  });
  const abiertas = (orders.data ?? []).filter((row) => row.status === 'abierta');
  const nombreCuenta = (id) => accounts.find((row) => row.account_id === id)?.name;
  const orden = abiertas.find((row) => row.id === entry.orderId);

  const cambiar = (cambios) => {
    setEntry((current) => ({ ...current, ...cambios }));
    setRequestId(crypto.randomUUID());
  };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (entry.kind === 'pago_proveedor' && !entry.orderId) {
      notifyError(new Error('Elegí una orden de compra abierta.'));
      return;
    }
    if (entry.kind === 'transferencia_salida' && !entry.targetId) {
      notifyError(new Error('Elegí la cuenta de destino.'));
      return;
    }
    if (!paso) {
      setPaso(1);
      return;
    }
    setBusy(true);
    try {
      await postTreasuryEntry(activeCompanyId, entry, requestId);
      setRequestId(crypto.randomUUID());
      setEntry((current) => ({ ...current, amount: '', note: '', orderId: '' }));
      setPaso(0);
      await onRegistrado();
      notifySuccess('Movimiento registrado');
      onCerrar();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      ocupado={busy}
      pasos={['Cargar', 'Revisar']}
      paso={paso}
      titulo="Registrar movimiento"
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={() => (paso ? setPaso(0) : onCerrar())}>{paso ? 'Volver' : 'Cerrar'}</Boton>
          <Boton type="submit" form="nuevo-movimiento" variante="principal" cargando={busy} disabled={!accounts.length}>
            {paso ? 'Confirmar movimiento' : 'Revisar'}
          </Boton>
        </>
      )}
    >
      <form id="nuevo-movimiento" onSubmit={submit}>
        <div className="dx-bloque" hidden={paso !== 0}>
          <label>Movimiento
            <select value={entry.kind} onChange={(event) => cambiar({ kind: event.target.value, orderId: '', targetId: '' })}>
              {['egreso', 'pago_proveedor', 'ingreso', 'transferencia_salida'].map((key) => (
                <option key={key} value={key}>{TIPOS_MOVIMIENTO[key]}</option>
              ))}
            </select>
          </label>
          <label>Cuenta de origen
            <select required value={entry.accountId} onChange={(event) => cambiar({ accountId: event.target.value })}>
              <option value="">Elegí una cuenta</option>
              {accounts.map((row) => <option key={row.account_id} value={row.account_id}>{row.name}</option>)}
            </select>
          </label>
          {entry.kind === 'transferencia_salida' && (
            <label>Cuenta de destino
              <select required value={entry.targetId} onChange={(event) => cambiar({ targetId: event.target.value })}>
                <option value="">Elegí una cuenta</option>
                {accounts.filter((row) => row.account_id !== entry.accountId).map((row) => (
                  <option key={row.account_id} value={row.account_id}>{row.name}</option>
                ))}
              </select>
            </label>
          )}
          {entry.kind === 'pago_proveedor' && (
            <label>Orden de compra
              <select required value={entry.orderId} onChange={(event) => cambiar({ orderId: event.target.value })}>
                <option value="">Elegí una orden abierta</option>
                {abiertas.map((row) => <option key={row.id} value={row.id}>Nº {row.number} · {row.supplier_name}</option>)}
              </select>
            </label>
          )}
          <div className="dx-pares">
            <label>Importe en pesos
              <input required type="number" min="0.01" step="0.01" value={entry.amount}
                onChange={(event) => cambiar({ amount: event.target.value })} />
            </label>
            <label>Fecha
              <input required type="date" max={hoy()} value={entry.date} onChange={(event) => cambiar({ date: event.target.value })} />
            </label>
          </div>
          <label>Detalle
            <textarea required minLength={3} maxLength={240} value={entry.note}
              onChange={(event) => cambiar({ note: event.target.value })} />
          </label>
        </div>
        {paso === 1 && (
          <div className="dx-bloque">
            <p>
              <strong>{TIPOS_MOVIMIENTO[entry.kind]} de {dinero(entry.amount)}</strong> · {nombreCuenta(entry.accountId)}
              {entry.targetId && ` → ${nombreCuenta(entry.targetId)}`}
              {orden && ` · Orden de compra Nº ${orden.number}`}
            </p>
            <p>{fecha(entry.date)} · {entry.note}</p>
            <p className="dx-nota">Queda registrado en el historial.</p>
          </div>
        )}
      </form>
    </Dialogo>
  );
}
