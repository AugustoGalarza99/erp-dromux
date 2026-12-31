import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Filtros from '../../../compartido/componentes/Filtros';
import Paginas from '../../../compartido/componentes/Paginas';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { useDebouncedValue } from '../../../compartido/hooks/useDebouncedValue';
import { dinero, fecha, porcentaje } from '../../../compartido/utilidades/formato';
import { friendlyError } from '../../../compartido/utilidades/notifications';
import { MARCAS_COBRO } from '../cobranzas/calculoCobranza';
import { getCommissionDetail, PAPELES } from './comisiones';

const TAMANO = 25;
const FILTROS = [
  { valor: 'por_liquidar', nombre: 'Por liquidar' },
  { valor: 'por_cobrar', nombre: 'Falta que paguen' },
  { valor: 'todas', nombre: 'Todas' },
];

/* Las ventas de una persona con su comisión, lo pendiente primero. */
export default function DetallePersona({ persona, hasta }) {
  const { activeCompanyId, user, planIncluye } = useAuth();
  const [filtro, setFiltro] = useState('por_liquidar');
  const [busqueda, setBusqueda] = useState('');
  const termino = useDebouncedValue(busqueda);
  const [pagina, setPagina] = useState(0);
  const consulta = useQuery({
    queryKey: ['comisiones-persona', user?.id, activeCompanyId, persona.persona_id, hasta, filtro, termino, pagina],
    queryFn: () => getCommissionDetail(activeCompanyId, persona.persona_id,
      { hasta, filtro, busqueda: termino, pagina, tamano: TAMANO }),
    enabled: Boolean(activeCompanyId),
    placeholderData: (previa) => previa,
  });
  const filas = consulta.data?.filas ?? [];

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>{persona.nombre}</h2>
          <p>
            {persona.ultima_hasta ? `Liquidado hasta el ${fecha(persona.ultima_hasta)}` : 'Comisiones por venta'}
          </p>
        </div>
      </header>
      <div className="vta-datos">
        <Datos datos={[
          { nombre: 'Por liquidar', valor: dinero(persona.por_liquidar) },
          ...(persona.completa ? [{ nombre: 'Liquidado sin pagar', valor: dinero(persona.sin_pagar) }] : []),
          { nombre: 'Falta que paguen', valor: dinero(persona.por_cobrar) },
        ]} />
      </div>
      {Number(persona.por_liquidar) < 0 && (
        <p className="dx-nota">Está en contra por un cobro anulado o una devolución. Se descuenta en la próxima liquidación.</p>
      )}
      {!persona.completa && <p className="dx-nota">De tu equipo ves la comisión por sus ventas, no sus pagos.</p>}

      <section className="dx-bloque">
        <Filtros texto={busqueda} etiqueta="Cliente o número de venta"
          onBuscar={(v) => { setBusqueda(v); setPagina(0); }}
          opciones={FILTROS} valor={filtro} onFiltrar={(v) => { setFiltro(v); setPagina(0); }} />
        {consulta.isPending && <Esqueleto />}
        {consulta.error && <p role="alert" className="dx-error">{friendlyError(consulta.error)}</p>}
        {consulta.data && !filas.length && <Vacio titulo="No hay ventas en este filtro" />}
        <ul className="dx-renglones holgados">
          {filas.map((fila) => (
            <li key={`${fila.venta_id}-${fila.papel}`} className="dx-renglon">
              <div>
                Venta Nº {fila.numero} · {fila.cliente}
                <span className="dx-sub">
                  {fecha(fila.fecha)} · {PAPELES[fila.papel]} · {porcentaje(fila.porcentaje, { vacio: 'Varios %' })}
                  {planIncluye('facturacion') && fila.marca ? ` · ${MARCAS_COBRO[fila.marca] ?? fila.marca}` : ''}
                </span>
                <span className="dx-sub">
                  Venta sin IVA {dinero(fila.neto)} · ya cuenta {dinero(fila.cobrado)} · comisión total {dinero(fila.comision)}
                </span>
              </div>
              <span>
                <strong className="dx-cifra">{dinero(fila.por_liquidar)}</strong>
                <span className="dx-sub">por liquidar</span>
              </span>
            </li>
          ))}
        </ul>
        <Paginas pagina={pagina} total={Number(consulta.data?.total_filas ?? 0)} onCambiar={setPagina}
          nombre={['venta', 'ventas']} />
      </section>
    </div>
  );
}
