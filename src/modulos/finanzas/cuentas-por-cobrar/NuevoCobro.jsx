import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, hoy } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores';
import { postSalePayment } from './receivables';

function toCents(value) {
  const raw = String(value ?? '');
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

/*
 * Cobro de una venta. Queda montado con la venta elegida: el request_id no se regenera al reintentar.
 */
export default function NuevoCobro({ abierto, sale, accounts, onCerrar, onRegistrado }) {
  const { activeCompanyId, can } = useAuth();
  // Quien maneja Caja y bancos elige la cuenta; quien solo cobra, no: administración la asigna después.
  const eligeCuenta = can('finanzas', 'crear');
  const inicial = () => (Number(sale.outstanding) > 0 ? String(sale.outstanding) : '');
  const [amount, setAmount] = useState(inicial);
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('transferencia');
  const [paidOn, setPaidOn] = useState(hoy);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('Cobro de venta');
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const balanceCents = toCents(sale.outstanding);
  const amountCents = toCents(amount);
  const validAmount = amountCents != null && balanceCents != null &&
    amountCents > 0n && amountCents <= balanceCents;

  const cambiar = (set) => (event) => {
    set(event.target.value);
    setRequestId(crypto.randomUUID());
  };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (eligeCuenta && !accountId) {
      notifyError(new Error('Elegí una cuenta de tesorería para este cobro.'));
      return;
    }
    if (!validAmount) {
      notifyError(new Error('El monto debe ser mayor a cero y no superar el saldo pendiente.'));
      return;
    }
    setBusy(true);
    try {
      await postSalePayment(activeCompanyId, {
        saleId: sale.sale_id, amount, method, paidOn, reference, note, accountId,
      }, requestId);
      setRequestId(crypto.randomUUID());
      setReference('');
      await onRegistrado();
      notifySuccess('Cobro registrado', `Venta Nº ${sale.sale_number} · ${dinero(amount)}`);
      const resto = Number(balanceCents - amountCents) / 100;
      setAmount(resto > 0 ? String(resto) : '');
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
      titulo={`Cobrar venta Nº ${sale.sale_number}`}
      descripcion={`${sale.customer_name} · por cobrar ${dinero(sale.outstanding)}`}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cerrar</Boton>
          <Boton type="submit" form="nuevo-cobro" variante="principal" cargando={busy}
            disabled={!validAmount || (eligeCuenta && !accountId) || !can('ventas_cobranzas', 'crear')}>
            Registrar cobro
          </Boton>
        </>
      )}
    >
      <form id="nuevo-cobro" onSubmit={submit}>
        <div className="dx-pares">
          <label>Monto a cobrar
            <input required type="number" min="0.01" step="0.01" value={amount} onChange={cambiar(setAmount)} />
          </label>
          <label>Fecha del cobro
            <input required type="date" value={paidOn} onChange={cambiar(setPaidOn)} />
          </label>
        </div>
        {eligeCuenta && (
          <label>Cuenta que recibe el cobro
            <select required value={accountId} onChange={cambiar(setAccountId)}>
              <option value="">Elegí una cuenta</option>
              {accounts.map((account) => <option key={account.account_id} value={account.account_id}>{account.name}</option>)}
            </select>
          </label>
        )}
        {eligeCuenta && !accounts.length && <p className="dx-nota">Creá primero una cuenta en Caja y bancos.</p>}
        <label>Medio de pago
          <select value={method} onChange={cambiar(setMethod)}>
            {Object.entries(MEDIO_PAGO_ETIQUETA).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>Referencia (opcional)
          <input maxLength={100} value={reference} placeholder="Número de transferencia, cheque…" onChange={cambiar(setReference)} />
        </label>
        <label>Observaciones
          <textarea maxLength={500} value={note} onChange={cambiar(setNote)} />
        </label>
      </form>
    </Dialogo>
  );
}
