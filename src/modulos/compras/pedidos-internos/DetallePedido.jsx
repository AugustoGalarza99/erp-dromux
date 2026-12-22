import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, ShoppingCart, X } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import ConfirmDeleteDialog from '../../../compartido/componentes/ConfirmDeleteDialog';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Pasos from '../../../compartido/componentes/Pasos';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, fecha, hoy } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { ESTADOS_COMPRA } from '../compartido/estadosCompra';
import { cancelPurchaseRequest, rejectPurchaseRequest } from './purchaseRequests';

export const ESTADOS_PEDIDO = {
  pendiente: { nombre: 'Pendiente', insignia: 'atencion' },
  ordenado: { nombre: 'Ordenado', insignia: 'bien' },
  rechazado: { nombre: 'Rechazado', insignia: 'urgente' },
  cancelado: { nombre: 'Cancelado', insignia: '' },
};

const COLUMNAS = [
  { clave: 'material', titulo: 'Material', render: (line) => (
    <span>{line.item_name}<small className="cmp-sub">{line.item_id ? line.item_code : 'Escrito a mano: no está en el catálogo'}</small></span>
  ) },
  { clave: 'cantidad', titulo: 'Cantidad', numero: true, render: (line) => cantidad(line.quantity, { unidad: line.unit_symbol }) },
  { clave: 'detalle', titulo: 'Detalle', render: (line) => line.note || '—' },
];

export default function DetallePedido({ request, onChanged }) {
  const { activeCompanyId, user, can } = useAuth();
  const navigate = useNavigate();
  const [cancelling, setCancelling] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const manager = can('compras_pedidos', 'gestionar');
  const pending = request.status === 'pendiente';
  const canConvert = pending && manager && can('compras_ordenes', 'crear');
  const canReject = pending && manager && can('compras_pedidos', 'editar');
  const canCancel = pending && request.requested_by === user?.id && can('compras_pedidos', 'editar');
  const estado = ESTADOS_PEDIDO[request.status];
  const late = pending && request.needed_by && request.needed_by < hoy();
  // Las escritas a mano van primero: no pasan a la orden y hay que resolverlas.
  const lines = [...(request.lines ?? [])].sort((a, b) => Number(Boolean(a.item_id)) - Number(Boolean(b.item_id)) || a.line_no - b.line_no);
  const handwritten = lines.filter((line) => !line.item_id).length;
  const orderStatus = ESTADOS_COMPRA[request.order?.status];

  async function run(operation, title, detail) {
    if (busy) return;
    setBusy(true);
    try {
      await operation();
      await onChanged();
      notifySuccess(title, detail);
      setCancelling(false);
      setRejecting(false);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  let sigue = null;
  if (pending) {
    sigue = canConvert
      ? { titulo: 'Responder el pedido', texto: handwritten
        ? `${handwritten === 1 ? 'Una línea escrita a mano no pasa' : `${handwritten} líneas escritas a mano no pasan`} a la orden: cargalas antes como materiales.`
        : 'Convertilo en una orden de compra.' }
      : { titulo: 'Compras todavía no respondió', texto: 'Cuando haya novedades se ve acá.' };
  } else if (request.status === 'ordenado') {
    sigue = {
      titulo: `Se compró${request.order?.number ? ` en la orden Nº ${request.order.number}` : ''}`,
      texto: orderStatus ? `Estado de la orden: ${orderStatus.nombre.toLowerCase()}.` : '',
    };
  } else if (request.status === 'rechazado') {
    sigue = { titulo: 'Pedido rechazado', texto: `Motivo: ${request.resolution_note}` };
  } else {
    sigue = { titulo: 'Pedido cancelado', texto: 'Lo canceló quien lo pidió.' };
  }

  return (
    <div className="cmp-detalle">
      <header className="cmp-cabeza">
        <div>
          <h2>Pedido Nº {request.number}</h2>
          <p>{request.requester_label} · {fecha(request.created_at)}</p>
        </div>
        <div className="cmp-cabeza-acciones">
          {pending && request.priority === 'urgente' && <Insignia estado="urgente">Urgente</Insignia>}
          {late && <Insignia estado="urgente">Fecha vencida</Insignia>}
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[[
            canReject && { nombre: 'Rechazar', icono: <X size={16} />, destructiva: true, onClick: () => { setReason(''); setRejecting(true); } },
            canCancel && { nombre: 'Cancelar pedido', icono: <Ban size={16} />, destructiva: true, onClick: () => setCancelling(true) },
          ]]} />
        </div>
      </header>

      <Pasos
        pasos={['Pedido', 'Respondido']}
        actual={1}
        terminado={request.status === 'ordenado'}
        cortado={['rechazado', 'cancelado'].includes(request.status) ? 1 : undefined}
      />

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {canConvert && (
          <Boton variante="principal" onClick={() => navigate(`/purchases/orders?request=${request.id}`)}>
            <ShoppingCart size={17} aria-hidden="true" /> Convertir en compra
          </Boton>
        )}
        {request.status === 'ordenado' && request.order?.number && can('compras_ordenes', 'ver') && (
          <Link className="dx-boton" to={`/purchases/orders?order=${request.order.number}`}>Ver orden</Link>
        )}
      </LoQueSigue>

      {(request.needed_by || request.note) && (
        <p className="dx-nota">
          {request.needed_by && <>Lo necesita para el <strong>{fecha(request.needed_by)}</strong>. </>}
          {request.note && `“${request.note}”`}
        </p>
      )}
      <section className="cmp-bloque">
        <h3>Lo que se pidió ({lines.length})</h3>
        <Tabla columnas={COLUMNAS} filas={lines} clave="line_no" porPagina={25} />
      </section>

      <ConfirmDeleteDialog
        open={cancelling} busy={busy}
        title="¿Cancelar este pedido?"
        description={`El pedido Nº ${request.number} quedará cancelado y Compras ya no lo verá como pendiente.`}
        confirmLabel="Cancelar pedido"
        onCancel={() => setCancelling(false)}
        onConfirm={() => run(() => cancelPurchaseRequest(activeCompanyId, request.id), `Pedido Nº ${request.number} cancelado`)}
      />
      <Dialogo
        abierto={rejecting}
        ocupado={busy}
        titulo={`Rechazar el pedido Nº ${request.number}`}
        descripcion="El motivo lo va a ver quien hizo el pedido."
        onCerrar={() => setRejecting(false)}
      >
        <form onSubmit={(event) => {
          event.preventDefault();
          if (reason.trim().length < 5) return;
          run(() => rejectPurchaseRequest(activeCompanyId, request.id, reason),
            `Pedido Nº ${request.number} rechazado`, 'El motivo quedó visible para quien lo pidió.');
        }}>
          <label>
            Motivo del rechazo *
            <textarea required minLength={5} maxLength={500} rows={3} value={reason}
              placeholder="Ej.: ya hay stock suficiente, o se compra el mes próximo"
              onChange={(event) => setReason(event.target.value)} />
          </label>
          <div className="cmp-botones">
            <Boton disabled={busy} onClick={() => setRejecting(false)}>Volver</Boton>
            <Boton type="submit" variante="destructivo" cargando={busy} disabled={reason.trim().length < 5}>Rechazar pedido</Boton>
          </div>
        </form>
      </Dialogo>
    </div>
  );
}
