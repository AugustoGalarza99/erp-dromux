import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Download } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Pasos from '../../../compartido/componentes/Pasos';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { actualizarPagos } from './actualizarPagos';
import { cancelPaymentOrder, confirmPaymentOrder } from './supplierFinance';

export const ESTADOS_PAGO = {
  borrador: { nombre: 'Borrador', insignia: 'atencion' },
  pagado: { nombre: 'Pagado', insignia: 'bien' },
  cancelado: { nombre: 'Anulado', insignia: 'urgente' },
};

const COLUMNAS = [
  { clave: 'orden', titulo: 'Orden de compra', render: (line) => `Nº ${line.order?.number}` },
  { clave: 'amount', titulo: 'Importe', numero: true, render: (line) => dinero(line.amount) },
];

export default function DetallePago({ row }) {
  const { activeCompanyId: company, activeCompany, can } = useAuth();
  const client = useQueryClient();
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const draft = row.status === 'borrador';
  const canConfirm = draft && can('finanzas', 'crear');
  const estado = ESTADOS_PAGO[row.status];
  const lines = (row.lines ?? []).map((line, index) => ({ ...line, id: index }));

  async function apply() {
    if (busy || !action) return;
    setBusy(true);
    try {
      if (action === 'pay') await confirmPaymentOrder(company, row.id);
      else await cancelPaymentOrder(company, row.id);
      setAction(null);
      await actualizarPagos(client);
      notifySuccess(action === 'pay' ? 'Pago registrado en Caja y bancos' : 'Borrador anulado');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function print() {
    try {
      const { downloadPaymentOrder } = await import('./supplierPaymentPdf');
      downloadPaymentOrder(row, activeCompany?.name);
    } catch (error) {
      notifyError(error);
    }
  }

  let sigue = { titulo: 'Pago anulado', texto: 'No movió Caja y bancos.' };
  if (draft) {
    sigue = canConfirm
      ? { titulo: 'Confirmar cuando esté pagado', texto: 'Se descuenta de la cuenta elegida. Después no se puede anular.' }
      : { titulo: 'Falta confirmarlo', texto: 'Lo tiene que confirmar alguien con permiso de Finanzas.' };
  } else if (row.status === 'pagado') {
    sigue = { titulo: 'Pagado', texto: 'Ya figura en Caja y bancos y en la cuenta del proveedor.' };
  }

  return (
    <div className="cmp-detalle">
      <header className="cmp-cabeza">
        <div>
          <h2>Pago Nº {row.number}</h2>
          <p>{row.supplier?.name}</p>
        </div>
        <div className="cmp-cabeza-acciones">
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[
            [{ nombre: 'Descargar PDF', icono: <Download size={16} />, onClick: print }],
            [draft && can('finanzas', 'editar') && {
              nombre: 'Anular borrador', icono: <Ban size={16} />, destructiva: true, onClick: () => setAction('cancel'),
            }],
          ]} />
        </div>
      </header>
      <Pasos pasos={['Borrador', 'Pagado']} actual={0} terminado={row.status === 'pagado'}
        cortado={row.status === 'cancelado' ? 1 : undefined} />
      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {canConfirm && <Boton variante="principal" onClick={() => setAction('pay')}>Confirmar pago</Boton>}
      </LoQueSigue>
      <Datos datos={[
        { nombre: 'Importe', valor: dinero(row.amount) },
        { nombre: 'Fecha', valor: fecha(row.paid_on) },
      ]} />
      <p className="dx-nota">
        Cuenta: {row.account?.name} · {row.note}{row.reference && ` · ${row.reference}`}
      </p>
      <section className="cmp-bloque">
        <h3>Órdenes que paga</h3>
        <Tabla columnas={COLUMNAS} filas={lines} porPagina={25} />
      </section>

      <Dialogo
        abierto={Boolean(action)}
        ocupado={busy}
        titulo={action === 'pay' ? '¿Confirmar este pago?' : '¿Anular el borrador?'}
        onCerrar={() => setAction(null)}
        pie={(
          <>
            <Boton disabled={busy} onClick={() => setAction(null)}>Volver</Boton>
            <Boton variante={action === 'pay' ? 'principal' : 'destructivo'} cargando={busy} onClick={apply}>
              {action === 'pay' ? 'Sí, confirmar' : 'Anular borrador'}
            </Boton>
          </>
        )}
      >
        <p>
          {action === 'pay'
            ? `Se registran ${dinero(row.amount)} en Caja y bancos y en la cuenta del proveedor. No hace la transferencia bancaria. Después no se puede anular.`
            : 'El borrador se anula sin modificar Caja y bancos.'}
        </p>
      </Dialogo>
    </div>
  );
}
