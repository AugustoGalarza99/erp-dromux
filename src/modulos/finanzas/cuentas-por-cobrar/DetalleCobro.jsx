import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, ReceiptText } from 'lucide-react';
import Avance from '../../../compartido/componentes/Avance';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores';
import NuevoCobro from './NuevoCobro';
import { listSalePayments, reverseSalePayment } from './receivables';
import { estadoCobro } from './estadoCobro';

export default function DetalleCobro({ sale, accounts, onActualizar }) {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [cobrando, setCobrando] = useState(false);
  const [reversing, setReversing] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const paymentsQuery = useQuery({
    queryKey: ['sale-payments', user?.id, activeCompanyId, sale.sale_id],
    queryFn: () => listSalePayments(activeCompanyId, sale.sale_id),
    enabled: Boolean(activeCompanyId),
  });
  const payments = paymentsQuery.data ?? [];
  const estado = estadoCobro(sale);
  const porCobrar = Number(sale.outstanding);
  const total = Number(sale.total);
  const puedeCobrar = porCobrar > 0 && can('ventas_cobranzas', 'crear');

  const actualizar = () => Promise.all([
    onActualizar(),
    client.invalidateQueries({ queryKey: ['sale-payments', user?.id, activeCompanyId] }),
    client.invalidateQueries({ queryKey: ['sale-credit', user?.id, activeCompanyId, sale.sale_id] }),
  ]);

  async function reverse(event) {
    event.preventDefault();
    if (!reversing || busy) return;
    setBusy(true);
    try {
      await reverseSalePayment(activeCompanyId, reversing.id, reason);
      await actualizar();
      setReversing(null);
      notifySuccess('Cobro anulado', 'El saldo pendiente se actualizó.');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  let sigue;
  if (total === 0) sigue = { titulo: 'Anulada o devuelta por completo', texto: 'No queda nada por cobrar.' };
  else if (porCobrar > 0) {
    sigue = puedeCobrar
      ? { titulo: 'Registrar el cobro', texto: `Faltan cobrar ${dinero(porCobrar)}. Puede ser total o en parte.` }
      : { titulo: 'Falta cobrarla', texto: 'La cobra alguien con permiso para registrar cobros.' };
  } else sigue = { titulo: 'Cobrada', texto: 'La venta está totalmente cobrada.' };

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Venta Nº {sale.sale_number}</h2>
          <p>{sale.customer_name}</p>
        </div>
        <div className="dx-grupo">
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[[
            can('ventas_pedidos', 'ver') && { nombre: 'Ver la venta', icono: <ReceiptText size={16} />, a: `/sales/orders?id=${sale.sale_id}` },
          ]]} />
        </div>
      </header>

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {puedeCobrar && <Boton variante="principal" onClick={() => setCobrando(true)}>Registrar cobro</Boton>}
      </LoQueSigue>

      <Datos datos={[
        { nombre: 'Por cobrar', valor: dinero(sale.outstanding) },
        { nombre: 'Total', valor: dinero(sale.total) },
        { nombre: 'Fecha', valor: fecha(sale.created_at) },
      ]} />
      {total > 0 && (
        <Avance hecho={Math.min(Number(sale.paid), total)} total={total} resumen={dinero(sale.paid)} texto="cobrados" />
      )}
      {Number(sale.paid) > total && (
        <p className="dx-nota">Hay cobros anteriores a la devolución. Revisá el reintegro en la venta.</p>
      )}

      <section className="dx-bloque">
        <h3>Cobros registrados</h3>
        {paymentsQuery.error && <p role="alert" className="dx-error">{friendlyError(paymentsQuery.error)}</p>}
        {paymentsQuery.data && !payments.length && <p className="dx-nota">No se registraron cobros todavía.</p>}
        <ul className="dx-renglones holgados">
          {payments.map((payment) => (
            <li key={payment.id} className="dx-renglon">
              <div>
                <strong>{dinero(payment.amount)} · {MEDIO_PAGO_ETIQUETA[payment.method]}</strong>
                <span className="dx-sub">{fecha(payment.paid_on)}{payment.reference ? ` · ${payment.reference}` : ''}</span>
                {payment.reversal && <span className="dx-sub dx-error">Anulado: {payment.reversal.reason}</span>}
              </div>
              {!payment.reversal && can('ventas_cobranzas', 'gestionar') && (
                <Boton variante="destructivo" disabled={busy}
                  onClick={() => { setReason(''); setReversing(payment); }}>
                  <Ban size={16} aria-hidden="true" /> Anular
                </Boton>
              )}
            </li>
          ))}
        </ul>
      </section>

      <NuevoCobro abierto={cobrando} sale={sale} accounts={accounts}
        onCerrar={() => setCobrando(false)} onRegistrado={actualizar} />
      <Dialogo
        abierto={Boolean(reversing)}
        ocupado={busy}
        titulo="¿Seguro que querés anular este cobro?"
        descripcion="El importe deja de contar como pagado. El registro y el motivo quedan en el historial."
        onCerrar={() => setReversing(null)}
        pie={(
          <>
            <Boton disabled={busy} onClick={() => setReversing(null)}>Volver</Boton>
            <Boton type="submit" form="anular-cobro" variante="destructivo" cargando={busy}>Anular cobro</Boton>
          </>
        )}
      >
        <form id="anular-cobro" onSubmit={reverse}>
          <label>Motivo de anulación
            <textarea required minLength={5} maxLength={300} value={reason}
              onChange={(event) => setReason(event.target.value)} />
          </label>
        </form>
      </Dialogo>
    </div>
  );
}
