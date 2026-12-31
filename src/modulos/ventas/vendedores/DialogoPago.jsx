import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, hoy } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { getTreasuryBalances } from '../../finanzas/tesoreria/treasury';
import { paySettlement } from './comisiones';

/* Se paga entera y una sola vez. Con Finanzas sale de una cuenta; sin Finanzas queda anotado. */
export default function DialogoPago({ liquidacion, onCerrar, onListo }) {
  const { activeCompanyId, user, planIncluye } = useAuth();
  const conFinanzas = planIncluye('finanzas');
  const [datos, setDatos] = useState({ fecha: hoy(), medio_pago: 'transferencia', cuenta_id: '', nota: '' });
  const [ocupado, setOcupado] = useState(false);
  const [solicitud] = useState(() => crypto.randomUUID());
  const cuentas = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId),
    enabled: Boolean(activeCompanyId) && conFinanzas,
  });
  // El efectivo sale de una caja.
  const disponibles = (cuentas.data ?? []).filter((c) => c.active && (datos.medio_pago !== 'efectivo' || c.kind === 'caja'));
  const cambiar = (campo) => (e) => setDatos((actual) => ({
    ...actual, [campo]: e.target.value, ...(campo === 'medio_pago' ? { cuenta_id: '' } : {}),
  }));

  async function enviar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await paySettlement(activeCompanyId, liquidacion.liquidacion_id,
        { ...datos, cuenta_id: conFinanzas ? datos.cuenta_id : null }, solicitud);
      notifySuccess('Pago registrado');
      await onListo();
      onCerrar();
    } catch (error) {
      notifyError(error);
      setOcupado(false);
    }
  }

  return (
    <Dialogo abierto ocupado={ocupado} onCerrar={onCerrar}
      titulo={`Pagar ${dinero(liquidacion.importe)} a ${liquidacion.nombre}`}
      pie={(
        <>
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" form="pago-comision" variante="principal" cargando={ocupado}>Registrar pago</Boton>
        </>
      )}>
      <form id="pago-comision" onSubmit={enviar} className="dx-bloque">
        <Campo etiqueta="Fecha del pago" type="date" required max={hoy()} value={datos.fecha} onChange={cambiar('fecha')} />
        <Campo etiqueta="Cómo se paga" como="select" value={datos.medio_pago} onChange={cambiar('medio_pago')}>
          <option value="transferencia">Transferencia</option>
          <option value="efectivo">Efectivo</option>
          <option value="otro">Otro</option>
        </Campo>
        {conFinanzas && (
          <Campo etiqueta="De qué cuenta sale" como="select" required value={datos.cuenta_id} onChange={cambiar('cuenta_id')}
            ayuda={cuentas.data && !disponibles.length ? 'No hay una cuenta que sirva para ese medio de pago.' : undefined}>
            <option value="">Elegir cuenta…</option>
            {disponibles.map((c) => <option key={c.account_id} value={c.account_id}>{c.name}</option>)}
          </Campo>
        )}
        <Campo etiqueta="Nota (opcional)" maxLength={300} value={datos.nota} onChange={cambiar('nota')} />
      </form>
    </Dialogo>
  );
}
