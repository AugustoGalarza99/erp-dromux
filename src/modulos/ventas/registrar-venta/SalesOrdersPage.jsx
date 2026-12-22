import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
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
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { listDeliveryNotes } from '../../stock/remitos/deliveryNotes';
import { entregaDe, estaAnulada } from '../compartido/estadoVenta';
import { listSales } from '../compartido/sales';
import DetalleVenta from './DetalleVenta';
import NuevaVenta from './NuevaVenta';

const POR_PAGINA = 25;

/*
 * Ventas: lista a la izquierda y una a la derecha. La dirección recuerda la venta abierta (?id=)
 * y ?nueva=1 abre el alta.
 */
export default function SalesOrdersPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [filtro, setFiltro] = useState('');
  const [page, setPage] = useState(0);
  // Registrar descuenta stock: el servidor exige los dos permisos.
  const puedeVender = can('ventas', 'crear') && can('stock', 'crear');
  const veRemitos = can('stock_remitos', 'ver');

  const salesQuery = useQuery({
    queryKey: ['sales-history', user?.id, activeCompanyId],
    queryFn: () => listSales(activeCompanyId), enabled: !!activeCompanyId,
  });
  const notesQuery = useQuery({
    queryKey: ['delivery-notes', user?.id, activeCompanyId],
    queryFn: () => listDeliveryNotes(activeCompanyId),
    enabled: Boolean(activeCompanyId && veRemitos),
  });
  const notes = notesQuery.data;
  const todas = salesQuery.data ?? [];
  const sinRemito = (sale) => !estaAnulada(sale) && entregaDe(sale, notes)?.completa === false;
  const term = search.trim().toLowerCase();
  const filtradas = todas.filter((sale) =>
    (filtro !== 'sin_remito' || sinRemito(sale))
    && (filtro !== 'anuladas' || estaAnulada(sale))
    && `${sale.number} ${sale.customer_name}`.toLowerCase().includes(term));
  const visibles = filtradas.slice(page * POR_PAGINA, (page + 1) * POR_PAGINA);
  const pedida = todas.find((sale) => sale.id === params.get('id'));
  const elegida = pedida ?? visibles[0];
  const hasFilters = Boolean(search || filtro);

  function cambiar(cambios) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [clave, valor] of Object.entries(cambios)) {
        if (valor) next.set(clave, valor);
        else next.delete(clave);
      }
      return next;
    }, { replace: true });
  }

  function filtrar(nuevoFiltro, texto = search) {
    setFiltro(nuevoFiltro);
    setSearch(texto);
    setPage(0);
    cambiar({ id: null });
  }

  const actualizar = () => Promise.all([
    client.invalidateQueries({ queryKey: ['sales-history', user?.id, activeCompanyId] }),
    client.invalidateQueries({ queryKey: ['receivables'] }),
    client.invalidateQueries({ queryKey: ['sale-balances'] }),
    client.invalidateQueries({ queryKey: ['sale-lots'] }),
    client.invalidateQueries({ queryKey: ['stock'] }),
    client.invalidateQueries({ queryKey: ['treasury-balances'] }),
    client.invalidateQueries({ queryKey: ['treasury-entries'] }),
    client.invalidateQueries({ queryKey: ['erp-dashboard'] }),
    client.invalidateQueries({ queryKey: ['operational-alerts'] }),
    client.invalidateQueries({ queryKey: ['production-reservations'] }),
    client.invalidateQueries({ queryKey: ['planning-availability'] }),
    client.invalidateQueries({ queryKey: ['sales-profit'] }),
    client.invalidateQueries({ queryKey: ['sales-profit-detail'] }),
    client.invalidateQueries({ queryKey: ['operational-report'] }),
  ]);

  const nueva = puedeVender && (
    <Boton variante="principal" onClick={() => cambiar({ nueva: '1' })}>
      <Plus size={17} aria-hidden="true" /> Nueva venta
    </Boton>
  );

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Número o cliente"
        onBuscar={(texto) => filtrar(filtro, texto)}
        opciones={[
          { valor: '', nombre: 'Todas' },
          ...(notes ? [{ valor: 'sin_remito', nombre: 'Sin remito completo' }] : []),
          { valor: 'anuladas', nombre: 'Anuladas' },
        ]}
        valor={filtro}
        onFiltrar={(valor) => filtrar(valor)}
      />
      {!visibles.length && (
        <Vacio titulo="No hay ventas con esos filtros">
          <Boton onClick={() => filtrar('', '')}>Limpiar filtros</Boton>
        </Vacio>
      )}
      <ul className="dx-renglones">
        {visibles.map((sale) => {
          const entrega = entregaDe(sale, notes);
          return (
            <li key={sale.id}>
              <Fila
                seleccionada={sale.id === elegida?.id}
                onClick={() => cambiar({ id: sale.id })}
                titulo={`Nº ${sale.number} · ${sale.customer_name}`}
                detalle={`${fecha(sale.created_at)} · ${dinero(sale.total)}`}
                fin={estaAnulada(sale)
                  ? <Insignia estado="urgente">Anulada</Insignia>
                  : entrega && <Insignia estado={entrega.insignia}>{entrega.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={page} total={filtradas.length} onCambiar={setPage} nombre={['venta', 'ventas']} />
      {todas.length >= 60 && <p className="dx-nota">Se muestran las últimas 60 ventas.</p>}
    </>
  );

  return (
    <Contenido acciones={nueva}>
      {can('ventas', 'crear') && !can('stock', 'crear') && (
        <p className="dx-nota" role="note">
          Para registrar ventas hace falta además el permiso para descontar stock. Pedíselo a la administración.
        </p>
      )}
      {salesQuery.error && (
        <AvisoError titulo="No se pudieron cargar las ventas" texto={friendlyError(salesQuery.error)}
          onReintentar={() => salesQuery.refetch()} />
      )}
      {salesQuery.isPending && <Esqueleto />}
      {salesQuery.data && !todas.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay ventas"
            texto="Una venta descuenta el stock en el momento y queda por cobrar hasta que registres el pago.">
            {nueva}
          </Vacio>
        </div>
      )}
      {todas.length > 0 && (
        <ListaDetalle
          etiqueta="Ventas"
          abierto={Boolean(pedida)}
          onVolver={() => cambiar({ id: null })}
          lista={lista}
          detalle={elegida ? (
            <DetalleVenta key={elegida.id} sale={elegida} notes={notes} onActualizar={actualizar} />
          ) : (
            <Vacio titulo="Nada en este filtro" texto="Elegí otro filtro o buscá por número o cliente." />
          )}
        />
      )}
      {puedeVender && (
        <NuevaVenta
          key={activeCompanyId}
          abierto={params.get('nueva') === '1'}
          onCerrar={() => cambiar({ nueva: null })}
          onRegistrada={() => { setFiltro(''); setSearch(''); setPage(0); cambiar({ nueva: null, id: null }); }}
        />
      )}
    </Contenido>
  );
}
