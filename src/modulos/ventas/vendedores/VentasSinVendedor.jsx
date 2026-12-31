import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import CambiarVendedor from './CambiarVendedor';
import { pageSalesWithoutSeller } from './comisiones';

const TAMANO = 25;

/* Cuáles son las ventas sin vendedor, para asignarlas desde acá sin abrirlas una por una. */
export default function VentasSinVendedor({ personas, puedeAsignar, onCerrar }) {
  const { activeCompanyId, user } = useAuth();
  const [busqueda, setBusqueda] = useState('');
  const termino = useDebouncedValue(busqueda);
  const [pagina, setPagina] = useState(0);
  const [asignando, setAsignando] = useState(null);
  const consulta = useQuery({
    queryKey: ['ventas-sin-vendedor', user?.id, activeCompanyId, termino, pagina],
    queryFn: () => pageSalesWithoutSeller(activeCompanyId, { busqueda: termino, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId),
    placeholderData: (previa) => previa,
  });
  const filas = consulta.data?.filas ?? [];

  if (asignando) {
    return (
      <CambiarVendedor venta={asignando} actual={null} personas={personas}
        onCerrar={() => { setAsignando(null); setPagina(0); }} />
    );
  }

  return (
    <Dialogo abierto ancho titulo="Ventas sin vendedor" onCerrar={onCerrar}
      descripcion="No generan comisión de vendedor hasta que se asigne a alguien."
      pie={<Boton onClick={onCerrar}>Cerrar</Boton>}>
      <div className="dx-bloque">
        <Filtros texto={busqueda} etiqueta="Cliente o número de venta"
          onBuscar={(v) => { setBusqueda(v); setPagina(0); }} />
        {consulta.isPending && <Esqueleto />}
        {consulta.error && <p role="alert" className="dx-error">{friendlyError(consulta.error)}</p>}
        {consulta.data && !filas.length && (
          <Vacio titulo={termino ? 'Ninguna venta coincide' : 'Todas las ventas tienen vendedor'} />
        )}
        <ul className="dx-renglones holgados">
          {filas.map((fila) => (
            <li key={fila.venta_id} className="dx-renglon">
              <div>
                Venta Nº {fila.numero} · {fila.cliente}
                <span className="dx-sub">{fecha(fila.fecha)} · sin IVA {dinero(fila.neto)}</span>
              </div>
              {puedeAsignar && (
                <Boton onClick={() => setAsignando({ id: fila.venta_id, number: fila.numero })}
                  aria-label={`Asignar vendedor a la venta Nº ${fila.numero}`}>
                  Asignar
                </Boton>
              )}
            </li>
          ))}
        </ul>
        <Paginas pagina={pagina} total={Number(consulta.data?.total_filas ?? 0)} onCambiar={setPagina}
          nombre={['venta', 'ventas']} />
      </div>
    </Dialogo>
  );
}
