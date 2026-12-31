import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Vacio from '../../../compartido/componentes/Vacio';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha, hoy } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { getCommissionSummary, settleCommissions } from './comisiones';

const MAXIMO = 200;

/* Liquida lo ganado hasta un día. El número de solicitud no cambia al reintentar: no liquida dos veces. */
export default function DialogoLiquidar({ hastaInicial, onCerrar, onListo }) {
  const { activeCompanyId, user } = useAuth();
  const [hasta, setHasta] = useState(hastaInicial || hoy());
  const [fuera, setFuera] = useState(() => new Set());
  const [paso, setPaso] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [solicitud] = useState(() => crypto.randomUUID());

  const consulta = useQuery({
    queryKey: ['comisiones-liquidar', user?.id, activeCompanyId, hasta],
    queryFn: () => getCommissionSummary(activeCompanyId, { hasta, tamano: MAXIMO }),
    enabled: Boolean(activeCompanyId && hasta),
  });
  const filas = consulta.data?.filas ?? [];
  const disponibles = filas.filter((fila) => Number(fila.por_liquidar) > 0);
  const enContra = filas.filter((fila) => Number(fila.por_liquidar) < 0);
  const elegidas = disponibles.filter((fila) => !fuera.has(fila.persona_id));
  const total = elegidas.reduce((suma, fila) => suma + Math.round(Number(fila.por_liquidar) * 100), 0) / 100;

  const marcar = (id) => setFuera((actual) => {
    const nuevo = new Set(actual);
    if (nuevo.has(id)) nuevo.delete(id); else nuevo.add(id);
    return nuevo;
  });

  async function enviar(evento) {
    evento.preventDefault();
    if (ocupado || !elegidas.length) return;
    if (!paso) {
      setPaso(1);
      return;
    }
    setOcupado(true);
    try {
      const hechas = await settleCommissions(activeCompanyId, hasta,
        elegidas.map((fila) => ({ persona_id: fila.persona_id, importe: fila.por_liquidar })), solicitud);
      notifySuccess(contar(hechas.length, 'liquidación hecha', 'liquidaciones hechas'), 'Falta registrar el pago.');
      await onListo();
    } catch (error) {
      notifyError(error);
      setPaso(0);
      setOcupado(false);
      consulta.refetch();
    }
  }

  return (
    <Dialogo abierto titulo="Liquidar comisiones" ocupado={ocupado} onCerrar={onCerrar}
      pasos={['Elegir', 'Revisar']} paso={paso}
      pie={(
        <>
          <Boton disabled={ocupado} onClick={() => (paso ? setPaso(0) : onCerrar())}>{paso ? 'Volver' : 'Cerrar'}</Boton>
          <Boton type="submit" form="liquidar-comisiones" variante="principal" cargando={ocupado}
            disabled={!elegidas.length || consulta.isFetching}>
            {paso ? 'Confirmar liquidación' : 'Revisar'}
          </Boton>
        </>
      )}>
      <form id="liquidar-comisiones" onSubmit={enviar} className="dx-bloque">
        {paso === 0 && (
          <>
            <Campo etiqueta="Lo ganado hasta el día" type="date" required max={hoy()} value={hasta}
              onChange={(e) => setHasta(e.target.value)} />
            {consulta.isPending && <Esqueleto />}
            {consulta.error && <p role="alert" className="dx-error">{friendlyError(consulta.error)}</p>}
            {consulta.data && !disponibles.length && (
              <Vacio titulo="No hay nada para liquidar" texto="Hasta ese día no hay comisiones pendientes." />
            )}
            {disponibles.length > 0 && (
              <fieldset className="vta-grupo vta-opciones">
                <legend>A quiénes</legend>
                {disponibles.map((fila) => (
                  <label key={fila.persona_id} className="dx-casilla">
                    <input type="checkbox" checked={!fuera.has(fila.persona_id)} onChange={() => marcar(fila.persona_id)} />
                    <span>{fila.nombre} · <strong className="dx-cifra">{dinero(fila.por_liquidar)}</strong></span>
                  </label>
                ))}
              </fieldset>
            )}
            {enContra.length > 0 && (
              <p className="dx-nota">
                {contar(enContra.length, 'persona quedó en contra', 'personas quedaron en contra')} por cobros anulados o
                devoluciones. Se descuenta solo en su próxima liquidación.
              </p>
            )}
            {Number(consulta.data?.total_filas) > MAXIMO && (
              <p className="dx-nota">Se muestran las primeras {MAXIMO} personas. Liquidá en dos tandas.</p>
            )}
          </>
        )}
        {paso === 1 && (
          <p>
            Vas a liquidar <strong>{dinero(total)}</strong> a {contar(elegidas.length, 'persona', 'personas')}, por lo ganado
            hasta el {fecha(hasta)}. Después se registra el pago de cada una.
          </p>
        )}
      </form>
    </Dialogo>
  );
}
