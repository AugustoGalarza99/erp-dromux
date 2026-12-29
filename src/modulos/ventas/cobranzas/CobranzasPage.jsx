import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Fila from '../../../compartido/componentes/Fila';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import ListaDetalle from '../../../compartido/componentes/ListaDetalle';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { getTreasuryBalances } from '../../finanzas/tesoreria/treasury';
import { listSellers } from '../clientes/clientes';
import { isMissingFunction } from '../compartido/pricing';
import { MARCAS_COBRO, situacionDeudor } from './calculoCobranza';
import { pageDebtors } from './cobranzas';
import CuentaCliente from './CuentaCliente';

const TAMANO = 25;
const FILTROS = [
  { valor: 'todos', nombre: 'Todos' },
  { valor: 'vencidos', nombre: 'Vencidos' },
  { valor: 'por_vencer', nombre: 'Por vencer' },
  { valor: 'a_favor', nombre: 'A favor' },
];

/*
 * Cobranzas: clientes con saldo a la izquierda, lo vencido primero, y la cuenta de uno a la derecha.
 * La dirección recuerda el cliente abierto (?cliente=) para llegar desde una venta, un pedido o la ficha.
 */
export default function CobranzasPage() {
  const { activeCompanyId, user, can, planIncluye } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [filtro, setFiltro] = useState('todos');
  const [marca, setMarca] = useState('');
  const [vendedor, setVendedor] = useState('');
  const [pagina, setPagina] = useState(0);
  const empresa = useRef(activeCompanyId);
  const conMarca = planIncluye('facturacion');
  const conVendedor = can('ventas_de_todos', 'ver') && can('ventas_pedidos', 'ver');

  const abrir = (id) => setParams(id ? { cliente: id } : {}, { replace: true });
  useEffect(() => { setPagina(0); }, [term, filtro, marca, vendedor]);
  useEffect(() => {
    if (empresa.current === activeCompanyId) return;
    empresa.current = activeCompanyId;
    setPagina(0); setSearch(''); setMarca(''); setVendedor('');
    abrir(null);
  }, [activeCompanyId]);

  const consulta = useQuery({
    queryKey: ['deudores', user?.id, activeCompanyId, term, filtro, marca, vendedor, pagina],
    queryFn: () => pageDebtors(activeCompanyId, { busqueda: term, filtro, marca, vendedor, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId),
    retry: false,
    placeholderData: (previa) => previa,
  });
  const vendedores = useQuery({
    queryKey: ['sales-people', user?.id, activeCompanyId],
    queryFn: () => listSellers(activeCompanyId),
    enabled: Boolean(activeCompanyId) && conVendedor,
  });
  const cuentas = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId),
    enabled: Boolean(activeCompanyId) && planIncluye('finanzas') && can('finanzas', 'ver'),
  });

  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">Las cobranzas todavía no están activas en este entorno.</p></Contenido>;
  }

  const filas = consulta.data?.filas ?? [];
  const total = Number(consulta.data?.total_filas ?? 0);
  const resumen = consulta.data?.resumen;
  const porMarca = consulta.data?.por_marca ?? [];
  const elegido = params.get('cliente') ?? filas[0]?.cliente_id;
  const filtrando = Boolean(search || marca || vendedor || filtro !== 'todos');
  const limpiar = () => { setSearch(''); setFiltro('todos'); setMarca(''); setVendedor(''); };

  const refrescar = async () => {
    // El abierto queda a la vista aunque ya no deba nada.
    if (elegido && !params.get('cliente')) abrir(elegido);
    await client.invalidateQueries();
  };

  const lista = (
    <>
      <Filtros texto={search} etiqueta="Cliente o número de venta" onBuscar={(v) => { setSearch(v); abrir(null); }}
        opciones={FILTROS} valor={filtro} onFiltrar={(v) => { setFiltro(v); abrir(null); }} />
      {(conMarca || conVendedor) && (
        <div className="vta-mas-filtros vta-filtros-anchos">
          {conMarca && (
            <select className="vta-selector" aria-label="Filtrar por marca" value={marca}
              onChange={(e) => { setMarca(e.target.value); abrir(null); }}>
              <option value="">Todas las marcas</option>
              {Object.entries(MARCAS_COBRO).map(([clave, nombre]) => <option key={clave} value={clave}>{nombre}</option>)}
            </select>
          )}
          {conVendedor && (
            <select className="vta-selector" aria-label="Filtrar por vendedor" value={vendedor}
              onChange={(e) => { setVendedor(e.target.value); abrir(null); }}>
              <option value="">Todos los vendedores</option>
              {(vendedores.data ?? []).map((v) => <option key={v.usuario_id} value={v.usuario_id}>{v.nombre}</option>)}
            </select>
          )}
        </div>
      )}
      {!filas.length && !consulta.isPending && (
        <Vacio titulo="Nadie con esos filtros">{filtrando && <Boton onClick={limpiar}>Ver todos</Boton>}</Vacio>
      )}
      <ul className="dx-renglones">
        {filas.map((fila) => {
          const estado = situacionDeudor(fila);
          const debe = Number(fila.pendiente) > 0;
          return (
            <li key={fila.cliente_id}>
              <Fila
                seleccionada={fila.cliente_id === elegido}
                onClick={() => abrir(fila.cliente_id)}
                titulo={fila.nombre}
                detalle={debe
                  ? `Debe ${dinero(fila.pendiente)} · ${contar(fila.ventas, 'venta', 'ventas')} · vence ${fecha(fila.vence_primero)}`
                  : `A favor ${dinero(fila.a_favor)}`}
                fin={<Insignia estado={estado.insignia}>{estado.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={pagina} total={total} onCambiar={setPagina} nombre={['cliente', 'clientes']} />
    </>
  );

  const hayPantalla = consulta.data && (filas.length > 0 || filtrando || params.get('cliente'));

  return (
    <Contenido>
      {consulta.error && (
        <AvisoError titulo="No se pudieron cargar las cobranzas" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isPending && <Esqueleto />}
      {consulta.data && !hayPantalla && (
        <div className="dx-tarjeta">
          <Vacio titulo={can('ventas_de_todos', 'ver') ? 'Nadie debe nada' : 'Tus clientes no deben nada'}
            texto="Cuando haya una venta sin cobrar vas a ver acá quién debe y cuánto." />
        </div>
      )}
      {hayPantalla && (
        <>
          <div className="vta-datos">
            <Datos datos={[
              { nombre: 'Por cobrar', valor: dinero(resumen.pendiente) },
              { nombre: 'Vencido', valor: dinero(resumen.vencido), urgente: Number(resumen.vencido) > 0 },
              { nombre: 'A favor de clientes', valor: dinero(resumen.a_favor) },
            ]} />
          </div>
          {conMarca && porMarca.length > 0 && (
            <p className="dx-nota">
              Por cobrar por marca: {porMarca.map((m) => `${MARCAS_COBRO[m.marca]} ${dinero(m.pendiente)}`).join(' · ')}
            </p>
          )}
          <ListaDetalle
            etiqueta="Clientes con saldo"
            abierto={Boolean(params.get('cliente'))}
            onVolver={() => abrir(null)}
            lista={lista}
            detalle={elegido ? (
              <CuentaCliente key={elegido} clienteId={elegido} onCambio={refrescar}
                cuentas={(cuentas.data ?? []).filter((c) => c.active)} />
            ) : (
              <Vacio titulo="Nadie con esos filtros" />
            )}
          />
        </>
      )}
    </Contenido>
  );
}
