import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha, porcentaje } from '../../../compartido/utilidades/formato';
import CambiarVendedor from './CambiarVendedor';
import { getCommissionOptions, getSaleCommission, PAPELES } from './comisiones';

/* En el detalle de una venta: quién cobra comisión por ella. Sin permiso sobre todas, solo lo propio. */
export default function ComisionDeVenta({ venta }) {
  const { activeCompanyId, user, can } = useAuth();
  const [cambiando, setCambiando] = useState(false);
  const ve = can('ventas_comisiones', 'ver');
  const gestiona = can('ventas_comisiones', 'gestionar');
  const consulta = useQuery({
    queryKey: ['comision-venta', user?.id, activeCompanyId, venta.id],
    queryFn: () => getSaleCommission(activeCompanyId, venta.id),
    enabled: Boolean(activeCompanyId) && ve,
    retry: false,
  });
  const opciones = useQuery({
    queryKey: ['comisiones-opciones', user?.id, activeCompanyId],
    queryFn: () => getCommissionOptions(activeCompanyId),
    enabled: Boolean(activeCompanyId) && ve && gestiona,
    retry: false,
  });
  const comision = consulta.data;
  const puedeCambiar = gestiona && opciones.data?.activas;
  if (!ve || consulta.isPending || consulta.error || (!comision && !puedeCambiar)) return null;

  return (
    <details className="dx-plegable">
      <summary>Comisión{comision?.vendedor ? ` · vendió ${comision.vendedor}` : ''}</summary>
      <div className="dx-bloque">
        {!comision?.partes.length && <p className="dx-nota">Esta venta no genera comisión.</p>}
        <ul className="dx-renglones holgados">
          {(comision?.partes ?? []).map((parte) => (
            <li key={`${parte.persona_id}-${parte.papel}`} className="dx-renglon">
              <div>
                {parte.nombre}
                <span className="dx-sub">
                  {PAPELES[parte.papel]} · {porcentaje(parte.porcentaje, { vacio: 'Varios %' })} · ya ganó {dinero(parte.ganada)}
                </span>
              </div>
              <strong className="dx-cifra">{dinero(parte.comision)}</strong>
            </li>
          ))}
        </ul>
        {(comision?.correcciones ?? []).map((cambio) => (
          <p key={cambio.fecha} className="dx-nota">
            Corregida por {cambio.autor} el {fecha(cambio.fecha)}: {cambio.motivo}
          </p>
        ))}
        {puedeCambiar && (
          <div className="dx-grupo"><Boton onClick={() => setCambiando(true)}>Cambiar vendedor</Boton></div>
        )}
      </div>
      {cambiando && (
        <CambiarVendedor venta={venta} actual={comision?.vendedor_id} personas={opciones.data.personas}
          onCerrar={() => setCambiando(false)} />
      )}
    </details>
  );
}
