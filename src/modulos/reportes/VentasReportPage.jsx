import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import AvisoError from '../../compartido/componentes/AvisoError';
import Boton from '../../compartido/componentes/Boton';
import Contenido from '../../compartido/componentes/Contenido';
import Datos from '../../compartido/componentes/Datos';
import Esqueleto from '../../compartido/componentes/Esqueleto';
import Filtros from '../../compartido/componentes/Filtros';
import Periodo, { periodoInicial, periodoValido } from '../../compartido/componentes/Periodo';
import Tabla from '../../compartido/componentes/Tabla';
import Tarjeta from '../../compartido/componentes/Tarjeta';
import Vacio from '../../compartido/componentes/Vacio';
import Vistas from '../../compartido/componentes/Vistas';
import { useAuth } from '../../compartido/contextos/AuthContext';
import { cantidad, dinero, fecha, porcentaje } from '../../compartido/utilidades/formato';
import { friendlyError } from '../../compartido/utilidades/notifications';
import { supabase } from '../../compartido/utilidades/supabase';
import { isMissingFunction } from '../ventas/compartido/pricing';
import { cambio, descargarVentas, filasDe, GRUPOS } from './ventasExcel';

async function getEstadisticas(empresa, desde, hasta) {
  const { data, error } = await supabase.rpc('ventas_estadisticas', { p_empresa: empresa, p_desde: desde, p_hasta: hasta });
  if (error) throw error;
  return data;
}

function Variacion({ ahora, antes }) {
  const valor = cambio(ahora, antes);
  if (valor === null) return <span>{Number(ahora) > 0 ? 'Nuevo' : '—'}</span>;
  const signo = valor > 0 ? '+' : '';
  return (
    <span className={valor > 0 ? 'rep-sube' : valor < 0 ? 'rep-baja' : undefined}>
      {signo}{porcentaje(valor, { decimales: 1 })}
    </span>
  );
}

function columnasDe(grupo) {
  const info = GRUPOS.find((g) => g.valor === grupo);
  const columnas = [{ clave: 'nombre', titulo: info.uno }];
  if (grupo === 'por_producto') {
    columnas.push({ clave: 'cantidad', titulo: 'Cantidad', numero: true, render: (f) => cantidad(f.cantidad, { unidad: f.unidad }) });
  } else {
    columnas.push({ clave: 'ventas', titulo: 'Ventas', numero: true });
  }
  columnas.push({ clave: 'neto', titulo: 'Vendido sin IVA', numero: true, render: (f) => dinero(f.neto) });
  if (grupo !== 'por_marca') {
    columnas.push(
      { clave: 'antes', titulo: 'Antes', numero: true, render: (f) => dinero(f.antes) },
      { clave: 'cambio', titulo: 'Cambio', numero: true, render: (f) => <Variacion ahora={f.neto} antes={f.antes} /> },
    );
  }
  return columnas;
}

/* Cuánto se vendió y a quién, comparado con el período anterior. Sin costos. */
export default function VentasReportPage() {
  const { activeCompanyId, user, can } = useAuth();
  const [periodo, setPeriodo] = useState(periodoInicial);
  const [grupo, setGrupo] = useState('por_cliente');
  const [busqueda, setBusqueda] = useState('');
  const [bajando, setBajando] = useState(false);
  const permitido = can('ventas_pedidos', 'ver');
  const consulta = useQuery({
    queryKey: ['ventas-estadisticas', user?.id, activeCompanyId, periodo.desde, periodo.hasta],
    queryFn: () => getEstadisticas(activeCompanyId, periodo.desde, periodo.hasta),
    enabled: Boolean(activeCompanyId && permitido && periodoValido(periodo)), retry: false,
  });

  if (!permitido) {
    return (
      <Contenido>
        <div className="dx-tarjeta">
          <Vacio titulo="Tu rol no puede ver las ventas" texto="Pedile al administrador que revise tus permisos." />
        </div>
      </Contenido>
    );
  }
  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">Las estadísticas de ventas todavía no están activas en este entorno.</p></Contenido>;
  }

  const datos = consulta.data;
  const grupos = GRUPOS.filter((g) => g.valor !== 'por_marca' || datos?.usa_marca);
  const actual = grupos.some((g) => g.valor === grupo) ? grupo : 'por_cliente';
  const texto = busqueda.trim().toLowerCase();
  const filas = datos ? filasDe(datos, actual)
    .filter((f) => !texto || `${f.nombre} ${f.codigo ?? ''}`.toLowerCase().includes(texto)) : [];
  const vacio = datos && !Number(datos.total.ventas) && !Number(datos.total.ventas_antes) && !Number(datos.total.neto);
  const variacion = datos && cambio(datos.total.neto, datos.total.antes);

  /* Al descargar se pide de nuevo: sale lo último y el servidor vuelve a revisar el permiso. */
  const descargar = async () => {
    setBajando(true);
    try {
      const fresco = await getEstadisticas(activeCompanyId, periodo.desde, periodo.hasta);
      await descargarVentas(fresco, periodo.desde, periodo.hasta);
    } catch (error) {
      toast.error(friendlyError(error));
    } finally {
      setBajando(false);
    }
  };

  return (
    <Contenido acciones={(
      <Boton variante="principal" cargando={bajando} disabled={!datos || vacio} onClick={descargar}>
        <Download size={16} aria-hidden="true" /> Descargar Excel
      </Boton>
    )}>
      <Periodo valor={periodo} onCambiar={setPeriodo} />
      {consulta.error && (
        <AvisoError titulo="No se pudieron calcular las ventas" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isLoading && <Esqueleto />}
      {datos?.solo_propias && <p className="dx-nota" role="note">Estás viendo solo tus ventas.</p>}
      {vacio && (
        <div className="dx-tarjeta">
          <Vacio titulo="No hay ventas en este período" texto="Probá con otras fechas." />
        </div>
      )}
      {datos && !vacio && (
        <>
          <div className="dx-importes"><Datos datos={[
            { nombre: 'Vendido sin IVA', valor: dinero(datos.total.neto) },
            { nombre: 'Ventas', valor: datos.total.ventas },
            { nombre: 'Período anterior', valor: dinero(datos.total.antes) },
            { nombre: 'Cambio', valor: variacion === null ? '—' : <Variacion ahora={datos.total.neto} antes={datos.total.antes} /> },
          ]} /></div>
          <p className="dx-nota">
            «Antes» es del {fecha(datos.antes_desde)} al {fecha(datos.antes_hasta)}. Los importes no llevan IVA y ya
            descuentan devoluciones y anulaciones.
          </p>
          <Tarjeta titulo="Detalle">
            <Vistas etiqueta="Ver las ventas por" opciones={grupos} valor={actual}
              onCambiar={(v) => { setGrupo(v); setBusqueda(''); }} />
            <Filtros texto={busqueda} etiqueta="Buscar" onBuscar={setBusqueda} />
            <Tabla key={`${periodo.desde}|${periodo.hasta}|${actual}|${texto}`} clave="clave" filas={filas}
              columnas={columnasDe(actual)} vacio={<Vacio titulo="Nada con ese nombre" />} />
            {(actual === 'por_producto' || actual === 'por_lista') && Number(datos.sin_producto) !== 0 && (
              <p className="dx-nota">
                Además hay {dinero(datos.sin_producto)} en bonificaciones, intereses u otros importes que no son de un
                producto: están en el total de arriba.
              </p>
            )}
          </Tarjeta>
        </>
      )}
    </Contenido>
  );
}
