import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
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
import { dinero, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { isMissingFunction } from '../compartido/pricing';
import { getCommissionSummary } from './comisiones';
import DetallePersona from './DetallePersona';
import DialogoLiquidar from './DialogoLiquidar';
import VentasSinVendedor from './VentasSinVendedor';

const TAMANO = 25;

/* Personas con comisión a la izquierda, lo que hay que resolver primero, y sus ventas a la derecha. */
export default function VistaComisiones({ opciones, onConfigurar, onLiquidado }) {
  const { activeCompanyId, user, can } = useAuth();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [busqueda, setBusqueda] = useState('');
  const termino = useDebouncedValue(busqueda);
  const [hasta, setHasta] = useState(hoy);
  const [pagina, setPagina] = useState(0);
  const [liquidando, setLiquidando] = useState(false);
  const [viendoSin, setViendoSin] = useState(false);

  const consulta = useQuery({
    queryKey: ['comisiones', user?.id, activeCompanyId, hasta, termino, pagina],
    queryFn: () => getCommissionSummary(activeCompanyId, { hasta, busqueda: termino, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId),
    retry: false,
    placeholderData: (previa) => previa,
  });

  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">Las comisiones todavía no están activas en este entorno.</p></Contenido>;
  }

  const filas = consulta.data?.filas ?? [];
  const resumen = consulta.data?.resumen;
  const elegida = filas.find((fila) => fila.persona_id === params.get('persona')) ?? filas[0];
  const abrir = (persona) => setParams(persona ? { persona } : {}, { replace: true });
  const puedeLiquidar = can('ventas_comisiones', 'gestionar') && Number(resumen?.por_liquidar) > 0;
  const apagadas = opciones && !opciones.activas;
  const sinVendedor = Number(consulta.data?.sin_vendedor ?? 0);
  // Quien solo ve lo suyo entra directo a sus ventas: una lista de una persona no aporta nada.
  const soloYo = consulta.data && !consulta.data.ve_todas && !termino && Number(consulta.data.total_filas) === 1;

  const fechaHasta = (
    <div className="vta-mas-filtros">
      <Campo etiqueta="Ganado hasta" type="date" max={hoy()} value={hasta}
        onChange={(e) => { setHasta(e.target.value || hoy()); setPagina(0); }} />
    </div>
  );

  const lista = (
    <>
      <Filtros texto={busqueda} etiqueta="Buscar persona" onBuscar={(v) => { setBusqueda(v); setPagina(0); abrir(null); }} />
      {fechaHasta}
      {!filas.length && !consulta.isPending && <Vacio titulo="Nadie con ese nombre" />}
      <ul className="dx-renglones">
        {filas.map((fila) => (
          <li key={fila.persona_id}>
            <Fila
              seleccionada={fila.persona_id === elegida?.persona_id}
              onClick={() => abrir(fila.persona_id)}
              titulo={fila.nombre}
              detalle={`Por liquidar ${dinero(fila.por_liquidar)} · falta que paguen ${dinero(fila.por_cobrar)}`}
              fin={Number(fila.sin_pagar) > 0
                ? <Insignia estado="atencion">Sin pagar</Insignia>
                : fila.ya_liquidada ? <Insignia>Ya liquidada</Insignia> : null}
            />
          </li>
        ))}
      </ul>
      <Paginas pagina={pagina} total={Number(consulta.data?.total_filas ?? 0)} onCambiar={setPagina}
        nombre={['persona', 'personas']} />
    </>
  );

  return (
    <Contenido acciones={puedeLiquidar
      ? <Boton variante="principal" onClick={() => setLiquidando(true)}>Liquidar</Boton> : null}>
      {consulta.error && (
        <AvisoError titulo="No se pudieron cargar las comisiones" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isPending && <Esqueleto />}
      {apagadas && (
        <p className="dx-nota" role="note">
          Las comisiones están apagadas: las ventas nuevas no generan nada.{' '}
          {onConfigurar && <Boton variante="texto" onClick={onConfigurar}>Ir a configurarlas</Boton>}
        </p>
      )}
      {consulta.data && !filas.length && !termino && (
        <div className="dx-tarjeta">
          <Vacio titulo="Todavía no hay comisiones"
            texto="Cuando haya vendedores con porcentaje y ventas cobradas, se ven acá." />
        </div>
      )}
      {consulta.data && (filas.length > 0 || termino) && (
        <>
          {consulta.data.ve_todas && (
            <div className="vta-datos">
              <Datos datos={[
                { nombre: 'Por liquidar', valor: dinero(resumen.por_liquidar) },
                { nombre: 'Liquidado sin pagar', valor: dinero(resumen.sin_pagar) },
                { nombre: 'Falta que paguen los clientes', valor: dinero(resumen.por_cobrar) },
              ]} />
            </div>
          )}
          {sinVendedor > 0 && (
            <p className="dx-nota">
              {contar(sinVendedor, 'venta quedó', 'ventas quedaron')} sin vendedor.{' '}
              <Boton variante="texto" onClick={() => setViendoSin(true)}>Ver cuáles</Boton>
            </p>
          )}
          {soloYo ? (
            <section className="dx-tarjeta dx-detalle">
              {fechaHasta}
              <DetallePersona key={`${elegida.persona_id}-${hasta}`} persona={elegida} hasta={hasta} />
            </section>
          ) : (
            <ListaDetalle
              etiqueta="Personas con comisión"
              abierto={Boolean(params.get('persona'))}
              onVolver={() => abrir(null)}
              lista={lista}
              detalle={elegida
                ? <DetallePersona key={`${elegida.persona_id}-${hasta}`} persona={elegida} hasta={hasta} />
                : <Vacio titulo="Nadie con ese nombre" />}
            />
          )}
        </>
      )}
      {viendoSin && (
        <VentasSinVendedor personas={opciones?.personas ?? []}
          puedeAsignar={can('ventas_comisiones', 'gestionar') && Boolean(opciones?.activas)}
          onCerrar={() => setViendoSin(false)} />
      )}
      {liquidando && (
        <DialogoLiquidar hastaInicial={hasta} onCerrar={() => setLiquidando(false)}
          onListo={async () => {
            await client.invalidateQueries();
            setLiquidando(false);
            onLiquidado();
          }} />
      )}
    </Contenido>
  );
}
