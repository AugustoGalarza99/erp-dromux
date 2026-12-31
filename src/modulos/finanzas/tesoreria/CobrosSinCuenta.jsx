import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Paginas from '../../../compartido/componentes/Paginas';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { assignSalePayment } from './treasury';

const POR_PAGINA = 10;

/* Un recibo puede cubrir varias ventas: entonces se nombra por el recibo. */
const nombreDe = ({ sale, receipt }) => (sale
  ? `Venta Nº ${sale.number} · ${sale.customer_name}`
  : `Recibo Nº ${receipt?.number} · ${receipt?.customer_name}`);

/* El efectivo entra solo en una caja, igual que al cobrar. */
const cuentasPara = (payment, accounts) =>
  (payment.method === 'efectivo' ? accounts.filter((row) => row.kind === 'caja') : accounts);

/* Cobros viejos que todavía no tienen cuenta: se asignan una sola vez. */
export default function CobrosSinCuenta({ payments, accounts, onAsignado }) {
  const { activeCompanyId, can } = useAuth();
  const [allocation, setAllocation] = useState({});
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const pagina = Math.min(page, Math.ceil(payments.length / POR_PAGINA) - 1);
  const visibles = payments.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);

  async function assign(paymentId) {
    const accountId = allocation[paymentId];
    if (!accountId || busy) return;
    setBusy(true);
    try {
      await assignSalePayment(activeCompanyId, paymentId, accountId);
      await onAsignado();
      notifySuccess('Cobro asignado a la cuenta');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Tarjeta titulo="Cobros sin cuenta">
      <p className="dx-nota">Elegí en qué cuenta entró cada cobro para que sume en su saldo.</p>
      <ul className="dx-renglones holgados">
        {visibles.map((payment) => (
          <li key={payment.id} className="dx-renglon">
            <div>
              {nombreDe(payment)}
              <span className="dx-sub">{fecha(payment.paid_on)} · {dinero(payment.amount)}</span>
            </div>
            {can('finanzas', 'editar') && (
              <span className="dx-grupo">
                <select className="fin-selector" aria-label={`Cuenta para el cobro: ${nombreDe(payment)}`}
                  value={allocation[payment.id] ?? ''}
                  onChange={(event) => setAllocation({ ...allocation, [payment.id]: event.target.value })}>
                  <option value="">Elegí una cuenta</option>
                  {cuentasPara(payment, accounts).map((row) => <option key={row.account_id} value={row.account_id}>{row.name}</option>)}
                </select>
                <Boton disabled={busy || !allocation[payment.id]} onClick={() => assign(payment.id)}>Asignar</Boton>
              </span>
            )}
          </li>
        ))}
      </ul>
      {payments.length > POR_PAGINA && (
        <Paginas pagina={pagina} total={payments.length} porPagina={POR_PAGINA} onCambiar={setPage} nombre={['cobro', 'cobros']} />
      )}
    </Tarjeta>
  );
}
