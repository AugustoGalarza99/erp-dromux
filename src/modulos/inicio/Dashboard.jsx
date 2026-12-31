import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lock, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../../compartido/contextos/AuthContext';
import { friendlyError } from '../../compartido/utilidades/notifications';
import { dinero, fecha, hoy } from '../../compartido/utilidades/formato';
import { diasHasta, URGENTE_DIAS } from '../facturacion/compartido/estados';
import { paginaPorFacturar } from '../facturacion/compartido/facturacion';
import AvisoError from '../../compartido/componentes/AvisoError';
import Boton from '../../compartido/componentes/Boton';
import Datos from '../../compartido/componentes/Datos';
import Pantalla from '../../compartido/componentes/Pantalla';
import Pendientes from '../../compartido/componentes/Pendientes';
import Tarjeta from '../../compartido/componentes/Tarjeta';
import {
  usePedidosPendientes,
  usePronostico,
  useTableroOperativo,
  useTableroProduccion,
} from '../../compartido/pendientes/consultas';
import {
  atrasadas,
  faltantes,
  ordenar,
  facturarAntesDeFinDeMes,
  pedidosDelEquipo,
  porRecibir,
} from '../../compartido/pendientes/pendientes';
import { getTreasuryBalances } from '../finanzas/tesoreria/treasury';

function saludo() {
  const hora = new Date().getHours();
  if (hora < 12) return 'Buenos días';
  if (hora < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

const empezar = [
  { nombre: 'Nueva orden de fabricación', a: '/production/orders?new=1', recurso: 'produccion_ordenes' },
  { nombre: 'Nueva venta', a: '/sales/orders?nueva=1', recurso: 'ventas_pedidos' },
  { nombre: 'Nueva orden de compra', a: '/purchases/orders?new=1', recurso: 'compras_ordenes' },
  { nombre: 'Nuevo remito', a: '/inventory/delivery-notes?nuevo=1', recurso: 'stock' },
  { nombre: 'Entrada de stock', a: '/inventory/stock?operacion=ingreso', recurso: 'stock' },
  // Lo que puede hacer quien no carga altas: solo aparecen si el rol puede, sin candado.
  { nombre: 'Ver órdenes', a: '/production/orders', recurso: 'produccion_ordenes', accion: 'ver', soloSiPuede: true },
  { nombre: 'Pedir un material', a: '/purchases/requests?new=1', recurso: 'compras_pedidos', soloSiPuede: true },
];

/* Inicio: qué resolver, la plata y empezar algo. El detalle de cada cosa vive en su módulo. */
export default function Dashboard() {
  const { activeCompany, activeCompanyId, user, can, planIncluye } = useAuth();
  const veProduccion = can('produccion_resumen', 'ver') || can('produccion_ordenes', 'ver');
  const veFinanzas = can('finanzas', 'ver');
  const veVentas = can('ventas_pedidos', 'ver');
  const veCobros = can('ventas_cobranzas', 'ver');
  const veFaltantes = veProduccion && can('produccion_reposicion', 'ver');
  const respondePedidos = can('compras_pedidos', 'ver') && can('compras_ordenes', 'crear');

  const tablero = useTableroOperativo(true, { refetchInterval: 60_000 });
  const produccion = useTableroProduccion(veProduccion);
  const pronostico = usePronostico(veFaltantes);
  const pedidos = usePedidosPendientes(respondePedidos);
  const saldos = useQuery({
    queryKey: ['treasury-balances', user?.id, activeCompanyId],
    queryFn: () => getTreasuryBalances(activeCompanyId),
    enabled: Boolean(activeCompanyId) && veFinanzas,
    staleTime: 60_000,
  });

  const veFacturacion = can('facturacion', 'ver') && can('facturacion', 'crear');
  const porFacturar = useQuery({
    queryKey: ['por-facturar', user?.id, activeCompanyId, 'inicio'],
    queryFn: () => paginaPorFacturar(activeCompanyId),
    enabled: Boolean(activeCompanyId) && veFacturacion,
    staleTime: 60_000, retry: false,
  });
  // Vienen ordenadas por fecha límite: las urgentes están al principio.
  const urgentes = (porFacturar.data?.filas ?? [])
    .filter((f) => f.limite && diasHasta(f.limite, hoy()) <= URGENTE_DIAS);

  const datos = tablero.data ?? {};
  const lista = ordenar([
    veFacturacion && facturarAntesDeFinDeMes(urgentes.length, fecha(urgentes.at(-1)?.limite),
      urgentes.length === porFacturar.data?.filas.length && porFacturar.data?.total > urgentes.length),
    atrasadas(Number(produccion.data?.overdue ?? 0)),
    faltantes(pronostico.data),
    pedidosDelEquipo(pedidos.cuantos, pedidos.urgentes),
    can('compras_ordenes', 'ver') && porRecibir(Number(datos.open_orders ?? 0)),
  ]);
  const error = tablero.error || produccion.error || pronostico.error || saldos.error;
  const cargando = tablero.isLoading || produccion.isLoading || pronostico.isLoading;

  const enCaja = saldos.data
    ?.filter((fila) => fila.active !== false)
    .reduce((total, fila) => total + Number(fila.balance ?? 0), 0);
  // Lo que el rol no puede ver se muestra con candado, no se esconde.
  const candado = (puede, modulo) => {
    if (puede) return undefined;
    return planIncluye(modulo) ? 'Acceso restringido' : 'No incluido en tu plan';
  };
  const plata = [
    {
      nombre: 'Vendido en 30 días',
      valor: dinero(datos.revenue_30d, { vacio: '…' }),
      a: '/sales/orders',
      candado: candado(veVentas, 'ventas_pedidos'),
    },
    {
      nombre: 'Por cobrar',
      valor: dinero(datos.receivables, { vacio: '…' }),
      a: '/sales/cobranzas',
      candado: candado(veCobros, 'ventas_cobranzas'),
    },
    {
      nombre: 'En caja y bancos',
      valor: dinero(enCaja, { vacio: '…' }),
      a: '/finance/treasury',
      candado: candado(veFinanzas, 'finanzas'),
    },
  ];

  const acciones = empezar
    .map((entrada) => ({ ...entrada, bloqueada: !can(entrada.recurso, entrada.accion ?? 'crear') }))
    .filter((entrada) => !(entrada.soloSiPuede && entrada.bloqueada))
    .sort((a, b) => Number(a.bloqueada) - Number(b.bloqueada));

  function actualizar() {
    tablero.refetch();
    if (veProduccion) {
      produccion.refetch();
    }
    if (veFaltantes) pronostico.refetch();
    if (respondePedidos) pedidos.refetch();
    if (veFinanzas) saldos.refetch();
  }

  const nombre = (user?.user_metadata?.full_name || '').split(' ')[0];
  const fechaLarga = new Date().toLocaleDateString('es-AR', {
    weekday: 'long', day: 'numeric', month: 'long',
  });

  return (
    <div className="dx">
      <Pantalla
        titulo={`${saludo()}${nombre ? `, ${nombre}` : ''}`}
        frase={`${activeCompany?.name ?? ''} · ${fechaLarga}`}
        acciones={(
          <Boton onClick={actualizar} cargando={tablero.isFetching}>
            {!tablero.isFetching && <RefreshCw size={16} aria-hidden="true" />}
            Actualizar
          </Boton>
        )}
      >
        {error && (
          <AvisoError titulo="Faltan algunos datos" texto={friendlyError(error)} onReintentar={actualizar} />
        )}
        <Pendientes lista={lista} cargando={cargando} incompleto={Boolean(error)} />
        {plata.some((dato) => !dato.candado) && <Datos datos={plata} />}
        {acciones.some((accion) => !accion.bloqueada) && (
          <Tarjeta titulo="Empezar algo" aria-label="Empezar algo">
            <div className="dx-empezar">
              {acciones.map((accion) => (accion.bloqueada ? (
                <span
                  key={accion.nombre}
                  className="dx-boton es-bloqueado"
                  aria-label={`${accion.nombre}: acceso restringido`}
                >
                  <Lock size={15} aria-hidden="true" /> {accion.nombre}
                </span>
              ) : (
                <Link key={accion.nombre} className="dx-boton" to={accion.a}>
                  {accion.accion !== 'ver' && <Plus size={16} aria-hidden="true" />} {accion.nombre}
                </Link>
              )))}
            </div>
          </Tarjeta>
        )}
      </Pantalla>
    </div>
  );
}
