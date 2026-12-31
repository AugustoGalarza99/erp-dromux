import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Insignia from '../../../compartido/componentes/Insignia';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha, hoy as diaDeHoy } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { isMissingFunction } from '../../ventas/compartido/pricing';
import DialogoComprobante from '../compartido/DialogoComprobante';
import { diasHasta, URGENTE_DIAS } from '../compartido/estados';
import { getOpciones, paginaPorFacturar } from '../compartido/facturacion';

const TAMANO = 25;
const FILTROS = [
  { valor: 'por_facturar', nombre: 'Todo lo que falta' },
  { valor: 'listas', nombre: 'Para facturar ya' },
  { valor: 'por_acreditar', nombre: 'Falta nota de crédito' },
  { valor: 'presupuestos', nombre: 'Presupuestos' },
];
const VACIOS = {
  por_facturar: 'No queda nada por facturar.',
  listas: 'Nada para facturar todavía, según cuándo facturás.',
  por_acreditar: 'No hay devoluciones que necesiten nota de crédito.',
  presupuestos: 'No hay ventas sin factura.',
};

function plazo(fila, hoy) {
  if (!fila.limite) return null;
  const dias = diasHasta(fila.limite, hoy);
  if (dias < 0) return { nombre: `Venció el ${fecha(fila.limite)}`, insignia: 'urgente' };
  if (dias <= URGENTE_DIAS) return { nombre: `Facturar antes del ${fecha(fila.limite)}`, insignia: 'urgente' };
  return { nombre: `Hasta el ${fecha(fila.limite)}`, insignia: '' };
}

/* Lo vendido que todavía no tiene factura (o nota de crédito). Lo que vence antes va primero. */
export default function PorFacturarPage() {
  const { activeCompanyId, user, can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const term = useDebouncedValue(search);
  const [filtro, setFiltro] = useState('por_facturar');
  const [pagina, setPagina] = useState(0);
  const [facturando, setFacturando] = useState(null);
  const hoy = diaDeHoy();
  useEffect(() => { setPagina(0); }, [term, filtro, activeCompanyId]);

  const opciones = useQuery({
    queryKey: ['facturacion-opciones', user?.id, activeCompanyId],
    queryFn: () => getOpciones(activeCompanyId),
    enabled: Boolean(activeCompanyId), retry: false,
  });
  const consulta = useQuery({
    queryKey: ['por-facturar', user?.id, activeCompanyId, term, filtro, pagina],
    queryFn: () => paginaPorFacturar(activeCompanyId, { busqueda: term, filtro, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId), retry: false,
    placeholderData: (previa) => previa,
  });

  // Se llega desde un pedido o una venta con ?pedido= o ?venta=.
  const pedido = params.get('pedido');
  const venta = params.get('venta');
  const directo = pedido ? { origen: { pedido_id: pedido } } : venta ? { origen: { venta_id: venta } } : null;
  const abierto = facturando ?? (can('facturacion', 'crear') ? directo : null);
  const cerrar = () => {
    setFacturando(null);
    if (directo) setParams({}, { replace: true });
  };

  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">La facturación todavía no está activa en este entorno.</p></Contenido>;
  }

  const filas = consulta.data?.filas ?? [];
  const faltan = opciones.data?.faltan ?? [];
  // La lista viene ordenada por fecha límite: lo urgente está en la primera página.
  const urgentes = pagina === 0 && filtro === 'por_facturar' && !term
    ? filas.filter((f) => f.limite && diasHasta(f.limite, hoy) <= URGENTE_DIAS) : [];

  return (
    <Contenido>
      {opciones.data?.entorno === 'prueba' && (
        <p className="fac-atencion" role="note">Modo de prueba: lo que emitas no es una factura válida.</p>
      )}
      {faltan.length > 0 && (
        <p className="fac-error" role="alert">
          Antes de facturar faltan datos de la empresa. <Link to="/facturacion/puntos-de-venta">Completarlos</Link>
        </p>
      )}
      {urgentes.length > 0 && (
        <p className="fac-atencion" role="alert">
          {urgentes.length === TAMANO ? `${TAMANO} o más ventas` : contar(urgentes.length, 'venta', 'ventas')}{' '}
          hay que facturar antes del {fecha(urgentes.at(-1).limite)}: la factura se emite hasta el último día del mes de la entrega.
        </p>
      )}
      {consulta.error && (
        <AvisoError titulo="No se pudo cargar lo que falta facturar" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isPending && <Esqueleto />}
      {consulta.data && (
        <>
          <div className="vta-datos">
            <Datos datos={[
              { nombre: filtro === 'por_acreditar' ? 'Para revisar' : 'Importe sin facturar',
                valor: filtro === 'por_acreditar' ? contar(consulta.data.total_filas, 'venta', 'ventas') : dinero(consulta.data.total) },
              { nombre: 'Ventas y pedidos', valor: consulta.data.total_filas },
              { nombre: 'Para facturar ya', valor: consulta.data.listas },
            ]} />
          </div>
          <section className="dx-tarjeta dx-lista" aria-label="Por facturar">
            <Filtros texto={search} etiqueta="Cliente o número" onBuscar={setSearch}
              opciones={FILTROS} valor={filtro} onFiltrar={setFiltro} />
            {!filas.length && (
              <Vacio titulo={search ? 'Nada con esa búsqueda' : VACIOS[filtro]}>
                {search && <Boton onClick={() => setSearch('')}>Ver todo</Boton>}
              </Vacio>
            )}
            <ul className="dx-renglones holgados">
              {filas.map((fila) => {
                const vence = filtro === 'por_facturar' || filtro === 'listas' ? plazo(fila, hoy) : null;
                const ficha = fila.origen === 'pedido'
                  ? `/sales/pedidos?vista=pedidos&id=${fila.id}` : `/sales/orders?id=${fila.id}`;
                return (
                  <li key={fila.id} className="dx-renglon">
                    <div>
                      <strong>{fila.cliente_nombre}</strong>
                      <span className="dx-sub">
                        {can('ventas_pedidos', 'ver')
                          ? <Link to={ficha}>{fila.origen === 'pedido' ? 'Pedido' : 'Venta'} Nº {fila.numero}</Link>
                          : `${fila.origen === 'pedido' ? 'Pedido' : 'Venta'} Nº ${fila.numero}`}
                        {` · ${fecha(fila.creado_en)}`}
                        {filtro !== 'por_acreditar' ? ` · ${dinero(fila.total)}` : ''}
                        {fila.empezado ? ' · facturado en parte' : ''}
                      </span>
                    </div>
                    <div className="dx-grupo">
                      {vence && <Insignia estado={vence.insignia}>{vence.nombre}</Insignia>}
                      {fila.en_tramite && <Insignia estado="atencion">En trámite</Insignia>}
                      {filtro === 'por_acreditar' ? (
                        <Boton onClick={() => navigate(`/facturacion/comprobantes?buscar=${encodeURIComponent(fila.cliente_nombre)}`)}>
                          Ver sus facturas
                        </Boton>
                      ) : can('facturacion', 'crear') && (
                        <Boton onClick={() => setFacturando({
                          origen: fila.origen === 'pedido' ? { pedido_id: fila.id } : { venta_id: fila.id },
                          titulo: `Facturar ${fila.origen} Nº ${fila.numero}`,
                        })}>
                          Facturar
                        </Boton>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <Paginas pagina={pagina} total={consulta.data.total_filas} onCambiar={setPagina} nombre={['venta', 'ventas']} />
          </section>
        </>
      )}
      {abierto && (
        <DialogoComprobante clase="factura" origen={abierto.origen} titulo={abierto.titulo} onCerrar={cerrar}
          onHecho={(id) => { cerrar(); navigate(`/facturacion/comprobantes?id=${id}`); }} />
      )}
    </Contenido>
  );
}
