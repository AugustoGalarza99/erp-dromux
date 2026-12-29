/* Lo que se hace con la cuenta de un cliente además de cobrar: usar lo que tiene a favor, devolverle plata y el resumen. */
import { useRef, useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { logoDocumentos } from '../../../compartido/servicios/logoDocumentos';
import { dinero, hoy } from '../../../compartido/utilidades/formato';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { contar } from '../../../compartido/utilidades/plural';
import { aCentavos, centavos, pesos, repartir } from './calculoCobranza';
import { applyCredit, getAccount, refundMoney } from './cobranzas';
import { armarResumenPdf, nombreArchivo } from './documentosCobranza';

export function UsarSaldo({ cuenta, disponible, onCerrar, onListo }) {
  const { activeCompanyId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [solicitud] = useState(() => crypto.randomUUID());
  const reparto = repartir(cuenta.pendientes, aCentavos(disponible));
  const aplicaciones = Object.entries(reparto).map(([venta_id, importe]) => ({ venta_id, importe: Number(importe) }));
  const total = aplicaciones.reduce((suma, a) => suma + aCentavos(a.importe), 0);

  async function confirmar() {
    setBusy(true);
    try {
      await applyCredit(activeCompanyId, cuenta.cliente.id, aplicaciones, solicitud);
      await onListo();
      notifySuccess('Saldo a favor aplicado', dinero(pesos(total)));
      onCerrar();
    } catch (error) {
      notifyError(error);
      setBusy(false);
    }
  }

  return (
    <Dialogo abierto ocupado={busy} titulo="Usar el saldo a favor" onCerrar={onCerrar}
      descripcion={cuenta.cliente.nombre}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton variante="principal" cargando={busy} disabled={!aplicaciones.length} onClick={confirmar}>
            Aplicar {dinero(pesos(total))}
          </Boton>
        </>
      )}
    >
      <p>
        {aplicaciones.length === 1 ? 'Se paga' : 'Se pagan'} {contar(aplicaciones.length, 'venta', 'ventas')}, empezando por la que vence antes. No entra plata nueva y no usa
        las señas de pedidos abiertos.
      </p>
    </Dialogo>
  );
}

export function DevolverSaldo({ cuenta, disponible, cuentas, onCerrar, onListo }) {
  const { activeCompanyId, planIncluye } = useAuth();
  const usaCuentas = planIncluye('finanzas');
  const [importe, setImporte] = useState(String(disponible));
  const [medio, setMedio] = useState('transferencia');
  const [cuentaId, setCuentaId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const solicitud = useRef({ datos: '', id: '' });
  const valido = centavos(importe) > 0 && centavos(importe) <= aCentavos(disponible) && (!usaCuentas || cuentaId);

  async function confirmar(event) {
    event.preventDefault();
    if (busy || !valido) return;
    const datos = {
      importe: pesos(centavos(importe)), medio_pago: medio, motivo: motivo.trim(), cuenta_id: usaCuentas ? cuentaId : null,
    };
    const texto = JSON.stringify(datos);
    if (solicitud.current.datos !== texto) solicitud.current = { datos: texto, id: crypto.randomUUID() };
    setBusy(true);
    try {
      await refundMoney(activeCompanyId, cuenta.cliente.id, datos, solicitud.current.id);
      await onListo();
      notifySuccess('Devolución registrada', dinero(datos.importe));
      onCerrar();
    } catch (error) {
      notifyError(error);
      setBusy(false);
    }
  }

  return (
    <Dialogo abierto ocupado={busy} titulo="Devolver dinero al cliente" onCerrar={onCerrar}
      descripcion={`${cuenta.cliente.nombre} · tiene ${dinero(disponible)} para devolver`}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" form="devolver-saldo" variante="principal" cargando={busy} disabled={!valido}>
            Registrar devolución
          </Boton>
        </>
      )}
    >
      <form id="devolver-saldo" onSubmit={confirmar} className="dx-ficha">
        <div className="dx-pares">
          <Campo etiqueta="Importe" type="number" min="0.01" step="0.01" required value={importe} onChange={(e) => setImporte(e.target.value)} />
          <Campo etiqueta="Cómo se lo devolvés" como="select" value={medio} onChange={(e) => { setMedio(e.target.value); setCuentaId(''); }}>
            <option value="transferencia">Transferencia</option>
            <option value="efectivo">Efectivo</option>
            <option value="otro">Otro</option>
          </Campo>
        </div>
        {usaCuentas && (
          <Campo etiqueta="Cuenta de donde sale" como="select" required value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
            <option value="">Elegí una cuenta</option>
            {cuentas.filter((c) => medio !== 'efectivo' || c.kind === 'caja')
              .map((c) => <option key={c.account_id} value={c.account_id}>{c.name}</option>)}
          </Campo>
        )}
        <Campo etiqueta="Motivo" como="textarea" required minLength={5} maxLength={240} value={motivo}
          onChange={(e) => setMotivo(e.target.value)} />
      </form>
    </Dialogo>
  );
}

export function ResumenCuenta({ clienteId, onCerrar }) {
  const { activeCompanyId, activeCompany } = useAuth();
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [busy, setBusy] = useState(false);

  async function descargar(event) {
    event.preventDefault();
    setBusy(true);
    try {
      // La base entrega de a 50 movimientos, del más nuevo al más viejo.
      const cuenta = await getAccount(activeCompanyId, clienteId, { desde, hasta });
      const movimientos = [...cuenta.movimientos];
      for (let pagina = 1; movimientos.length < cuenta.total_movimientos; pagina += 1) {
        const tanda = await getAccount(activeCompanyId, clienteId, { desde, hasta, pagina });
        if (!tanda.movimientos.length) break;
        movimientos.push(...tanda.movimientos);
      }
      armarResumenPdf({ cuenta, movimientos: movimientos.reverse(), desde, hasta, hoy: hoy() },
        activeCompany?.name, await logoDocumentos(activeCompanyId))
        .save(nombreArchivo(`cuenta ${cuenta.cliente.nombre}`));
      onCerrar();
    } catch (error) {
      notifyError(error);
      setBusy(false);
    }
  }

  return (
    <Dialogo abierto ocupado={busy} titulo="Resumen de cuenta" onCerrar={onCerrar}
      descripcion="Un PDF con lo pendiente y los movimientos, para enviarle al cliente. Sin fechas, incluye todo."
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" form="resumen-cuenta" variante="principal" cargando={busy}>Descargar PDF</Boton>
        </>
      )}
    >
      <form id="resumen-cuenta" onSubmit={descargar}>
        <div className="dx-pares">
          <Campo etiqueta="Desde (opcional)" type="date" max={hasta || hoy()} value={desde} onChange={(e) => setDesde(e.target.value)} />
          <Campo etiqueta="Hasta (opcional)" type="date" min={desde || undefined} max={hoy()} value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </div>
      </form>
    </Dialogo>
  );
}
