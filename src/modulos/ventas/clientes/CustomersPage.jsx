import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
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
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { listCustomers, setCustomerActive } from '../compartido/sales';
import { assignCustomerPriceList, listCustomerPriceLists, listPriceLists } from '../listas-precios/priceLists';
import DialogoCliente from './DialogoCliente';

const POR_PAGINA = 25;

export default function CustomersPage() {
  const { activeCompanyId, user, can, role } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [filtro, setFiltro] = useState('');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(null); // null: cerrado · {}: nuevo · cliente
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['sales-customers', user?.id, activeCompanyId],
    queryFn: () => listCustomers(activeCompanyId),
    enabled: !!activeCompanyId,
  });
  // Listas de precios (migración 039): si no existen todavía, la lista simplemente no se muestra.
  const listsQuery = useQuery({
    queryKey: ['price-lists', user?.id, activeCompanyId],
    queryFn: () => listPriceLists(activeCompanyId),
    enabled: !!activeCompanyId, retry: false, staleTime: 60_000,
  });
  const assignQuery = useQuery({
    queryKey: ['customer-price-lists', user?.id, activeCompanyId],
    queryFn: () => listCustomerPriceLists(activeCompanyId),
    enabled: !!activeCompanyId && listsQuery.isSuccess, retry: false, staleTime: 60_000,
  });
  const priceLists = (listsQuery.data ?? []).filter((list) => !list.archived);
  const assigned = new Map((assignQuery.data ?? []).map((row) => [row.customer_id, row.price_list_id]));
  const canAssign = role === 'administrador' && can('ventas', 'editar') && listsQuery.isSuccess;

  useEffect(() => {
    setEditing(null);
    setSearch('');
    setPage(0);
  }, [activeCompanyId]);

  const todos = query.data ?? [];
  const filtrados = todos.filter((entry) =>
    (filtro !== 'inactivos' || !entry.active)
    && (filtro !== 'activos' || entry.active)
    && `${entry.name} ${entry.tax_id} ${entry.phone}`.toLocaleLowerCase('es-AR')
      .includes(search.toLocaleLowerCase('es-AR')));
  const visibles = filtrados.slice(page * POR_PAGINA, (page + 1) * POR_PAGINA);
  const pedido = todos.find((entry) => entry.id === params.get('id'));
  const customer = pedido ?? visibles[0];
  const abrir = (id) => setParams(id ? { id } : {}, { replace: true });
  const refresh = () => client.invalidateQueries({ queryKey: ['sales-customers', user?.id, activeCompanyId] });

  function filtrar(nuevo, texto = search) {
    setFiltro(nuevo);
    setSearch(texto);
    setPage(0);
    abrir('');
  }

  async function assignList(target, listId) {
    setBusy(true);
    try {
      await assignCustomerPriceList(activeCompanyId, target.id, listId);
      await client.invalidateQueries({ queryKey: ['customer-price-lists', user?.id, activeCompanyId] });
      notifySuccess(listId ? 'Lista asignada' : 'Vuelve a la lista predeterminada', target.name);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(target) {
    setBusy(true);
    try {
      await setCustomerActive(activeCompanyId, target.id, !target.active);
      await refresh();
      notifySuccess(target.active ? 'Cliente desactivado' : 'Cliente activado');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const nuevo = can('ventas', 'crear') && (
    <Boton variante="principal" onClick={() => setEditing({})}>
      <Plus size={17} aria-hidden="true" /> Nuevo cliente
    </Boton>
  );

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Nombre, CUIT o teléfono"
        onBuscar={(texto) => filtrar(filtro, texto)}
        opciones={[{ valor: '', nombre: 'Todos' }, { valor: 'activos', nombre: 'Activos' }, { valor: 'inactivos', nombre: 'Inactivos' }]}
        valor={filtro}
        onFiltrar={(valor) => filtrar(valor)}
      />
      {!visibles.length && (
        <Vacio titulo="No se encontraron clientes">
          <Boton onClick={() => filtrar('', '')}>Limpiar filtros</Boton>
        </Vacio>
      )}
      <ul className="dx-renglones">
        {visibles.map((entry) => (
          <li key={entry.id}>
            <Fila
              seleccionada={entry.id === customer?.id}
              onClick={() => abrir(entry.id)}
              titulo={entry.name}
              detalle={[entry.tax_id || 'Sin documento', entry.phone || 'Sin teléfono'].join(' · ')}
              fin={!entry.active && <Insignia estado="atencion">Inactivo</Insignia>}
            />
          </li>
        ))}
      </ul>
      <Paginas pagina={page} total={filtrados.length} onCambiar={setPage} nombre={['cliente', 'clientes']} />
    </>
  );

  return (
    <Contenido acciones={nuevo}>
      {query.error && (
        <AvisoError titulo="No se pudieron cargar los clientes" texto={friendlyError(query.error)}
          onReintentar={() => query.refetch()} />
      )}
      {query.isPending && <Esqueleto />}
      {query.data && !todos.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay clientes" texto="Cargá cada cliente una sola vez y reutilizalo en ventas y presupuestos.">
            {nuevo}
          </Vacio>
        </div>
      )}
      {todos.length > 0 && (
        <ListaDetalle
          etiqueta="Clientes"
          abierto={Boolean(pedido)}
          onVolver={() => abrir('')}
          lista={lista}
          detalle={customer ? (
            <div className="dx-ficha" key={customer.id}>
              <header className="dx-ficha-cabeza">
                <div>
                  <h2>{customer.name}</h2>
                  <p>{customer.tax_id || 'Sin documento'}</p>
                </div>
                <div className="dx-grupo">
                  {!customer.active && <Insignia estado="atencion">Inactivo</Insignia>}
                  {can('ventas', 'editar') && (
                    <>
                      <Boton onClick={() => setEditing(customer)}><Pencil size={16} aria-hidden="true" /> Editar</Boton>
                      <MasAcciones grupos={[[{
                        nombre: customer.active ? 'Desactivar' : 'Activar',
                        destructiva: customer.active,
                        apagada: busy ? 'Guardando…' : undefined,
                        onClick: () => toggle(customer),
                      }]]} />
                    </>
                  )}
                </div>
              </header>
              <ul className="dx-renglones holgados">
                {[['Teléfono', customer.phone], ['Correo', customer.email], ['Dirección', customer.address], ['Notas', customer.notes]]
                  .map(([nombre, valor]) => (
                    <li key={nombre}><span className="dx-sub">{nombre}</span>{valor || '—'}</li>
                  ))}
              </ul>
              {listsQuery.isSuccess && (canAssign ? (
                <Campo etiqueta="Lista de precios" como="select" disabled={busy}
                  value={assigned.get(customer.id) ?? ''} onChange={(event) => assignList(customer, event.target.value)}>
                  <option value="">Predeterminada</option>
                  {priceLists.map((list) => <option key={list.id} value={list.id}>{list.name} ({list.currency})</option>)}
                </Campo>
              ) : (
                <p className="dx-nota">
                  Lista de precios: {priceLists.find((list) => list.id === assigned.get(customer.id))?.name ?? 'predeterminada'}
                </p>
              ))}
            </div>
          ) : (
            <Vacio titulo="Nada en este filtro" />
          )}
        />
      )}
      {editing && (
        <DialogoCliente
          customer={editing.id ? editing : null}
          onCerrar={() => setEditing(null)}
          onGuardado={async (id) => {
            await refresh();
            setEditing(null);
            if (id) abrir(id);
          }}
        />
      )}
    </Contenido>
  );
}
