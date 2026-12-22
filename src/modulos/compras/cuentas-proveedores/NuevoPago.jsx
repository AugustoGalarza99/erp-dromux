import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Paginas from '../../../compartido/componentes/Paginas';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { getTreasuryBalances } from '../../finanzas/tesoreria/treasury';
import { actualizarPagos } from './actualizarPagos';
import ElegirProveedorCuenta from './ElegirProveedorCuenta';
import { createPaymentOrder, payableOrders } from './supplierFinance';

/* Carga un pago como borrador, repartido entre las órdenes de compra del proveedor. */
export default function NuevoPago({ abierto, proveedor, onCerrar, onCreado }) {
  const { activeCompanyId: company, user, can } = useAuth();
  const client = useQueryClient();
  const { supplier } = proveedor;
  const [form, setForm] = useState({ account: '', date: hoy(), note: 'Pago a proveedor', reference: '' });
  const [picked, setPicked] = useState({});
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  const enabled = Boolean(company && can('finanzas', 'ver') && abierto);
  const accounts = useQuery({
    queryKey: ['treasury-balances', user?.id, company],
    queryFn: () => getTreasuryBalances(company),
    enabled,
  });
  const pending = useQuery({
    queryKey: ['supplier-payables', user?.id, company, supplier?.id, page],
    queryFn: () => payableOrders(company, supplier.id, page),
    enabled: Boolean(enabled && supplier),
  });
  const total = Object.values(picked).reduce((sum, amount) => sum + Number(amount || 0), 0);

  useEffect(() => {
    setPicked({});
    setPage(0);
    setError('');
  }, [supplier?.id, company]);
  useEffect(() => {
    request.current = null;
  }, [company]);

  async function save(event) {
    event.preventDefault();
    if (busy || !supplier || total <= 0) return;
    const values = {
      ...form,
      supplier: supplier.id,
      lines: Object.entries(picked)
        .filter(([, amount]) => Number(amount) > 0)
        .map(([order_id, amount]) => ({ order_id, amount })),
    };
    const fingerprint = JSON.stringify(values);
    if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    try {
      await createPaymentOrder(company, values, request.current.id);
      request.current = null;
      setPicked({});
      await actualizarPagos(client);
      notifySuccess('Pago guardado como borrador', 'Confirmalo cuando esté hecho.');
      onCreado();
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
      ocupado={busy}
      titulo="Nuevo pago"
      descripcion="Se guarda como borrador: Caja y bancos cambia recién al confirmarlo."
      onCerrar={onCerrar}
      pie={(
        <>
          <p className="cmp-total">Total <strong>{dinero(total)}</strong></p>
          <Boton onClick={onCerrar} disabled={busy}>Cancelar</Boton>
          <Boton variante="principal" type="submit" form="nuevo-pago" cargando={busy}
            disabled={!supplier || total <= 0 || !supplier.active}>
            Guardar borrador
          </Boton>
        </>
      )}
    >
      <ElegirProveedorCuenta proveedor={proveedor} />
      {!supplier ? (
        <p className="dx-nota">Elegí un proveedor para ver las órdenes pendientes de pago.</p>
      ) : (
        <form id="nuevo-pago" onSubmit={save}>
          <p className="dx-nota">Repartí el importe entre sus órdenes. Se admiten pagos parciales y adelantos hasta el total de cada una.</p>
          <div className="cmp-pares">
            <label>
              Cuenta de pago
              <select required value={form.account} onChange={(event) => setForm({ ...form, account: event.target.value })}>
                <option value="">Seleccionar cuenta</option>
                {(accounts.data ?? []).filter((entry) => entry.active).map((entry) => (
                  <option key={entry.account_id} value={entry.account_id}>{entry.name}</option>
                ))}
              </select>
            </label>
            <label>
              Fecha del pago
              <input required type="date" max={hoy()} value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })} />
            </label>
          </div>
          {(accounts.error || pending.error) && (
            <p className="cmp-error" role="alert">{friendlyError(accounts.error || pending.error)}</p>
          )}
          {pending.data && !pending.data.rows?.length && <p className="dx-nota">No tiene órdenes pendientes de pago.</p>}
          <ul className="cmp-filas">
            {(pending.data?.rows ?? []).map((row) => (
              <li key={row.id}>
                <label className="cmp-recibir">
                  <span>Orden Nº {row.number}<small className="cmp-sub">Pendiente de pago {dinero(row.remaining)}</small></span>
                  <input type="number" min="0" step="0.01" max={row.remaining} value={picked[row.id] ?? ''}
                    placeholder="Importe" onChange={(event) => setPicked({ ...picked, [row.id]: event.target.value })} />
                </label>
              </li>
            ))}
          </ul>
          <Paginas pagina={page} total={pending.data?.count ?? 0} onCambiar={setPage} nombre={['orden', 'órdenes']} />
          <label>
            Referencia
            <input maxLength={120} value={form.reference} placeholder="Transferencia, comprobante o cheque"
              onChange={(event) => setForm({ ...form, reference: event.target.value })} />
          </label>
          <label>
            Detalle
            <input required minLength={3} maxLength={240} value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </label>
          {error && <p className="cmp-error" role="alert">{error}</p>}
        </form>
      )}
    </Dialogo>
  );
}
