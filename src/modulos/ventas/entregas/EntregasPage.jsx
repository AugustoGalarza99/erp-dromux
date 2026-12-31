import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { fecha, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { isMissingFunction } from '../compartido/pricing';
import { numeroPedido } from '../pedidos/estadoPedido';
import { situacionMarca } from '../../facturacion/compartido/estados';
import { useMarcas } from '../../facturacion/compartido/marcas';
import DetalleEntrega from './DetalleEntrega';
import { pageDeliveries } from './entregas';

const SIZE = 25;
const FILTROS = [
  { valor: 'todos', nombre: 'Todos' },
  { valor: 'listos', nombre: 'Listos para salir' },
  { valor: 'atrasados', nombre: 'Atrasados' },
  { valor: 'en_parte', nombre: 'Entregados en parte' },
];

function estadoEntrega(row) {
  if (row.fecha_entrega && row.fecha_entrega < hoy()) return { nombre: 'Atrasado', insignia: 'urgente' };
  // renglones_listos viene vacío si la empresa no aparta mercadería.
  if (row.renglones_listos === null || Number(row.renglones_listos) === Number(row.renglones_pendientes)) {
    return { nombre: 'Listo', insignia: 'bien' };
  }
  return { nombre: 'Falta mercadería', insignia: 'atencion' };
}

/* Entregas: pedidos con algo por entregar, lo más urgente primero. El abierto se recuerda con ?id=. */
export default function EntregasPage() {
  const { activeCompanyId, user } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [filtro, setFiltro] = useState('todos');
  const [page, setPage] = useState(0);

  useEffect(() => { setPage(0); }, [term, filtro, activeCompanyId]);
  const query = useQuery({
    queryKey: ['entregas', user?.id, activeCompanyId, term, filtro, page],
    queryFn: () => pageDeliveries(activeCompanyId, { busqueda: term, filtro, pagina: page, tamano: SIZE }),
    enabled: Boolean(activeCompanyId),
    retry: false,
    placeholderData: (previous) => previous,
  });

  const rows = query.data ?? [];
  const marcas = useMarcas({ pedidos: rows.map((r) => r.id) });
  const total = Number(rows[0]?.total_filas ?? 0);
  const elegidoId = params.get('id') ?? rows[0]?.id;
  const hasFilters = Boolean(search || filtro !== 'todos');
  const abrir = (id) => setParams((current) => {
    const next = new URLSearchParams(current);
    if (id) next.set('id', id);
    else next.delete('id');
    return next;
  }, { replace: true });
  // Entregar mueve stock, pedidos y ventas: se vuelve a leer todo lo que esté a la vista.
  const refrescar = async () => {
    // El abierto queda a la vista aunque ya no tenga nada pendiente.
    if (elegidoId) abrir(elegidoId);
    await client.invalidateQueries();
  };

  if (isMissingFunction(query.error)) {
    return <Contenido><p className="dx-nota" role="note">Las entregas todavía no están activas en este entorno.</p></Contenido>;
  }

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Número o cliente"
        onBuscar={(valor) => { setSearch(valor); abrir(null); }}
        opciones={FILTROS}
        valor={filtro}
        onFiltrar={(valor) => { setFiltro(valor); abrir(null); }}
      />
      {!rows.length && !query.isPending && (
        <Vacio titulo="Nada por entregar con esos filtros">
          {hasFilters && <Boton onClick={() => { setSearch(''); setFiltro('todos'); }}>Ver todos</Boton>}
        </Vacio>
      )}
      <ul className="dx-renglones">
        {rows.map((row) => {
          const estado = estadoEntrega(row);
          const situacion = situacionMarca(marcas[row.id]);
          const marca = situacion ? ` · ${situacion.nombre}` : '';
          return (
            <li key={row.id}>
              <Fila
                seleccionada={row.id === elegidoId}
                onClick={() => abrir(row.id)}
                titulo={`Nº ${numeroPedido(row.numero)} · ${row.cliente_nombre}`}
                detalle={`${row.fecha_entrega ? `Entrega ${fecha(row.fecha_entrega)}` : 'Sin fecha'} · ${
                  contar(Number(row.renglones_pendientes), 'producto', 'productos')}${row.con_entregas ? ' · en parte' : ''}${marca}`}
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
    <Contenido>
      {query.error && <AvisoError titulo="No se pudieron cargar las entregas" texto={friendlyError(query.error)} onReintentar={() => query.refetch()} />}
      {query.isPending && <Esqueleto />}
      {query.data && !rows.length && !hasFilters && !params.get('id') && (
        <div className="dx-tarjeta">
          <Vacio titulo="No hay nada por entregar"
            texto="Acá aparecen los pedidos confirmados que todavía tienen mercadería pendiente." />
        </div>
      )}
      {query.data && (rows.length > 0 || hasFilters || params.get('id')) && (
        <ListaDetalle
          etiqueta="Pedidos por entregar"
          abierto={Boolean(params.get('id'))}
          onVolver={() => abrir(null)}
          lista={lista}
          detalle={elegidoId ? (
            <DetalleEntrega key={elegidoId} pedidoId={elegidoId} onCambio={refrescar} />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá por número o cliente." />
          )}
        />
      )}
    </Contenido>
  );
}
