import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Settings2, ShoppingCart } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { getSalesOptions } from '../clientes/clientes';
import { isMissingFunction } from '../compartido/pricing';
import { situacionMarca } from '../../facturacion/compartido/estados';
import { useMarcas } from '../../facturacion/compartido/marcas';
import DetallePedido from './DetallePedido';
import EditorPedido from './EditorPedido';
import OpcionesVentas from './OpcionesVentas';
import { FILTROS_PEDIDO, numeroPedido, situacion } from './estadoPedido';
import { listOrders } from './pedidos';

const SIZE = 25;

/*
 * Pedidos: lista paginada a la izquierda y uno a la derecha. La dirección recuerda el abierto
 * (?id=); ?pedido=1 abre un pedido nuevo.
 */
export default function PedidosPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const scope = [user?.id, activeCompanyId];
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [filtro, setFiltro] = useState('abiertos');
  const [page, setPage] = useState(0);
  const [opcionesAbiertas, setOpcionesAbiertas] = useState(false);
  const puedeCrear = can('ventas_pedidos', 'crear');
  const nuevoPedido = params.get('pedido') === '1' && puedeCrear;

  useEffect(() => { setPage(0); }, [term, filtro, activeCompanyId]);
  const query = useQuery({
    queryKey: ['pedidos', ...scope, term, filtro, page],
    queryFn: () => listOrders(activeCompanyId, { busqueda: term, filtro, pagina: page, tamano: SIZE }),
    enabled: Boolean(activeCompanyId),
    retry: false,
    placeholderData: (previous) => previous,
  });
  const opciones = useQuery({
    queryKey: ['sales-options', ...scope],
    queryFn: () => getSalesOptions(activeCompanyId),
    enabled: Boolean(activeCompanyId), retry: false,
  });

  const rows = query.data ?? [];
  const total = Number(rows[0]?.total_filas ?? 0);
  const marcas = useMarcas({ pedidos: rows.map((r) => r.id) });
  const elegidoId = params.get('id') ?? rows[0]?.id;
  const hasFilters = Boolean(search || filtro !== 'abiertos');
  const cambiar = (cambios) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [clave, valor] of Object.entries(cambios)) {
      if (valor) next.set(clave, valor);
      else next.delete(clave);
    }
    return next;
  }, { replace: true });
  // Un pedido mueve apartados, cotizaciones y órdenes: se vuelve a leer todo lo que esté a la vista.
  const refrescar = () => client.invalidateQueries();

  if (isMissingFunction(query.error)) {
    return <Contenido><p className="dx-nota" role="note">Los pedidos todavía no están activos en este entorno.</p></Contenido>;
  }

  const nuevaCotizacion = puedeCrear && (
    <Boton variante="principal" onClick={() => navigate('/sales/pedidos?vista=cotizaciones&new=1')}>
      <Plus size={17} aria-hidden="true" /> Nueva cotización
    </Boton>
  );

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Número, cliente o CUIT"
        onBuscar={(valor) => { setSearch(valor); cambiar({ id: null }); }}
        opciones={FILTROS_PEDIDO}
        valor={filtro}
        onFiltrar={(valor) => { setFiltro(valor); cambiar({ id: null }); }}
      />
      {!rows.length && !query.isPending && (
        <Vacio titulo="No hay pedidos con esos filtros">
          <Boton onClick={() => { setSearch(''); setFiltro('todos'); }}>Ver todos</Boton>
        </Vacio>
      )}
      <ul className="dx-renglones">
        {rows.map((row) => {
          const estado = situacion(row.estado, {
            falta: Number(row.renglones_con_falta ?? 0), fabricando: row.en_fabricacion, enParte: row.con_entregas,
          });
          return (
            <li key={row.id}>
              <Fila
                seleccionada={row.id === elegidoId}
                onClick={() => cambiar({ id: row.id })}
                titulo={`Nº ${numeroPedido(row.numero)} · ${row.cliente_nombre}`}
                detalle={`${row.fecha_entrega ? `Entrega ${fecha(row.fecha_entrega)}` : 'Sin fecha de entrega'} · ${dinero(row.total_a_cobrar)}${
                  situacionMarca(marcas[row.id]) ? ` · ${situacionMarca(marcas[row.id]).nombre}` : ''}`}
                fin={<Insignia estado={estado.insignia}>{estado.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={page} total={total} onCambiar={setPage} nombre={['pedido', 'pedidos']} />
    </>
  );

  return (
    <Contenido
      acciones={(
        <>
          <MasAcciones grupos={[[
            puedeCrear && { nombre: 'Pedido sin cotización', icono: <ShoppingCart size={16} />, onClick: () => cambiar({ pedido: '1' }) },
            role === 'administrador' && opciones.data
              && { nombre: 'Opciones de pedidos', icono: <Settings2 size={16} />, onClick: () => setOpcionesAbiertas(true) },
          ]]} />
          {nuevaCotizacion}
        </>
      )}
    >
      {query.error && <AvisoError titulo="No se pudieron cargar los pedidos" texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />}
      {query.isPending && <Esqueleto />}
      {query.data && !rows.length && !hasFilters && !params.get('id') && (
        <div className="dx-tarjeta">
          <Vacio titulo="No hay pedidos abiertos"
            texto="Un pedido es lo que el cliente ya confirmó: aparta la mercadería y muestra qué falta. Armá la cotización y pasala a pedido.">
            {nuevaCotizacion}
            <Boton onClick={() => setFiltro('todos')}>Ver los anteriores</Boton>
          </Vacio>
        </div>
      )}
      {query.data && (rows.length > 0 || hasFilters || params.get('id')) && (
        <ListaDetalle
          etiqueta="Pedidos"
          abierto={Boolean(params.get('id'))}
          onVolver={() => cambiar({ id: null })}
          lista={lista}
          detalle={elegidoId ? (
            <DetallePedido key={elegidoId} pedidoId={elegidoId} opciones={opciones.data} onCambio={refrescar} />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá por número o cliente." />
          )}
        />
      )}

      {puedeCrear && (
        <EditorPedido
          key={activeCompanyId}
          abierto={nuevoPedido}
          opciones={opciones.data}
          onCerrar={() => cambiar({ pedido: null })}
          onCreado={async (id) => {
            await refrescar();
            setFiltro('abiertos');
            setSearch('');
            cambiar({ pedido: null, id });
          }}
        />
      )}
      {opcionesAbiertas && (
        <OpcionesVentas opciones={opciones.data} onCerrar={() => setOpcionesAbiertas(false)} onGuardado={refrescar} />
      )}
    </Contenido>
  );
}
