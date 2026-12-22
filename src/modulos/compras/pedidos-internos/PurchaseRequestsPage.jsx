import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import PurchasesShell from '../compartido/PurchasesShell';
import DetallePedido, { ESTADOS_PEDIDO } from './DetallePedido';
import NuevoPedido from './NuevoPedido';
import { listPurchaseRequests } from './purchaseRequests';

const FILTROS = [
  { valor: 'pendiente', nombre: 'Pendientes' },
  { valor: 'todos', nombre: 'Todos' },
  { valor: 'ordenado', nombre: 'Ordenados' },
  { valor: 'rechazado', nombre: 'Rechazados' },
  { valor: 'cancelado', nombre: 'Cancelados' },
];

const peso = (request) => (request.status === 'pendiente' && request.priority === 'urgente' ? 0 : 1);

/* Pedidos del equipo. La dirección recuerda el filtro (?estado=) y el pedido abierto (?id=). */
export default function PurchaseRequestsPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const manager = can('compras_pedidos', 'gestionar');
  const canRequest = can('compras_pedidos', 'crear');
  const inicial = manager ? 'pendiente' : 'todos';
  const status = FILTROS.some((filtro) => filtro.valor === params.get('estado')) ? params.get('estado') : inicial;
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(params.get('new') === '1' && canRequest);
  const company = useRef(activeCompanyId);

  function cambiar(cambios, opciones) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [clave, valor] of Object.entries(cambios)) {
        if (valor) next.set(clave, valor);
        else next.delete(clave);
      }
      return next;
    }, opciones);
  }

  useEffect(() => {
    if (params.get('new')) cambiar({ new: null }, { replace: true });
  }, []);
  useEffect(() => {
    if (company.current === activeCompanyId) return;
    company.current = activeCompanyId;
    setCreating(false);
    setSearch('');
    setPage(0);
    cambiar({ estado: null, id: null }, { replace: true });
  }, [activeCompanyId]);

  const query = useQuery({
    queryKey: ['purchase-requests', user?.id, activeCompanyId, page, status, term, manager],
    queryFn: () => listPurchaseRequests(activeCompanyId,
      { page, status: status === 'todos' ? '' : status, search: term, userId: user?.id, mine: !manager }),
    enabled: Boolean(activeCompanyId),
  });
  const rows = [...(query.data?.rows ?? [])].sort((a, b) => peso(a) - peso(b));
  const total = query.data?.count ?? 0;
  const pedido = rows.find((request) => request.id === params.get('id'));
  const elegido = pedido ?? rows[0];
  const hasFilters = Boolean(search) || status !== inicial;
  const refresh = () => client.invalidateQueries({ queryKey: ['purchase-requests'] });

  function filtrar(estado) {
    setPage(0);
    cambiar({ estado, id: null }, { replace: true });
  }

  const nuevo = canRequest && (
    <Boton variante="principal" onClick={() => setCreating(true)}>
      <Plus size={17} aria-hidden="true" /> Nuevo pedido
    </Boton>
  );

  return (
    <PurchasesShell actions={nuevo}>
      {query.error && (
        <AvisoError titulo="No se pudieron cargar los pedidos"
          texto={/purchase_requests|PGRST205|42P01/.test(`${query.error.code} ${query.error.message}`)
            ? 'Los pedidos internos se habilitan cuando se aplica la actualización 038 de la base. Pedile al administrador que la aplique.'
            : friendlyError(query.error)}
          onReintentar={() => query.refetch()} />
      )}
      {query.isPending && <Esqueleto />}
      {query.data && !rows.length && !hasFilters && manager && (
        <div className="dx-tarjeta">
          <Vacio titulo="No hay pedidos pendientes"
            texto="Acá llegan los materiales que tu gente necesita. Un pedido no compra nada ni suma stock.">
            <Boton onClick={() => filtrar('todos')}>Ver los anteriores</Boton>
          </Vacio>
        </div>
      )}
      {query.data && !rows.length && !hasFilters && !manager && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hiciste pedidos" texto="Cuando te falte un material, pedilo y Compras lo recibe.">{nuevo}</Vacio>
        </div>
      )}
      {query.data && (rows.length > 0 || hasFilters) && (
        <ListaDetalle
          etiqueta="Pedidos del equipo"
          abierto={Boolean(pedido)}
          onVolver={() => cambiar({ id: null })}
          lista={(
            <>
              <Filtros
                texto={search}
                etiqueta="Número o quién lo pidió"
                onBuscar={manager ? (value) => { setSearch(value); setPage(0); } : undefined}
                opciones={FILTROS}
                valor={status}
                onFiltrar={filtrar}
              />
              {!rows.length && <Vacio titulo="No hay pedidos con esos filtros" />}
              <ul className="cmp-lista">
                {rows.map((request) => {
                  const estado = ESTADOS_PEDIDO[request.status];
                  const urgente = peso(request) === 0;
                  return (
                    <li key={request.id}>
                      <Fila
                        seleccionada={request.id === elegido?.id}
                        onClick={() => cambiar({ id: request.id })}
                        titulo={`Nº ${request.number} · ${request.requester_label}`}
                        detalle={`${fecha(request.created_at)} · ${contar(request.lines?.length ?? 0, 'línea', 'líneas')}${request.needed_by ? ` · para el ${fecha(request.needed_by)}` : ''}`}
                        fin={<Insignia estado={urgente ? 'urgente' : estado.insignia}>{urgente ? 'Urgente' : estado.nombre}</Insignia>}
                      />
                    </li>
                  );
                })}
              </ul>
              <Paginas pagina={page} total={total} onCambiar={setPage} nombre={['pedido', 'pedidos']} />
            </>
          )}
          detalle={elegido ? (
            <DetallePedido key={elegido.id} request={elegido} onChanged={refresh} />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro." />
          )}
        />
      )}
      {canRequest && <NuevoPedido abierto={creating} onCerrar={() => setCreating(false)} onCreado={refresh} />}
    </PurchasesShell>
  );
}
