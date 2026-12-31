import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { isMissingFunction } from '../../ventas/compartido/pricing';
import { ESTADOS_COMPROBANTE } from '../compartido/estados';
import { paginaComprobantes } from '../compartido/facturacion';
import DetalleComprobante from './DetalleComprobante';

const TAMANO = 25;
const FILTROS = [
  { valor: 'todos', nombre: 'Todos' },
  { valor: 'en_tramite', nombre: 'Sin autorizar' },
  { valor: 'rechazado', nombre: 'Rechazados' },
  { valor: 'con_aviso', nombre: 'Con aviso' },
  { valor: 'descartado', nombre: 'Descartados' },
];

/* Facturas y notas, las más nuevas primero. La dirección recuerda el abierto (?id=). */
export default function ComprobantesPage() {
  const { activeCompanyId, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('buscar') ?? '');
  const term = useDebouncedValue(search);
  const [estado, setEstado] = useState('todos');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [pagina, setPagina] = useState(0);
  useEffect(() => { setPagina(0); }, [term, estado, desde, hasta, activeCompanyId]);

  const consulta = useQuery({
    queryKey: ['comprobantes', user?.id, activeCompanyId, term, estado, desde, hasta, pagina],
    queryFn: () => paginaComprobantes(activeCompanyId, { busqueda: term, estado, desde, hasta, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId), retry: false,
    placeholderData: (previa) => previa,
  });

  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">La facturación todavía no está activa en este entorno.</p></Contenido>;
  }

  const filas = consulta.data?.filas ?? [];
  const total = Number(consulta.data?.total_filas ?? 0);
  const elegido = params.get('id') ?? filas[0]?.id;
  const filtrando = Boolean(search || desde || hasta || estado !== 'todos');
  const abrir = (id) => setParams(id ? { id } : {}, { replace: true });
  const limpiar = () => { setSearch(''); setEstado('todos'); setDesde(''); setHasta(''); abrir(null); };

  const lista = (
    <>
      <Filtros texto={search} etiqueta="Cliente, CUIT o número" onBuscar={(v) => { setSearch(v); abrir(null); }}
        opciones={FILTROS} valor={estado} onFiltrar={(v) => { setEstado(v); abrir(null); }} />
      <div className="fac-fechas">
        <label>Desde<input type="date" value={desde} onChange={(e) => { setDesde(e.target.value); abrir(null); }} /></label>
        <label>Hasta<input type="date" value={hasta} onChange={(e) => { setHasta(e.target.value); abrir(null); }} /></label>
      </div>
      {!filas.length && !consulta.isPending && (
        <Vacio titulo="No hay comprobantes con esos filtros">
          {filtrando && <Boton onClick={limpiar}>Ver todos</Boton>}
        </Vacio>
      )}
      <ul className="dx-renglones">
        {filas.map((fila) => {
          const situacion = ESTADOS_COMPROBANTE[fila.estado];
          return (
            <li key={fila.id}>
              <Fila
                seleccionada={fila.id === elegido}
                onClick={() => abrir(fila.id)}
                titulo={fila.cliente_nombre}
                detalle={`${fila.nombre} ${fila.numero ?? 'sin número'} · ${fecha(fila.fecha)} · ${dinero(fila.total)}`}
                fin={fila.aviso_cuenta
                  ? <Insignia estado="urgente">Con aviso</Insignia>
                  : <Insignia estado={situacion.insignia}>{situacion.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={pagina} total={total} onCambiar={setPagina} nombre={['comprobante', 'comprobantes']} />
    </>
  );

  return (
    <Contenido>
      {consulta.error && (
        <AvisoError titulo="No se pudieron cargar los comprobantes" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isPending && <Esqueleto />}
      {consulta.data && !filas.length && !filtrando && !params.get('id') && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no emitiste comprobantes" texto="Las facturas y notas aparecen acá. Se emiten desde «Por facturar»." />
        </div>
      )}
      {consulta.data && (filas.length > 0 || filtrando || params.get('id')) && (
        <ListaDetalle
          etiqueta="Comprobantes"
          abierto={Boolean(params.get('id'))}
          onVolver={() => abrir(null)}
          lista={lista}
          detalle={elegido
            ? <DetalleComprobante key={elegido} comprobanteId={elegido} onAbrir={abrir} />
            : <Vacio titulo="Nada en este filtro" />}
        />
      )}
    </Contenido>
  );
}
