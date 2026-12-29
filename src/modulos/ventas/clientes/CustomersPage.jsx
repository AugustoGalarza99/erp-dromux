import { useDeferredValue, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Plus, Upload } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import ConfirmDeleteDialog from '../../../compartido/componentes/ConfirmDeleteDialog';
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
import { listCustomers } from '../compartido/sales';
import { listPriceLists } from '../listas-precios/priceLists';
import {
  deleteCustomer, getSalesOptions, listCustomerTypes, listExtraPriceLists, listSellers, saveCustomer,
} from './clientes';
import { comparable } from './datosCliente';
import DialogoCliente from './DialogoCliente';
import DialogoTipos from './DialogoTipos';
import FichaCliente, { documentoDe } from './FichaCliente';
import ImportarClientes from './ImportarClientes';

const POR_PAGINA = 25;
const SIN_FILTROS = { estado: 'activos', tipo: '', vendedor: '' };

export default function CustomersPage() {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [filtros, setFiltros] = useState(SIN_FILTROS);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(null); // null: cerrado · {}: nuevo · cliente
  const [abierto, setAbierto] = useState(''); // 'importar' o 'tipos'
  const [borrando, setBorrando] = useState(null);
  const [busy, setBusy] = useState(false);
  const autoriza = can('ventas_autorizaciones', 'gestionar');
  const verTodos = can('ventas_de_todos', 'ver');
  const scope = [user?.id, activeCompanyId];
  const enabled = !!activeCompanyId;

  const query = useQuery({ queryKey: ['sales-customers', ...scope], queryFn: () => listCustomers(activeCompanyId), enabled });
  const listas = useQuery({
    queryKey: ['price-lists', ...scope], queryFn: () => listPriceLists(activeCompanyId),
    enabled, retry: false, staleTime: 60_000,
  });
  const extras = useQuery({
    queryKey: ['sales-customer-extra-lists', ...scope], queryFn: () => listExtraPriceLists(activeCompanyId), enabled,
  });
  const tipos = useQuery({ queryKey: ['sales-customer-types', ...scope], queryFn: () => listCustomerTypes(activeCompanyId), enabled });
  // Los nombres de vendedores solo los recibe quien autoriza o ve las ventas de todos.
  const personas = useQuery({
    queryKey: ['sales-people', ...scope], queryFn: () => listSellers(activeCompanyId),
    enabled: enabled && (autoriza || (verTodos && can('ventas_pedidos', 'ver'))), retry: false, staleTime: 60_000,
  });
  const opciones = useQuery({
    queryKey: ['sales-options', ...scope], queryFn: () => getSalesOptions(activeCompanyId),
    enabled, retry: false, staleTime: 60_000,
  });

  const porCliente = new Map();
  for (const fila of extras.data ?? []) {
    porCliente.set(fila.cliente_id, [...(porCliente.get(fila.cliente_id) ?? []), fila.lista_id]);
  }
  const contexto = {
    autoriza, listas: listas.data ?? [], extras: porCliente, tipos: tipos.data ?? [],
    personas: personas.data ?? [], opciones: opciones.data,
  };

  useEffect(() => {
    setEditing(null);
    setAbierto('');
    setBorrando(null);
    setSearch('');
    setFiltros(SIN_FILTROS);
    setPage(0);
  }, [activeCompanyId]);

  const todos = query.data ?? [];
  const buscado = comparable(useDeferredValue(search));
  const digitos = buscado.replace(/\D/g, '');
  const filtrados = todos.filter((c) => {
    if (filtros.estado === 'activos' && !c.active) return false;
    if (filtros.estado === 'inactivos' && c.active) return false;
    if (filtros.tipo && c.tipo_id !== filtros.tipo) return false;
    if (filtros.vendedor && c.vendedor_id !== filtros.vendedor) return false;
    if (!buscado) return true;
    const texto = comparable(`${c.name} ${c.tax_id} ${c.phone} ${c.email} ${c.contactos.map((p) => p.nombre).join(' ')}`);
    // Un CUIT se encuentra con o sin guiones.
    return texto.includes(buscado) || (digitos.length >= 6 && c.tax_id.replace(/\D/g, '').includes(digitos));
  });
  const activos = todos.filter((c) => c.active).length;
  const paginas = Math.max(1, Math.ceil(filtrados.length / POR_PAGINA));
  const actual = Math.min(page, paginas - 1);
  const visibles = filtrados.slice(actual * POR_PAGINA, (actual + 1) * POR_PAGINA);
  const pedido = todos.find((entry) => entry.id === params.get('id'));
  const customer = pedido ?? visibles[0];
  const abrir = (id) => setParams(id ? { id } : {}, { replace: true });

  const refresh = () => Promise.all(
    ['sales-customers', 'sales-customer-extra-lists', 'sales-customer-types', 'sales-customer-situation']
      .map((nombre) => client.invalidateQueries({ queryKey: [nombre, ...scope] })),
  );

  function filtrar(cambio) {
    setFiltros((previos) => ({ ...previos, ...cambio }));
    setPage(0);
    abrir('');
  }

  function buscar(texto) {
    setSearch(texto);
    setPage(0);
    abrir('');
  }

  async function ejecutar(accion, mensaje, detalle) {
    setBusy(true);
    try {
      await accion();
      await refresh();
      notifySuccess(mensaje, detalle);
      return true;
    } catch (error) {
      notifyError(error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const nuevo = can('ventas_clientes', 'crear') && (
    <Boton variante="principal" onClick={() => setEditing({})}>
      <Plus size={17} aria-hidden="true" /> Nuevo cliente
    </Boton>
  );
  const importar = can('ventas_clientes', 'crear') && (
    <Boton onClick={() => setAbierto('importar')}>
      <Upload size={17} aria-hidden="true" /> Importar desde Excel
    </Boton>
  );
  // Sin los catálogos no se puede revisar ni guardar con seguridad: el diálogo espera.
  const catalogos = !tipos.isPending && !extras.isPending && !listas.isPending && !(autoriza && personas.isPending);

  const lista = (
    <>
      <Filtros
        texto={search}
        etiqueta="Nombre, CUIT o teléfono"
        onBuscar={buscar}
        opciones={[
          { valor: 'activos', nombre: 'Activos', cantidad: activos },
          { valor: 'inactivos', nombre: 'Inactivos', cantidad: todos.length - activos },
          { valor: '', nombre: 'Todos', cantidad: todos.length },
        ]}
        valor={filtros.estado}
        onFiltrar={(estado) => filtrar({ estado })}
      />
      {(contexto.tipos.length > 0 || (verTodos && contexto.personas.length > 1)) && (
        <div className="vta-mas-filtros">
          {contexto.tipos.length > 0 && (
            <select className="vta-selector" aria-label="Tipo de cliente" value={filtros.tipo}
              onChange={(event) => filtrar({ tipo: event.target.value })}>
              <option value="">Todos los tipos</option>
              {contexto.tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          )}
          {verTodos && contexto.personas.length > 1 && (
            <select className="vta-selector" aria-label="Vendedor" value={filtros.vendedor}
              onChange={(event) => filtrar({ vendedor: event.target.value })}>
              <option value="">Todos los vendedores</option>
              {contexto.personas.map((p) => <option key={p.usuario_id} value={p.usuario_id}>{p.nombre}</option>)}
            </select>
          )}
        </div>
      )}
      {!visibles.length && (
        <Vacio titulo="No se encontraron clientes">
          <Boton onClick={() => { setSearch(''); filtrar({ ...SIN_FILTROS, estado: '' }); }}>Ver todos</Boton>
        </Vacio>
      )}
      <ul className="dx-renglones">
        {visibles.map((entry) => (
          <li key={entry.id}>
            <Fila
              seleccionada={entry.id === customer?.id}
              onClick={() => abrir(entry.id)}
              titulo={entry.name}
              detalle={[documentoDe(entry), entry.phone || 'Sin teléfono'].join(' · ')}
              fin={!entry.active && <Insignia estado="atencion">Inactivo</Insignia>}
            />
          </li>
        ))}
      </ul>
      <Paginas pagina={actual} total={filtrados.length} onCambiar={setPage} nombre={['cliente', 'clientes']} />
    </>
  );

  return (
    <Contenido acciones={(
      <>
        {autoriza && <MasAcciones grupos={[[{ nombre: 'Tipos de cliente', onClick: () => setAbierto('tipos') }]]} />}
        {importar}
        {nuevo}
      </>
    )}>
      {query.error && (
        <AvisoError titulo="No se pudieron cargar los clientes" texto={friendlyError(query.error)}
          onReintentar={() => query.refetch()} />
      )}
      {(tipos.error || extras.error) && (
        <AvisoError titulo="No se pudieron cargar las condiciones de los clientes"
          texto={friendlyError(tipos.error || extras.error)} onReintentar={() => { tipos.refetch(); extras.refetch(); }} />
      )}
      {query.isPending && <Esqueleto />}
      {query.data && !todos.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay clientes" texto="Cargalos uno por uno o todos juntos desde Excel.">
            <div className="dx-grupo">{importar}{nuevo}</div>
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
            <FichaCliente
              key={customer.id}
              cliente={customer}
              contexto={contexto}
              ocupado={busy}
              onEditar={() => setEditing(customer)}
              onActivar={() => ejecutar(
                () => saveCustomer(activeCompanyId, customer.id, { activo: !customer.active }),
                customer.active ? 'Cliente desactivado' : 'Cliente activado',
                customer.name,
              )}
              onEliminar={() => setBorrando(customer)}
            />
          ) : (
            <Vacio titulo="Nada en este filtro" />
          )}
        />
      )}
      {editing && catalogos && (
        <DialogoCliente
          cliente={editing.id ? editing : null}
          contexto={contexto}
          onCerrar={() => setEditing(null)}
          onGuardado={async (id) => {
            await refresh();
            setEditing(null);
            if (id) abrir(id);
          }}
        />
      )}
      {abierto === 'importar' && catalogos && (
        <ImportarClientes contexto={contexto} onImportado={refresh} onCerrar={() => setAbierto('')} />
      )}
      {abierto === 'tipos' && (
        <DialogoTipos tipos={contexto.tipos} listas={contexto.listas} onCambiado={refresh} onCerrar={() => setAbierto('')} />
      )}
      {borrando && (
        <ConfirmDeleteDialog
          open
          busy={busy}
          title={`¿Eliminar a ${borrando.name}?`}
          description="Solo se puede si nunca tuvo ventas, cotizaciones ni pedidos. Si tiene historial, desactivalo."
          onCancel={() => setBorrando(null)}
          onConfirm={async () => {
            const ok = await ejecutar(() => deleteCustomer(activeCompanyId, borrando.id), 'Cliente eliminado', borrando.name);
            setBorrando(null);
            if (ok) abrir('');
          }}
        />
      )}
    </Contenido>
  );
}
