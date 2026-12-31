import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FileDown } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Insignia from '../../../compartido/componentes/Insignia';
import LoQueSigue from '../../../compartido/componentes/LoQueSigue';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { InsigniaMarca, useMarcas } from '../../facturacion/compartido/marcas';
import { numeroPedido } from '../pedidos/estadoPedido';
import ArmarEntrega from './ArmarEntrega';
import EntregasHechas, { useRemitoPdf } from './EntregasHechas';
import { prepareDelivery } from './entregas';

/* Un pedido visto por quien despacha: sin precios. */
export default function DetalleEntrega({ pedidoId, onCambio }) {
  const { activeCompanyId, user, can } = useAuth();
  const pdf = useRemitoPdf();
  const [recien, setRecien] = useState(null);
  const detalle = useQuery({
    queryKey: ['entrega', user?.id, activeCompanyId, pedidoId],
    queryFn: () => prepareDelivery(activeCompanyId, pedidoId),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const pedido = detalle.data;
  const marcas = useMarcas({ pedidos: [pedidoId] });

  if (detalle.isPending) return <Esqueleto />;
  if (detalle.error) {
    return <AvisoError titulo="No se pudo cargar el pedido" texto={friendlyError(detalle.error)} onReintentar={() => detalle.refetch()} />;
  }

  const pendientes = (pedido.lineas ?? []).filter((l) => Number(l.pendiente) > 0);
  const abierto = pedido.estado === 'confirmado';
  const entregado = (pedido.lineas ?? []).some((l) => Number(l.entregada) > 0);
  const hecha = recien && pedido.entregas.find((e) => e.venta_id === recien.venta_id);

  let sigue;
  if (hecha) {
    sigue = {
      titulo: `Remito Nº ${hecha.remito_numero} listo`,
      texto: 'Imprimilo para que viaje con la mercadería y, al volver firmado, anotá quién recibió.',
    };
  } else if (pedido.estado === 'por_autorizar') {
    sigue = { titulo: 'Espera autorización', texto: 'Se puede entregar cuando lo autoricen.' };
  } else if (!abierto) {
    sigue = { titulo: 'No queda nada por entregar', texto: entregado ? 'Abajo están los remitos.' : 'El pedido se canceló.' };
  } else if (!can('ventas_entregas', 'crear')) {
    sigue = { titulo: 'Falta entregar', texto: 'La entrega la registra quien tiene permiso para entregar.' };
  } else {
    sigue = { titulo: 'Armar la entrega', texto: 'Elegí cuánto sale ahora. Lo que no salga queda pendiente en el pedido.' };
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Pedido Nº {numeroPedido(pedido.numero)}</h2>
          <p>{pedido.cliente_nombre}</p>
        </div>
        <div className="dx-grupo">
          <InsigniaMarca marca={marcas[pedidoId]} />
          {!abierto ? <Insignia estado={entregado ? 'bien' : 'urgente'}>{
            pedido.estado === 'entregado' ? 'Entregado' : pedido.estado === 'cerrado' ? 'Cerrado'
              : pedido.estado === 'por_autorizar' ? 'Espera autorización' : 'Cancelado'
          }</Insignia> : entregado && <Insignia estado="atencion">Entregado en parte</Insignia>}
        </div>
      </header>

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {hecha && (
          <Boton variante="principal" onClick={() => pdf(hecha, pedido)}>
            <FileDown size={16} aria-hidden="true" /> Descargar remito
          </Boton>
        )}
      </LoQueSigue>

      <p className="dx-nota">
        {pedido.fecha_entrega ? `Entrega prometida ${fecha(pedido.fecha_entrega)}` : 'Sin fecha de entrega'}
        {pedido.direccion_entrega ? ` · ${pedido.direccion_entrega}` : ''}
        {pedido.nota ? ` · ${pedido.nota}` : ''}
        {can('ventas_pedidos', 'ver') && <> · <Link to={`/sales/pedidos?vista=pedidos&id=${pedido.id}`}>Ver el pedido</Link></>}
      </p>

      {abierto && pendientes.length > 0 && can('ventas_entregas', 'crear') && (
        <ArmarEntrega
          pedido={pedido}
          onEntregado={async (resultado) => {
            setRecien(resultado);
            await onCambio();
          }}
        />
      )}
      <EntregasHechas pedido={pedido} entregas={pedido.entregas} onCambio={onCambio} />
    </div>
  );
}
