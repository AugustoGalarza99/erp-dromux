import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import Filtros from '../../../compartido/componentes/Filtros';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { dinero, fecha, hoy } from '../../../compartido/utilidades/formato';
import { notifyError } from '../../../compartido/utilidades/notifications';
import { numeroPedido } from '../pedidos/estadoPedido';
import { aCentavos, centavos, pesos, repartir } from './calculoCobranza';
import { createReceipt, listPaymentSuppliers } from './cobranzas';
import MedioPago, { medioCompleto, medioParaGuardar, nuevoMedio } from './MedioPago';

const DE_A = 10;

/* Cómo arranca el formulario según desde dónde se llegó: una venta, un pedido (seña) o el cliente. */
function inicio(cuenta, ventaId, pedidoId) {
  const venta = cuenta.pendientes.find((v) => v.venta_id === ventaId);
  if (venta) return { importe: String(venta.pendiente), manual: { [venta.venta_id]: String(venta.pendiente) }, pedidoId: '' };
  const pedido = (cuenta.pedidos ?? []).find((p) => p.pedido_id === pedidoId);
  if (pedido) {
    const falta = Math.max(0, aCentavos(pedido.anticipo_importe) - aCentavos(pedido.sena_recibida));
    return { importe: falta ? String(pesos(falta)) : '', manual: {}, pedidoId: pedido.pedido_id };
  }
  return { importe: '', manual: null, pedidoId: '' };
}

/* Recibo nuevo: uno o varios medios, a qué ventas va y qué queda a favor. Se monta al abrirlo. */
export default function NuevoRecibo({ cuenta, ventaId, pedidoId, cuentas, onCerrar, onRegistrado }) {
  const { activeCompanyId, user, can, planIncluye } = useAuth();
  // Quien maneja Caja y bancos elige la cuenta; quien solo cobra, no: administración la asigna después.
  const eligeCuenta = planIncluye('finanzas') && can('finanzas', 'crear') && can('finanzas', 'ver');
  const [arranque] = useState(() => inicio(cuenta, ventaId, pedidoId));
  const [medios, setMedios] = useState(() => [nuevoMedio(arranque.importe)]);
  const [manual, setManual] = useState(arranque.manual);
  const [pedido, setPedido] = useState(arranque.pedidoId);
  const [dia, setDia] = useState(hoy);
  const [nota, setNota] = useState('');
  const [confirmado, setConfirmado] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [visibles, setVisibles] = useState(DE_A);
  const [busy, setBusy] = useState(false);
  // Reintentar lo mismo usa la misma solicitud: el servidor devuelve el recibo ya hecho, no crea otro.
  const solicitud = useRef({ datos: '', id: '' });

  const proveedores = useQuery({
    queryKey: ['proveedores-cobro', user?.id, activeCompanyId],
    queryFn: () => listPaymentSuppliers(activeCompanyId),
    enabled: can('compras_proveedores', 'ver'),
  });

  const total = medios.reduce((suma, m) => suma + (centavos(m.importe) ?? 0), 0);
  const reparto = manual ?? repartir(cuenta.pendientes, total);
  const elegidas = cuenta.pendientes.filter((v) => (centavos(reparto[v.venta_id]) ?? 0) > 0);
  const aplicado = elegidas.reduce((suma, v) => suma + centavos(reparto[v.venta_id]), 0);
  const conError = cuenta.pendientes.filter((v) => {
    const texto = reparto[v.venta_id];
    return texto && !(centavos(texto) <= aCentavos(v.pendiente));
  });
  const sobra = total - aplicado;
  // Sin ficha no hay a quién dejarle saldo a favor.
  const sinFicha = Boolean(cuenta.cliente.mostrador);
  const listo = !(sinFicha && sobra !== 0) && total > 0 && medios.every((m) => medioCompleto(m, eligeCuenta)) && !conError.length && sobra >= 0
    && elegidas.length <= 200 && (sobra === 0 || confirmado) && !(pedido && sobra <= 0);

  // La venta desde la que se llegó va primera, para que no quede escondida en una lista larga.
  const filtradas = cuenta.pendientes.filter((v) => !busqueda || String(v.numero).includes(busqueda.trim()))
    .sort((a, b) => Number(b.venta_id === ventaId) - Number(a.venta_id === ventaId));
  const cambiarMedios = (nuevos) => { setMedios(nuevos); setConfirmado(false); };
  const imputar = (id, valor) => { setManual({ ...reparto, [id]: valor }); setConfirmado(false); };

  async function guardar(event) {
    event.preventDefault();
    if (busy || !listo) return;
    const datos = {
      cliente_id: cuenta.cliente.id,
      fecha: dia,
      nota: nota.trim(),
      pedido_id: sobra > 0 && pedido ? pedido : null,
      medios: medios.map((m) => medioParaGuardar(m, eligeCuenta)),
      aplicaciones: elegidas.map((v) => ({ venta_id: v.venta_id, importe: pesos(centavos(reparto[v.venta_id])) })),
      a_favor: pesos(sobra),
    };
    const texto = JSON.stringify(datos);
    if (solicitud.current.datos !== texto) solicitud.current = { datos: texto, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const recibo = await createReceipt(activeCompanyId, datos, solicitud.current.id);
      await onRegistrado(recibo);
    } catch (error) {
      notifyError(error);
      setBusy(false);
    }
  }

  return (
    <Dialogo
      abierto
      ancho
      ocupado={busy}
      titulo="Registrar cobro"
      descripcion={sinFicha ? `${cuenta.pendientes[0]?.cliente_nombre ?? cuenta.cliente.nombre} · venta de mostrador` : cuenta.cliente.nombre}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" form="nuevo-recibo" variante="principal" cargando={busy} disabled={!listo}>
            {total > 0 ? `Cobrar ${dinero(pesos(total))}` : 'Cobrar'}
          </Boton>
        </>
      )}
    >
      <form id="nuevo-recibo" onSubmit={guardar} className="dx-ficha">
        <Campo etiqueta="Fecha del cobro" type="date" required max={hoy()} value={dia} onChange={(e) => setDia(e.target.value)} />
        {medios.map((medio, i) => (
          <MedioPago key={medio.clave} medio={medio} numero={i + 1} cuentas={cuentas} proveedores={proveedores.data ?? []}
            eligeCuenta={eligeCuenta}
            onCambiar={(nuevo) => cambiarMedios(medios.map((m) => (m.clave === nuevo.clave ? nuevo : m)))}
            onQuitar={medios.length > 1 ? () => cambiarMedios(medios.filter((m) => m.clave !== medio.clave)) : undefined} />
        ))}
        {medios.length < 20 && (
          <Boton variante="texto" onClick={() => cambiarMedios([...medios, nuevoMedio()])}>
            <Plus size={16} aria-hidden="true" /> Agregar otro medio de pago
          </Boton>
        )}

        {cuenta.pendientes.length > 0 && (
          <section className="dx-bloque">
            <h3>Qué está pagando</h3>
            <p className="dx-nota">
              {manual ? 'Repartido a mano. ' : 'Se reparte solo, empezando por lo que vence antes. '}
              {manual && (
                <Boton variante="texto" onClick={() => { setManual(null); setConfirmado(false); }}>Repartir solo</Boton>
              )}
            </p>
            {cuenta.pendientes.length > DE_A && (
              <Filtros texto={busqueda} etiqueta="Buscar venta por número" onBuscar={(v) => { setBusqueda(v); setVisibles(DE_A); }} />
            )}
            <ul className="dx-renglones holgados">
              {filtradas.slice(0, visibles).map((venta) => (
                <li key={venta.venta_id} className="dx-renglon vta-imputar">
                  <div>
                    <strong>Venta Nº {venta.numero}</strong>
                    <span className={`dx-sub ${venta.vencida ? 'dx-error' : ''}`}>
                      {venta.vencida ? 'Venció' : 'Vence'} {fecha(venta.vence_en)} · falta {dinero(venta.pendiente)}
                    </span>
                    {conError.includes(venta) && <span role="alert" className="dx-sub dx-error">Supera lo que falta.</span>}
                  </div>
                  <input type="number" min="0" step="0.01" inputMode="decimal" aria-label={`Importe para la venta ${venta.numero}`}
                    value={reparto[venta.venta_id] ?? ''} placeholder="0" onChange={(e) => imputar(venta.venta_id, e.target.value)} />
                </li>
              ))}
            </ul>
            {filtradas.length > visibles && (
              <Boton onClick={() => setVisibles(visibles + 40)}>Mostrar más ({filtradas.length - visibles})</Boton>
            )}
          </section>
        )}

        <dl className="vta-hechos">
          <div><dt>Cobrás</dt><dd>{dinero(pesos(total))}</dd></div>
          <div><dt>Va a ventas</dt><dd>{dinero(pesos(aplicado))}</dd></div>
          <div><dt>Sobra</dt><dd>{dinero(pesos(sobra))}</dd></div>
        </dl>
        {sobra < 0 && <p role="alert" className="vta-aviso">Estás repartiendo más de lo que cobrás.</p>}
        {elegidas.length > 200 && <p role="alert" className="vta-aviso">Un recibo cubre hasta 200 ventas.</p>}
        {sinFicha && sobra > 0 && <p role="alert" className="vta-aviso">Cobrás más de lo que falta de esta venta.</p>}
        {sobra > 0 && !sinFicha && (
          <div className="vta-confirmar">
            {(cuenta.pedidos ?? []).length > 0 && (
              <Campo etiqueta="¿Es la seña de un pedido?" como="select" value={pedido}
                onChange={(e) => { setPedido(e.target.value); setConfirmado(false); }}>
                <option value="">No: queda a favor del cliente</option>
                {cuenta.pedidos.map((p) => (
                  <option key={p.pedido_id} value={p.pedido_id}>
                    Sí, del pedido Nº {numeroPedido(p.numero)}
                    {Number(p.anticipo_importe) > 0 ? ` (seña pactada ${dinero(p.anticipo_importe)})` : ''}
                  </option>
                ))}
              </Campo>
            )}
            <label className="vta-marcar">
              <input type="checkbox" checked={confirmado} onChange={(e) => setConfirmado(e.target.checked)} />
              {` Confirmo que ${dinero(pesos(sobra))} quedan ${pedido ? 'como seña del pedido' : 'a favor del cliente'}`}
            </label>
          </div>
        )}
        {pedido && sobra <= 0 && total > 0 && (
          <p role="alert" className="vta-aviso">No queda dinero para la seña: bajá lo repartido a las ventas.</p>
        )}
        <Campo etiqueta="Observaciones (opcional)" como="textarea" maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} />
      </form>
    </Dialogo>
  );
}
