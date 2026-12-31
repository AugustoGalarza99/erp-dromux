import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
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
import { ESTADOS_LIQUIDACION, pageSettlements } from './comisiones';
import DetalleLiquidacion from './DetalleLiquidacion';

const TAMANO = 25;
const FILTROS = [
  { valor: 'todas', nombre: 'Todas' },
  { valor: 'sin_pagar', nombre: 'Sin pagar' },
  { valor: 'pagada', nombre: 'Pagadas' },
  { valor: 'anulada', nombre: 'Anuladas' },
];

/* Lo ya liquidado, lo que falta pagar primero. */
export default function VistaLiquidaciones() {
  const { activeCompanyId, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [estado, setEstado] = useState('todas');
  const [pagina, setPagina] = useState(0);
  const consulta = useQuery({
    queryKey: ['liquidaciones', user?.id, activeCompanyId, estado, pagina],
    queryFn: () => pageSettlements(activeCompanyId, { estado, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId),
    retry: false,
    placeholderData: (previa) => previa,
  });
  const filas = consulta.data?.filas ?? [];
  const elegida = params.get('id') ?? filas[0]?.liquidacion_id;
  const abrir = (id) => setParams(id ? { vista: 'liquidaciones', id } : { vista: 'liquidaciones' }, { replace: true });

  const lista = (
    <>
      <Filtros opciones={FILTROS} valor={estado} onFiltrar={(v) => { setEstado(v); setPagina(0); abrir(null); }} />
      {!filas.length && <Vacio titulo="No hay liquidaciones en este filtro" />}
      <ul className="dx-renglones">
        {filas.map((fila) => {
          const situacion = ESTADOS_LIQUIDACION[fila.estado];
          return (
            <li key={fila.liquidacion_id}>
              <Fila
                seleccionada={fila.liquidacion_id === elegida}
                onClick={() => abrir(fila.liquidacion_id)}
                titulo={fila.nombre}
                detalle={`Nº ${fila.numero} · hasta el ${fecha(fila.hasta)} · ${dinero(fila.importe)}`}
                fin={<Insignia estado={situacion.insignia}>{situacion.nombre}</Insignia>}
              />
            </li>
          );
        })}
      </ul>
      <Paginas pagina={pagina} total={Number(consulta.data?.total_filas ?? 0)} onCambiar={setPagina}
        nombre={['liquidación', 'liquidaciones']} />
    </>
  );

  return (
    <Contenido>
      {consulta.error && (
        <AvisoError titulo="No se pudieron cargar las liquidaciones" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isPending && <Esqueleto />}
      {consulta.data && !filas.length && estado === 'todas' && !params.get('id') ? (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay liquidaciones" texto="Aparecen acá cuando se liquidan las comisiones." />
        </div>
      ) : consulta.data && (
        <ListaDetalle
          etiqueta="Liquidaciones"
          abierto={Boolean(params.get('id'))}
          onVolver={() => abrir(null)}
          lista={lista}
          detalle={elegida
            ? <DetalleLiquidacion key={elegida} liquidacionId={elegida} onFijar={abrir} />
            : <Vacio titulo="Nada en este filtro" />}
        />
      )}
    </Contenido>
  );
}
