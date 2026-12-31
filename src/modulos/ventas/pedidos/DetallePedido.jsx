import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Ban, Banknote, Copy, FileDown, PackageX, ReceiptText, ShoppingCart, Truck } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Pasos from '../../../compartido/componentes/Pasos';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { cantidad, dinero, fecha, fechaHora } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { getCustomerSituation } from '../clientes/clientes';
import { InsigniaMarca, useMarcas } from '../../facturacion/compartido/marcas';
import EntregasHechas from '../entregas/EntregasHechas';
import { ventaDeEntrega } from '../entregas/entregaDocumento';
import AjustarVenta from '../registrar-venta/AjustarVenta';
import { printQuote } from '../presupuestos/quotes';
import { BajaApartado, FabricarFaltante, ResponderPedido } from './DialogosPedido';
import LineasPedido from './LineasPedido';
import { MARCAS, motivosEnPalabras, numeroPedido, rotuloTotal, situacion } from './estadoPedido';
import { getOrder } from './pedidos';

/* Devolver una parte o anular toda la entrega. */
function ElegirAjuste({ venta, onElegir, onCerrar }) {
  return (
    <Dialogo abierto titulo={`Entrega de la venta Nº ${venta.number}`} onCerrar={onCerrar}
      descripcion="Devolución: volvió una parte. Anulación: la entrega entera queda sin efecto, con su remito.">
      <div className="dx-grupo">
        <Boton variante="principal" onClick={() => onElegir('devolucion')}>Devolución parcial</Boton>
        <Boton variante="destructivo" onClick={() => onElegir('anulacion')}>Anular la entrega</Boton>
      </div>
    </Dialogo>
  );
}

const ESTADO_ORDEN = { pendiente: 'En cola', en_proceso: 'En fabricación', terminada: 'Terminada', cancelada: 'Cancelada' };

export default function DetallePedido({ pedidoId, opciones, onCambio }) {
  const { activeCompanyId, user, can } = useAuth();
  const navigate = useNavigate();
  const [accion, setAccion] = useState('');
  const [ajuste, setAjuste] = useState(null);
  const detalle = useQuery({
    queryKey: ['pedido', user?.id, activeCompanyId, pedidoId],
    queryFn: () => getOrder(activeCompanyId, pedidoId),
    retry: false,
  });
  const pedido = detalle.data;
  const marca = useMarcas({ pedidos: [pedidoId] })[pedidoId];
  const espera = pedido?.estado === 'por_autorizar';
  const superaLimite = Boolean(pedido?.motivos_autorizacion.some((m) => m.tipo === 'limite'));
  const cliente = useQuery({
    queryKey: ['customer-situation', user?.id, activeCompanyId, pedido?.cliente_id],
    queryFn: () => getCustomerSituation(activeCompanyId, pedido.cliente_id),
    enabled: espera && superaLimite && can('ventas_autorizaciones', 'ver'),
    retry: false,
  });

  if (detalle.isPending) return <Esqueleto />;
  if (detalle.error) {
    return <AvisoError titulo="No se pudo cargar el pedido" texto={friendlyError(detalle.error)} onReintentar={() => detalle.refetch()} />;
  }

  const confirmado = pedido.estado === 'confirmado';
  const lineas = pedido.lineas ?? [];
  const conStock = confirmado && Boolean(opciones?.usa_stock);
  const faltan = conStock ? lineas.filter((l) => Number(l.falta) > 0) : [];
  const sinPedir = faltan.filter((l) => Number(l.falta) > Number(l.en_fabricacion));
  const fabricando = lineas.some((l) => Number(l.en_fabricacion) > 0);
  const entregas = pedido.entregas ?? [];
  const enParte = confirmado && lineas.some((l) => Number(l.cantidad_entregada) > 0);
  const entregado = pedido.estado === 'entregado' || pedido.estado === 'cerrado';
  const estado = situacion(pedido.estado, { falta: faltan.length, fabricando, enParte });
  // Sin stock no hay nada que apartar: todo lo pendiente puede salir.
  const hayParaEntregar = confirmado && lineas.some((l) => Number(l.cantidad_pendiente) > 0
    && (!conStock || !pedido.reserva_stock || Number(l.falta) < Number(l.cantidad_pendiente)));
  const puedeEntregar = hayParaEntregar && can('ventas_entregas', 'crear') && can('ventas_entregas', 'ver');
  const ultimo = pedido.historial?.at(-1);
  const puedeFabricar = can('produccion_ordenes', 'crear') && sinPedir.some((l) => l.se_puede_fabricar);
  const conCotizacion = Boolean(pedido.presupuesto_id);
  const pasos = conCotizacion ? ['Cotización', 'Pedido', 'Entrega'] : ['Pedido', 'Entrega'];
  const posicionPedido = conCotizacion ? 1 : 0;
  const cortado = pedido.estado === 'cancelado' || pedido.estado === 'rechazado';

  async function pdf() {
    try {
      await printQuote(activeCompanyId, pedido.presupuesto_id);
    } catch (error) {
      notifyError(error);
    }
  }

  let sigue;
  if (espera) {
    sigue = {
      titulo: pedido.puede_autorizar ? 'Espera tu autorización' : 'Falta que lo autorice quien tiene permiso',
      texto: `${motivosEnPalabras(pedido.motivos_autorizacion).join('. ')}. Mientras espera no aparta mercadería.`,
    };
  } else if (pedido.estado === 'entregado') {
    sigue = { titulo: 'Entregado completo', texto: 'No queda mercadería pendiente. Abajo están los remitos.' };
  } else if (pedido.estado === 'cerrado') {
    sigue = { titulo: 'Cerrado', texto: `Se entregó una parte y el resto se canceló.${ultimo?.motivo ? ` Motivo: ${ultimo.motivo}` : ''}` };
  } else if (cortado) {
    sigue = { titulo: estado.nombre, texto: ultimo?.motivo ? `Motivo: ${ultimo.motivo}` : 'No tiene nada pendiente.' };
  } else if (faltan.length) {
    sigue = {
      titulo: `${faltan.length === 1 ? 'Falta' : 'Faltan'} ${faltan.length} de ${contar(lineas.length, 'producto', 'productos')}`,
      texto: !sinPedir.length
        ? 'Todo lo que falta ya se está fabricando para este pedido.'
        : puedeFabricar
          ? 'Se crean las órdenes de fabricación de lo que falta y tiene fórmula. Lo fabricado queda para este pedido.'
          : can('produccion_ordenes', 'crear')
            ? 'Lo que falta no tiene fórmula: queda como faltante hasta comprarlo.'
            : 'Queda como faltante hasta que ingrese la mercadería.',
    };
  } else {
    sigue = {
      titulo: conStock && pedido.reserva_stock ? 'Mercadería apartada' : 'Pedido confirmado',
      texto: can('ventas_entregas', 'crear') ? 'Se puede entregar, todo o por partes.' : 'Falta que lo entreguen.',
    };
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Pedido Nº {numeroPedido(pedido.numero)}</h2>
          <p>{pedido.cliente_nombre}</p>
        </div>
        <div className="dx-grupo">
          {marca ? <InsigniaMarca marca={marca} />
            : opciones?.usa_marca && pedido.marca && <Insignia>{MARCAS[pedido.marca]}</Insignia>}
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[
            [
              can('ventas_cobranzas', 'ver') && { nombre: 'Cobrar seña o ver la cuenta', icono: <Banknote size={16} />,
                a: `/sales/cobranzas?cliente=${pedido.cliente_id}&pedido=${pedido.id}${espera || confirmado ? '&cobrar=1' : ''}` },
              marca && marca.situacion !== 'facturado' && !espera && can('facturacion', 'crear')
                && { nombre: 'Facturar', icono: <ReceiptText size={16} />, a: `/facturacion?pedido=${pedido.id}` },
              can('ventas_pedidos', 'crear') && { nombre: 'Duplicar como cotización', icono: <Copy size={16} />,
                onClick: () => navigate(`/sales/pedidos?vista=cotizaciones&new=1&copiar=pedido:${pedido.id}`) },
              conCotizacion && { nombre: 'PDF de la cotización', icono: <FileDown size={16} />, onClick: pdf },
              can('produccion_ordenes', 'ver') && pedido.ordenes.length > 0
                && { nombre: 'Ver órdenes de fabricación', icono: <ShoppingCart size={16} />, a: '/production/orders' },
            ],
            [
              conStock && pedido.puede_autorizar && lineas.some((l) => Number(l.cantidad_reservada) > 0)
                && { nombre: 'Dar de baja apartado (roto o perdido)', icono: <PackageX size={16} />, onClick: () => setAccion('baja') },
              !cortado && !entregado && can('ventas_pedidos', 'editar')
                && { nombre: enParte ? 'Cancelar lo que falta' : 'Cancelar pedido', icono: <Ban size={16} />, onClick: () => setAccion('cancelar'), destructiva: true },
            ],
          ]} />
        </div>
      </header>

      <Pasos
        pasos={pasos}
        actual={entregado ? pasos.length : confirmado ? posicionPedido + 1 : posicionPedido}
        cortado={cortado ? posicionPedido : undefined}
      />

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {espera && pedido.puede_autorizar && (
          <div className="dx-grupo">
            <Boton variante="principal" onClick={() => setAccion('autorizar')}>Autorizar</Boton>
            <Boton onClick={() => setAccion('rechazar')}>No autorizar</Boton>
          </div>
        )}
        {confirmado && (puedeFabricar || puedeEntregar) && (
          <div className="dx-grupo">
            {puedeFabricar && (
              <Boton variante="principal" onClick={() => setAccion('fabricar')}>Fabricar lo que falta</Boton>
            )}
            {puedeEntregar && (
              <Boton variante={puedeFabricar ? undefined : 'principal'}
                onClick={() => navigate(`/sales/pedidos?vista=entregas&id=${pedido.id}`)}>
                <Truck size={16} aria-hidden="true" /> {faltan.length ? 'Entregar lo que hay' : 'Entregar'}
              </Boton>
            )}
          </div>
        )}
      </LoQueSigue>

      {cliente.data && (
        <p className="dx-nota" role="note">
          Límite {dinero(cliente.data.limite)} · debe {dinero(cliente.data.deuda)} · tiene pedidos sin entregar por {dinero(cliente.data.en_pedidos)}.
        </p>
      )}

      <div className="vta-datos">
        <Datos datos={[
          { nombre: rotuloTotal(pedido.suma_iva), valor: dinero(pedido.total_a_cobrar) },
          ...(pedido.suma_iva ? [{ nombre: 'Neto', valor: dinero(pedido.total_neto) }] : []),
          { nombre: 'Entrega prometida', valor: fecha(pedido.fecha_entrega, { vacio: 'Sin fecha' }) },
          { nombre: 'Anticipo', valor: `${Number(pedido.anticipo_porcentaje)} %` },
        ]} />
      </div>
      <p className="dx-nota">
        {pedido.lista_nombre ? `Lista «${pedido.lista_nombre}»` : 'Precios de las listas del cliente'}
        {pedido.vendedor_nombre ? ` · vende ${pedido.vendedor_nombre}` : ''}
        {Number(pedido.plazo_dias) ? ` · paga a ${pedido.plazo_dias} días` : ' · paga al contado'}
        {pedido.presupuesto_numero ? ` · viene de la cotización Nº ${numeroPedido(pedido.presupuesto_numero)}` : ''}
        {pedido.direccion_entrega ? ` · entregar en ${pedido.direccion_entrega}` : ''}
      </p>
      {pedido.nota && <p className="dx-nota">{pedido.nota}</p>}

      <LineasPedido lineas={lineas} conStock={conStock} conApartado={conStock && pedido.reserva_stock}
        conEntregado={entregas.length > 0} />

      <EntregasHechas
        pedido={pedido}
        entregas={entregas}
        onCambio={onCambio}
        onDevolver={can('ventas_pedidos', 'gestionar')
          ? (entrega) => setAjuste({ venta: ventaDeEntrega(entrega, pedido) })
          : undefined}
      />

      {pedido.ordenes.length > 0 && (
        <details>
          <summary>{contar(pedido.ordenes.length, 'orden de fabricación', 'órdenes de fabricación')}</summary>
          <ul className="dx-renglones">
            {pedido.ordenes.slice(0, 50).map((o) => (
              <li key={o.orden_id} className="dx-renglon">
                <div>
                  {can('produccion_ordenes', 'ver')
                    ? <Link to={`/production/orders?job=${o.orden_id}`}>Orden Nº {o.numero}</Link>
                    : `Orden Nº ${o.numero}`}
                  <span className="dx-sub">{lineas.find((l) => l.linea === o.linea)?.item_nombre} · {ESTADO_ORDEN[o.estado] ?? o.estado}</span>
                </div>
                <span className="dx-cifra">{cantidad(o.cantidad_esperada)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <details>
        <summary>Historial</summary>
        <ul className="dx-renglones">
          {(pedido.historial ?? []).map((h) => (
            <li key={h.en}>
              <strong>{situacion(h.estado_nuevo).nombre}</strong>{h.autorizo ? ' (con autorización)' : ''}
              <span className="dx-sub">{h.por} · {fechaHora(h.en)}{h.motivo ? ` · ${h.motivo}` : ''}</span>
            </li>
          ))}
        </ul>
      </details>

      {(accion === 'autorizar' || accion === 'rechazar' || accion === 'cancelar') && (
        <ResponderPedido pedido={pedido} accion={accion} onCerrar={() => setAccion('')} onHecho={onCambio} />
      )}
      {ajuste && !ajuste.tipo && (
        <ElegirAjuste venta={ajuste.venta} onElegir={(tipo) => setAjuste({ ...ajuste, tipo })} onCerrar={() => setAjuste(null)} />
      )}
      {ajuste?.tipo && (
        <AjustarVenta sale={ajuste.venta} kind={ajuste.tipo} onCerrar={() => setAjuste(null)} onActualizar={onCambio} />
      )}
      {accion === 'fabricar' && <FabricarFaltante pedido={pedido} onCerrar={() => setAccion('')} onHecho={onCambio} />}
      {accion === 'baja' && <BajaApartado pedido={pedido} onCerrar={() => setAccion('')} onHecho={onCambio} />}
    </div>
  );
}
