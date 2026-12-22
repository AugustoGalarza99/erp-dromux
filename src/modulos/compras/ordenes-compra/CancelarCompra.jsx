import { useState } from 'react';
import ConfirmDeleteDialog from '../../../compartido/componentes/ConfirmDeleteDialog';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { cancelPurchaseOrder } from '../compartido/purchases';

export default function CancelarCompra({ order, onClose, onCancelled }) {
  const { activeCompanyId } = useAuth();
  const [busy, setBusy] = useState(false);

  async function cancel() {
    if (!order || busy) return;
    setBusy(true);
    try {
      await cancelPurchaseOrder(activeCompanyId, order.id);
      await onCancelled();
      notifySuccess(`Orden Nº ${order.number} cancelada`, 'Lo ya recibido se conserva en el stock.');
      onClose();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDeleteDialog
      open={Boolean(order)}
      title="¿Cancelar lo que falta recibir?"
      description={`La orden Nº ${order?.number ?? ''} quedará cancelada: lo que ya ingresó a stock se conserva y no se recibirá lo pendiente. Los pagos en borrador o adelantos de esta orden no se modifican; revisalos en Deudas y pagos.`}
      confirmLabel="Cancelar orden"
      busy={busy}
      onCancel={onClose}
      onConfirm={cancel}
    />
  );
}
