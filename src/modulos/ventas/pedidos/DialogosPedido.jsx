import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { listProductionWarehouses } from '../../produccion/compartido/production';
import { answerOrder, cancelOrder, manufactureMissing, writeOffReserved } from './pedidos';
import { numeroPedido } from './estadoPedido';

/* Marco común: guarda una vez, muestra el error adentro y no se cierra mientras guarda. */
function Confirmar({ titulo, boton, variante = 'principal', listo = true, onGuardar, onCerrar, onHecho, children }) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  async function guardar(evento) {
    evento.preventDefault();
    if (!listo || ocupado) return;
    setOcupado(true);
    setError('');
    try {
      await onGuardar();
      await onHecho();
      onCerrar();
    } catch (fallo) {
      setError(friendlyError(fallo));
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      ocupado={ocupado}
      titulo={titulo}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" form="pedido-accion" variante={variante} cargando={ocupado} disabled={!listo}>{boton}</Boton>
        </>
      )}
    >
      <form id="pedido-accion" className="dx-bloque" onSubmit={guardar}>
        {children}
        {error && <p role="alert" className="dx-error">{error}</p>}
      </form>
    </Dialogo>
  );
}

/* Autorizar, no autorizar o cancelar. */
export function ResponderPedido({ pedido, accion, onCerrar, onHecho }) {
  const { activeCompanyId } = useAuth();
  const [motivo, setMotivo] = useState('');
  const [confirmaLimite, setConfirmaLimite] = useState(false);
  // Solo se pregunta si el sistema avisa que, desde que se cargó, el cliente pasó a superar su límite.
  const [superoDespues, setSuperoDespues] = useState(false);
  const autoriza = accion === 'autorizar';
  const textos = {
    autorizar: { titulo: 'Autorizar el pedido', boton: 'Autorizar', campo: 'Nota (opcional)' },
    rechazar: { titulo: 'No autorizar el pedido', boton: 'No autorizar', campo: 'Por qué no se autoriza' },
    cancelar: { titulo: 'Cancelar el pedido', boton: 'Cancelar pedido', campo: 'Por qué se cancela' },
  }[accion];

  async function guardar() {
    if (accion === 'cancelar') await cancelOrder(activeCompanyId, pedido.id, motivo.trim());
    else {
      try {
        await answerOrder(activeCompanyId, pedido.id, autoriza, motivo.trim(), confirmaLimite);
      } catch (fallo) {
        if (fallo.message?.includes('supera su límite')) setSuperoDespues(true);
        throw fallo;
      }
    }
    notifySuccess(autoriza ? 'Pedido autorizado' : accion === 'rechazar' ? 'Pedido no autorizado' : 'Pedido cancelado',
      `Nº ${numeroPedido(pedido.numero)} · ${pedido.cliente_nombre}`);
  }

  return (
    <Confirmar
      titulo={`${textos.titulo} Nº ${numeroPedido(pedido.numero)}`}
      boton={textos.boton}
      variante={autoriza ? 'principal' : 'destructivo'}
      listo={autoriza || motivo.trim().length >= 3}
      onGuardar={guardar}
      onCerrar={onCerrar}
      onHecho={onHecho}
    >
      <p>
        {autoriza && 'Al autorizarlo queda confirmado y se aparta la mercadería que haya.'}
        {accion === 'rechazar' && 'El pedido queda sin efecto. No se apartó ni se movió nada.'}
        {accion === 'cancelar' && 'El pedido queda cancelado y la mercadería apartada se libera. No se puede deshacer: habría que cargar otro.'}
      </p>
      <Campo etiqueta={textos.campo} como="textarea" rows={3} maxLength={300} value={motivo}
        onChange={(e) => setMotivo(e.target.value)} />
      {superoDespues && (
        <label className="dx-casilla">
          <input type="checkbox" checked={confirmaLimite} onChange={(e) => setConfirmaLimite(e.target.checked)} />
          Autorizar aunque ahora supere el límite del cliente
        </label>
      )}
    </Confirmar>
  );
}

function useDepositos() {
  const { activeCompanyId, user } = useAuth();
  return useQuery({
    queryKey: ['warehouses-active', user?.id, activeCompanyId],
    queryFn: () => listProductionWarehouses(activeCompanyId),
    retry: false,
  });
}

function ElegirDeposito({ depositos, valor, onCambiar }) {
  return (
    <Campo etiqueta="Depósito" como="select" required value={valor} onChange={(e) => onCambiar(e.target.value)}
      error={depositos.error ? friendlyError(depositos.error) : ''}>
      <option value="">Elegí un depósito</option>
      {(depositos.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </Campo>
  );
}

export function FabricarFaltante({ pedido, onCerrar, onHecho }) {
  const { activeCompanyId } = useAuth();
  const depositos = useDepositos();
  const [elegido, setElegido] = useState('');
  const [dia, setDia] = useState(pedido.fecha_entrega && pedido.fecha_entrega >= hoy() ? pedido.fecha_entrega : '');
  const [solicitud] = useState(() => crypto.randomUUID());
  const deposito = elegido || (depositos.data?.length === 1 ? depositos.data[0].id : '');
  const pendientes = pedido.lineas.filter((l) => Number(l.falta) > Number(l.en_fabricacion));
  const fabricables = pendientes.filter((l) => l.se_puede_fabricar);
  const sinFormula = pendientes.filter((l) => !l.se_puede_fabricar);

  async function guardar() {
    const ordenes = await manufactureMissing(activeCompanyId, pedido.id, deposito, dia, solicitud);
    notifySuccess('Órdenes de fabricación creadas', contar(ordenes.length, 'orden nueva', 'órdenes nuevas'));
  }

  return (
    <Confirmar titulo="Fabricar lo que falta" boton="Crear órdenes" listo={Boolean(deposito)}
      onGuardar={guardar} onCerrar={onCerrar} onHecho={onHecho}>
      <p>Se crea una orden por cada producto, con sus etapas. Lo fabricado queda para este pedido.</p>
      <ul className="dx-renglones">
        {fabricables.slice(0, 10).map((l) => (
          <li key={l.linea} className="dx-renglon">
            <div>{l.item_nombre}</div>
            <span className="dx-cifra">{cantidad(l.falta - l.en_fabricacion, { unidad: l.unidad_simbolo })}</span>
          </li>
        ))}
      </ul>
      {fabricables.length > 10 && <p className="dx-nota">Y {contar(fabricables.length - 10, 'producto más', 'productos más')}.</p>}
      {sinFormula.length > 0 && (
        <p className="dx-nota">
          Sin fórmula, no se crean: {sinFormula.slice(0, 5).map((l) => l.item_nombre).join(', ')}
          {sinFormula.length > 5 ? ` y ${sinFormula.length - 5} más` : ''}. Hay que comprarlos.
        </p>
      )}
      <ElegirDeposito depositos={depositos} valor={deposito} onCambiar={setElegido} />
      <Campo etiqueta="Para cuándo (opcional)" type="date" min={hoy()} value={dia} onChange={(e) => setDia(e.target.value)} />
    </Confirmar>
  );
}

/* Lo apartado que se rompió o se perdió: sale del stock con motivo. */
export function BajaApartado({ pedido, onCerrar, onHecho }) {
  const { activeCompanyId } = useAuth();
  const depositos = useDepositos();
  const apartados = pedido.lineas.filter((l) => Number(l.cantidad_reservada) > 0);
  const [form, setForm] = useState({ itemId: apartados.length === 1 ? apartados[0].item_id : '', depositoId: '',
    cantidad: '', motivo: '', lote: '', vencimiento: '' });
  const [solicitud, setSolicitud] = useState(() => crypto.randomUUID());
  const poner = (clave) => (e) => {
    setForm((actual) => ({ ...actual, [clave]: e.target.value }));
    setSolicitud(crypto.randomUUID());
  };
  const linea = apartados.find((l) => l.item_id === form.itemId);
  const listo = form.itemId && form.depositoId && Number(form.cantidad) > 0 && form.motivo.trim().length >= 3;

  async function guardar() {
    await writeOffReserved(activeCompanyId, { ...form, motivo: form.motivo.trim() }, solicitud);
    notifySuccess('Mercadería dada de baja', linea?.item_nombre);
  }

  return (
    <Confirmar titulo="Dar de baja mercadería apartada" boton="Dar de baja" variante="destructivo" listo={Boolean(listo)}
      onGuardar={guardar} onCerrar={onCerrar} onHecho={onHecho}>
      <p>Solo para lo roto o perdido: descuenta el stock y queda registrado con tu nombre.</p>
      <Campo etiqueta="Producto" como="select" required value={form.itemId} onChange={poner('itemId')}>
        <option value="">Elegí un producto</option>
        {apartados.map((l) => (
          <option key={l.item_id} value={l.item_id}>
            {l.item_nombre} · apartado {cantidad(l.cantidad_reservada, { unidad: l.unidad_simbolo })}
          </option>
        ))}
      </Campo>
      <ElegirDeposito depositos={depositos} valor={form.depositoId}
        onCambiar={(valor) => poner('depositoId')({ target: { value: valor } })} />
      <Campo etiqueta="Cantidad" inputMode="decimal" required value={form.cantidad} onChange={poner('cantidad')} />
      <div className="dx-pares">
        <Campo etiqueta="Lote (si el producto usa lotes)" maxLength={80} value={form.lote} onChange={poner('lote')} />
        <Campo etiqueta="Vencimiento del lote" type="date" value={form.vencimiento} onChange={poner('vencimiento')} />
      </div>
      <Campo etiqueta="Qué pasó" como="textarea" rows={2} maxLength={300} value={form.motivo} onChange={poner('motivo')} />
    </Confirmar>
  );
}
