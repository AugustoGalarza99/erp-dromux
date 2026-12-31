import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, FileDown, Undo2 } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Datos from '../../../compartido/componentes/Datos';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Insignia from '../../../compartido/componentes/Insignia';
import MasAcciones from '../../../compartido/componentes/MasAcciones';
import Tabla from '../../../compartido/componentes/Tabla';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { logoDocumentos } from '../../../compartido/servicios/logoDocumentos';
import { dinero, fecha, porcentaje } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError } from '../../../compartido/utilidades/notifications';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores';
import { cancelSettlement, cancelSettlementPayment, ESTADOS_LIQUIDACION, getSettlement, PAPELES } from './comisiones';
import DialogoMotivo from './DialogoMotivo';
import DialogoPago from './DialogoPago';

const COLUMNAS = [
  { clave: 'numero', titulo: 'Venta', render: (l) => (
    <span>Nº {l.numero} · {l.cliente}<span className="dx-sub">{fecha(l.fecha)} · {PAPELES[l.papel]}</span></span>
  ) },
  { clave: 'base', titulo: 'Sobre', numero: true, render: (l) => dinero(l.base) },
  { clave: 'porcentaje', titulo: '%', numero: true, render: (l) => porcentaje(l.porcentaje, { vacio: 'Varios' }) },
  { clave: 'importe', titulo: 'Comisión', numero: true, render: (l) => dinero(l.importe) },
];

export default function DetalleLiquidacion({ liquidacionId, onFijar }) {
  const { activeCompanyId, activeCompany, user, can, planIncluye } = useAuth();
  const client = useQueryClient();
  const [dialogo, setDialogo] = useState('');
  const [descargando, setDescargando] = useState(false);
  const consulta = useQuery({
    queryKey: ['liquidacion', user?.id, activeCompanyId, liquidacionId],
    queryFn: () => getSettlement(activeCompanyId, liquidacionId),
    enabled: Boolean(activeCompanyId),
  });

  if (consulta.isPending) return <Esqueleto />;
  if (consulta.error) return <p role="alert" className="dx-error">{friendlyError(consulta.error)}</p>;

  const liquidacion = consulta.data;
  const pago = liquidacion.pagos.find((entrada) => !entrada.anulado_en);
  const estado = ESTADOS_LIQUIDACION[liquidacion.anulada_en ? 'anulada' : pago ? 'pagada' : 'sin_pagar'];
  const gestiona = can('ventas_comisiones', 'gestionar');
  const conFinanzas = planIncluye('finanzas');
  const puedePagar = gestiona && !pago && !liquidacion.anulada_en
    && (!conFinanzas || (can('finanzas', 'ver') && can('finanzas', 'crear')));
  // La pagada o anulada baja en la lista: se deja abierta para ver cómo quedó.
  const refrescar = () => {
    onFijar(liquidacionId);
    return client.invalidateQueries();
  };

  async function descargar() {
    setDescargando(true);
    try {
      // El PDF se arma recién cuando se pide: la pantalla no carga esa parte antes.
      const { armarLiquidacionPdf } = await import('./documentoLiquidacion');
      armarLiquidacionPdf(liquidacion, activeCompany?.name, await logoDocumentos(activeCompanyId))
        .save(`liquidacion-comisiones-${liquidacion.numero}.pdf`);
    } catch (error) {
      notifyError(error);
    } finally {
      setDescargando(false);
    }
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Liquidación Nº {liquidacion.numero}</h2>
          <p>{liquidacion.nombre} · hasta el {fecha(liquidacion.hasta)}</p>
        </div>
        <div className="dx-grupo">
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          {puedePagar
            ? <Boton variante="principal" onClick={() => setDialogo('pagar')}>Registrar pago</Boton>
            : null}
          <Boton cargando={descargando} onClick={descargar}><FileDown size={16} aria-hidden="true" /> PDF</Boton>
          {gestiona && !liquidacion.anulada_en && (
            <MasAcciones grupos={[[
              pago && {
                nombre: 'Anular el pago', icono: <Undo2 size={16} />, destructiva: true, onClick: () => setDialogo('anular-pago'),
              },
              {
                nombre: 'Anular la liquidación', icono: <Ban size={16} />, destructiva: true,
                apagada: pago ? 'Primero anulá el pago' : undefined, onClick: () => setDialogo('anular'),
              },
            ]]} />
          )}
        </div>
      </header>
      <div className="vta-datos">
        <Datos datos={[
          { nombre: 'Total', valor: dinero(liquidacion.importe) },
          ...(liquidacion.pagar_desde && !pago ? [{ nombre: 'Se paga desde', valor: fecha(liquidacion.pagar_desde) }] : []),
          ...(pago ? [{ nombre: 'Pagada el', valor: fecha(pago.fecha) }] : []),
        ]} />
      </div>
      <p className="dx-nota">
        La hizo {liquidacion.hecha_por} el {fecha(liquidacion.creado_en)}.
        {liquidacion.anulada_en && ` Anulada por ${liquidacion.anulada_por}: ${liquidacion.motivo_anulacion}.`}
      </p>
      {liquidacion.pagos.length > 0 && (
        <section className="dx-bloque">
          <h3>Pagos</h3>
          <ul className="dx-renglones holgados">
            {liquidacion.pagos.map((entrada, posicion) => (
              <li key={posicion} className="dx-renglon">
                <div>
                  {fecha(entrada.fecha)} · {MEDIO_PAGO_ETIQUETA[entrada.medio_pago] ?? 'Otro'}
                  {entrada.cuenta ? ` · ${entrada.cuenta}` : ''}
                  <span className="dx-sub">
                    {entrada.hecho_por}{entrada.nota ? ` · ${entrada.nota}` : ''}
                    {entrada.anulado_en ? ` · Anulado: ${entrada.motivo_anulacion}` : ''}
                  </span>
                </div>
                <strong className="dx-cifra">{dinero(entrada.importe)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="dx-bloque">
        <h3>Ventas incluidas</h3>
        <Tabla columnas={COLUMNAS} porPagina={25}
          filas={liquidacion.lineas.map((l) => ({ ...l, id: `${l.venta_id}-${l.papel}` }))} />
      </section>

      {dialogo === 'pagar' && (
        <DialogoPago liquidacion={liquidacion} onCerrar={() => setDialogo('')} onListo={refrescar} />
      )}
      {dialogo === 'anular' && (
        <DialogoMotivo titulo={`Anular la liquidación Nº ${liquidacion.numero}`}
          descripcion="Sus ventas vuelven a quedar por liquidar. La liquidación anulada queda en el historial."
          confirmar="Anular liquidación" listo="Liquidación anulada"
          onCerrar={() => setDialogo('')}
          onConfirmar={async (motivo) => {
            await cancelSettlement(activeCompanyId, liquidacion.liquidacion_id, motivo);
            await refrescar();
          }} />
      )}
      {dialogo === 'anular-pago' && (
        <DialogoMotivo titulo={`Anular el pago de la liquidación Nº ${liquidacion.numero}`}
          descripcion={pago?.cuenta
            ? `${dinero(pago.importe)} vuelve a entrar en ${pago.cuenta}, con fecha de hoy.`
            : 'La liquidación vuelve a figurar sin pagar.'}
          confirmar="Anular pago" listo="Pago anulado"
          onCerrar={() => setDialogo('')}
          onConfirmar={async (motivo) => {
            await cancelSettlementPayment(activeCompanyId, liquidacion.liquidacion_id, motivo);
            await refrescar();
          }} />
      )}
    </div>
  );
}
