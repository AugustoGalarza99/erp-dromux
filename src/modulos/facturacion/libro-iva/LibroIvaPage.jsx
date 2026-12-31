import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Contenido from '../../../compartido/componentes/Contenido';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Periodo, { periodoInicial, periodoValido } from '../../../compartido/componentes/Periodo';
import Tabla from '../../../compartido/componentes/Tabla';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha, porcentaje } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { isMissingFunction } from '../../ventas/compartido/pricing';
import { getLibroIva } from '../compartido/facturacion';
import { descargarLibro } from './libroExcel';

const CLASES = [
  { valor: 'todos', nombre: 'Todos' },
  { valor: 'factura', nombre: 'Facturas' },
  { valor: 'nota_credito', nombre: 'Notas de crédito' },
  { valor: 'nota_debito', nombre: 'Notas de débito' },
];

const COLUMNAS = [
  {
    clave: 'comprobante', titulo: 'Comprobante',
    render: (fila) => (
      <Link to={`/facturacion/comprobantes?id=${fila.id}`}>{fila.nombre} {fila.numero}</Link>
    ),
  },
  { clave: 'fecha', titulo: 'Fecha', render: (fila) => fecha(fila.fecha) },
  { clave: 'cliente_nombre', titulo: 'Cliente' },
  { clave: 'neto_gravado', titulo: 'Neto gravado', numero: true, render: (fila) => dinero(fila.neto_gravado) },
  { clave: 'total_impuesto', titulo: 'IVA', numero: true, render: (fila) => dinero(fila.total_impuesto) },
  { clave: 'total', titulo: 'Total', numero: true, render: (fila) => dinero(fila.total) },
];

const COLUMNAS_ALICUOTA = [
  { clave: 'porcentaje', titulo: 'Alícuota', render: (fila) => porcentaje(fila.porcentaje) },
  { clave: 'base', titulo: 'Neto gravado', numero: true, render: (fila) => dinero(fila.base) },
  { clave: 'impuesto', titulo: 'IVA', numero: true, render: (fila) => dinero(fila.impuesto) },
];

/* Lo facturado y autorizado en un período, con sus totales. Las notas de crédito restan. */
export default function LibroIvaPage() {
  const { activeCompanyId, user, can } = useAuth();
  const [periodo, setPeriodo] = useState(periodoInicial);
  const [busqueda, setBusqueda] = useState('');
  const [clase, setClase] = useState('todos');
  const [bajando, setBajando] = useState(false);
  const completo = can('ventas_de_todos', 'ver');
  const consulta = useQuery({
    queryKey: ['libro-iva', user?.id, activeCompanyId, periodo.desde, periodo.hasta],
    queryFn: () => getLibroIva(activeCompanyId, periodo.desde, periodo.hasta),
    enabled: Boolean(activeCompanyId && completo && periodoValido(periodo)), retry: false,
  });

  if (!completo) {
    return (
      <Contenido>
        <div className="dx-tarjeta">
          <Vacio titulo="Tu rol no puede ver el Libro IVA"
            texto="El libro incluye las ventas de todas las personas. Pedile al administrador el permiso «Ver las ventas de todos»." />
        </div>
      </Contenido>
    );
  }
  if (isMissingFunction(consulta.error)) {
    return <Contenido><p className="dx-nota" role="note">El Libro IVA todavía no está activo en este entorno.</p></Contenido>;
  }

  const libro = consulta.data;
  const totales = libro?.totales;
  const texto = busqueda.trim().toLowerCase();
  const filas = (libro?.filas ?? []).filter((fila) => (clase === 'todos' || fila.clase === clase)
    && (!texto || `${fila.cliente_nombre} ${fila.documento} ${fila.numero}`.toLowerCase().includes(texto)));

  /* Al descargar se pide de nuevo: sale lo último y el servidor vuelve a revisar el permiso. */
  const descargar = async () => {
    setBajando(true);
    try {
      const fresco = await getLibroIva(activeCompanyId, periodo.desde, periodo.hasta);
      await descargarLibro(fresco, periodo.desde, periodo.hasta);
    } catch (error) {
      toast.error(friendlyError(error));
    } finally {
      setBajando(false);
    }
  };

  return (
    <Contenido acciones={(
      <Boton variante="principal" cargando={bajando} disabled={!libro?.filas.length} onClick={descargar}>
        <Download size={16} aria-hidden="true" /> Descargar Excel
      </Boton>
    )}>
      <Periodo valor={periodo} onCambiar={setPeriodo} />
      {consulta.error && (
        <AvisoError titulo="No se pudo armar el Libro IVA" texto={friendlyError(consulta.error)}
          onReintentar={() => consulta.refetch()} />
      )}
      {consulta.isLoading && <Esqueleto />}
      {libro?.entorno === 'prueba' && (
        <p className="fac-atencion" role="note">Estás en modo de prueba: estos comprobantes no tienen valor. No se los pases al contador.</p>
      )}
      {libro?.sin_resolver > 0 && (
        <p className="fac-atencion" role="alert">
          Hay {contar(libro.sin_resolver, 'comprobante', 'comprobantes')} de este período sin autorizar: no están en el libro.{' '}
          <Link to="/facturacion/comprobantes">Revisar en Comprobantes</Link>
        </p>
      )}
      {libro && !libro.filas.length && (
        <div className="dx-tarjeta">
          <Vacio titulo="No hay comprobantes autorizados en este período" texto="Probá con otras fechas." />
        </div>
      )}
      {libro?.filas.length > 0 && (
        <>
          <div className="dx-importes"><Datos datos={[
            { nombre: 'Comprobantes', valor: totales.cantidad },
            { nombre: 'Neto gravado', valor: dinero(totales.neto_gravado) },
            ...(Number(totales.exento) ? [{ nombre: 'Exento', valor: dinero(totales.exento) }] : []),
            ...(Number(totales.no_gravado) ? [{ nombre: 'No gravado', valor: dinero(totales.no_gravado) }] : []),
            { nombre: 'IVA', valor: dinero(totales.total_impuesto) },
            { nombre: 'Total', valor: dinero(totales.total) },
          ]} /></div>
          {libro.alicuotas.length > 0 && (
            <Tarjeta titulo="IVA por alícuota">
              <Tabla clave="porcentaje" filas={libro.alicuotas} columnas={COLUMNAS_ALICUOTA} />
            </Tarjeta>
          )}
          <Tarjeta titulo="Comprobantes">
            <Filtros texto={busqueda} etiqueta="Cliente, CUIT o número" onBuscar={setBusqueda}
              opciones={CLASES} valor={clase} onFiltrar={setClase} />
            <Tabla key={`${periodo.desde}|${periodo.hasta}|${clase}|${texto}`} filas={filas} columnas={COLUMNAS}
              vacio={<Vacio titulo="Ningún comprobante con ese filtro" />} />
          </Tarjeta>
        </>
      )}
    </Contenido>
  );
}
