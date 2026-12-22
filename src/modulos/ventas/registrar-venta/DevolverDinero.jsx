import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { getTreasuryBalances } from '../../finanzas/tesoreria/treasury';
import { refundSaleCredit } from '../compartido/sales';

const importeValido = (importe, credit) =>
  /^\d+(?:\.\d{1,2})?$/.test(importe) && Number(importe) > 0 && Number(importe) <= credit;

/* Devolución de plata a favor del cliente. Queda montado con la venta: no regenera request_id al reintentar. */
export default function DevolverDinero({ abierto, sale, credit, onCerrar, onActualizar }) {
  const { activeCompanyId, user } = useAuth();
  const client = useQueryClient();
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState('');
  const [reason, setReason] = useState('');
  const [paso, setPaso] = useState(0);
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const accountsQuery = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId),
    enabled: Boolean(activeCompanyId && abierto),
  });
  const accounts = (accountsQuery.data ?? []).filter((entry) => entry.active);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!importeValido(amount, credit)) {
      notifyError(new Error('El reintegro debe ser mayor a cero y no superar el saldo a favor.'));
      return;
    }
    if (!paso) {
      setPaso(1);
      return;
    }
    setBusy(true);
    try {
      await refundSaleCredit(activeCompanyId, sale.id, account, amount, reason, requestId);
      setRequestId(crypto.randomUUID());
      setAmount('');
      setReason('');
      setPaso(0);
      await onActualizar();
      await client.invalidateQueries({ queryKey: ['sale-credit', user?.id, activeCompanyId, sale.id] });
      notifySuccess('Reintegro registrado', 'Se descontó el dinero de la cuenta seleccionada.');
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
      titulo={`Devolver dinero · Venta Nº ${sale.number}`}
      descripcion={`Saldo a favor del cliente: ${dinero(credit)}.`}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={() => (paso ? setPaso(0) : onCerrar())}>{paso ? 'Volver' : 'Cerrar'}</Boton>
          <Boton type="submit" form="devolver-dinero" variante="principal" cargando={busy}
            disabled={!accounts.length}>
            {paso ? 'Confirmar reintegro' : 'Revisar'}
          </Boton>
        </>
      )}
    >
      <form id="devolver-dinero" onSubmit={submit}>
        <div className="dx-bloque" hidden={paso !== 0}>
          <label>
            Cuenta de salida
            <select required value={account} onChange={(event) => setAccount(event.target.value)}>
              <option value="">Seleccionar cuenta…</option>
              {accounts.map((entry) => (
                <option key={entry.account_id} value={entry.account_id}>
                  {entry.name} · {entry.kind === 'caja' ? 'Efectivo' : 'Cuenta'}
                </option>
              ))}
            </select>
          </label>
          <label>
            Importe
            <input type="number" min="0.01" max={credit} step="0.01" required value={amount}
              onChange={(event) => setAmount(event.target.value)} />
          </label>
          <label>
            Motivo
            <input required minLength={5} maxLength={240} value={reason}
              onChange={(event) => setReason(event.target.value)} />
          </label>
        </div>
        {paso === 1 && (
          <p>
            Salen <strong>{dinero(amount)}</strong> de {accounts.find((entry) => entry.account_id === account)?.name}.
            Queda registrado en Caja y bancos y no se puede deshacer.
          </p>
        )}
      </form>
    </Dialogo>
  );
}
