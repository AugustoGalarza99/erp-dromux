import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, FileDown } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Insignia from '../../../compartido/componentes/Insignia';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { logoDocumentos } from '../../../compartido/servicios/logoDocumentos';
import { dinero, fecha } from '../../../compartido/utilidades/formato';
import { friendlyError, notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores';
import { ESTADOS_CHEQUE } from './calculoCobranza';
import { cancelReceipt, getReceipt } from './cobranzas';
import { armarReciboPdf, nombreArchivo } from './documentosCobranza';

/* Un recibo ya hecho: se descarga o se anula. recien: viene de registrarlo. */
export default function DetalleRecibo({ reciboId, recien, onCerrar, onAnulado }) {
  const { activeCompanyId, activeCompany, user, can } = useAuth();
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const consulta = useQuery({
    queryKey: ['recibo', user?.id, activeCompanyId, reciboId],
    queryFn: () => getReceipt(activeCompanyId, reciboId),
    retry: false,
  });
  const recibo = consulta.data;

  async function descargar() {
    try {
      armarReciboPdf(recibo, activeCompany?.name, await logoDocumentos(activeCompanyId))
        .save(nombreArchivo(`recibo ${recibo.numero}`));
    } catch (error) {
      notifyError(error);
    }
  }

  async function anular(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await cancelReceipt(activeCompanyId, reciboId, motivo);
      await onAnulado();
      await consulta.refetch();
      setAnulando(false);
      notifySuccess('Cobro anulado', 'Las ventas vuelven a figurar pendientes.');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      abierto
      ocupado={busy}
      titulo={recibo ? `Recibo Nº ${recibo.numero}` : 'Recibo'}
      descripcion={recibo ? `${recibo.cliente_nombre} · ${fecha(recibo.fecha)}` : undefined}
      onCerrar={onCerrar}
      pie={recibo && (anulando ? (
        <>
          <Boton disabled={busy} onClick={() => setAnulando(false)}>Volver</Boton>
          <Boton type="submit" form="anular-recibo" variante="destructivo" cargando={busy}>Anular este cobro</Boton>
        </>
      ) : (
        <>
          {!recibo.anulado_en && can('ventas_cobranzas', 'gestionar') && (
            <Boton variante="destructivo" onClick={() => { setMotivo(''); setAnulando(true); }}>
              <Ban size={16} aria-hidden="true" /> Anular
            </Boton>
          )}
          <Boton variante="principal" onClick={descargar}><FileDown size={16} aria-hidden="true" /> Descargar recibo</Boton>
        </>
      ))}
    >
      {consulta.isPending && <Esqueleto />}
      {consulta.error && (
        <AvisoError titulo="No se pudo cargar el recibo" texto={friendlyError(consulta.error)} onReintentar={() => consulta.refetch()} />
      )}
      {recibo && anulando && (
        <form id="anular-recibo" onSubmit={anular}>
          <p className="vta-confirmar">
            El cobro deja de contar y las ventas vuelven a quedar pendientes. El recibo y el motivo quedan en el historial.
          </p>
          <Campo etiqueta="Motivo de la anulación" como="textarea" required minLength={5} maxLength={300}
            value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        </form>
      )}
      {recibo && !anulando && (
        <div className="dx-ficha">
          {recien && !recibo.anulado_en && <p role="status" className="dx-nota">Cobro registrado. Entregale el recibo al cliente.</p>}
          {recibo.anulado_en && (
            <p className="vta-aviso"><Insignia estado="urgente">Anulado</Insignia> {recibo.motivo_anulacion}</p>
          )}
          <dl className="vta-hechos">
            <div><dt>Importe</dt><dd>{dinero(recibo.importe)}</dd></div>
            {Number(recibo.a_favor) > 0 && <div><dt>Queda a favor</dt><dd>{dinero(recibo.a_favor)}</dd></div>}
            {Number(recibo.devuelto_al_cliente) > 0 && (
              <div><dt>Devuelto al cliente</dt><dd>{dinero(recibo.devuelto_al_cliente)}</dd></div>
            )}
          </dl>
          {recibo.pedido_numero && <p className="dx-nota">Seña del pedido Nº {recibo.pedido_numero}.</p>}
          <ul className="dx-renglones holgados">
            {(recibo.medios ?? []).map((medio) => (
              <li key={medio.cobro_id} className="dx-renglon">
                <div>
                  <strong>{MEDIO_PAGO_ETIQUETA[medio.medio_pago]}</strong>
                  {medio.referencia && <span className="dx-sub">{medio.referencia}</span>}
                  {medio.cheque && (
                    <span className="dx-sub">
                      {medio.cheque.banco} Nº {medio.cheque.numero} · cobro {fecha(medio.cheque.fecha_cobro)} · {ESTADOS_CHEQUE[medio.cheque.estado]}
                    </span>
                  )}
                  {medio.cuenta && <span className="dx-sub">Entró en {medio.cuenta}</span>}
                </div>
                <strong className="dx-cifra">{dinero(medio.importe)}</strong>
              </li>
            ))}
          </ul>
          {recibo.ventas?.length > 0 && (
            <details className="dx-plegable">
              <summary>{recibo.anulado_en ? 'Ventas que pagaba' : 'Ventas que paga'} ({recibo.ventas.length})</summary>
              <ul className="dx-renglones holgados">
                {recibo.ventas.map((venta) => (
                  <li key={venta.venta_id} className="dx-renglon">
                    <div>Venta Nº {venta.numero}</div>
                    <strong className="dx-cifra">{dinero(venta.importe)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {recibo.nota && <p className="dx-nota">{recibo.nota}</p>}
        </div>
      )}
    </Dialogo>
  );
}
