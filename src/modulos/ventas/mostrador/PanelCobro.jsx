import { Plus } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import { dinero } from '../../../compartido/utilidades/formato';
import { pesos } from '../cobranzas/calculoCobranza';
import MedioPago, { nuevoMedio } from '../cobranzas/MedioPago';

export const medioAutomatico = (medio = 'efectivo') => ({ ...nuevoMedio(), medio, auto: true });

// Que el campo en uso no quede tapado por el botón fijo.
const dejarALaVista = (campo) => {
  if (!campo.closest('.vta-cobro-pie')) campo.scrollIntoView({ block: 'nearest' });
};

/* Quién compra, cómo paga y el botón que cierra la venta. Enter en un importe cobra. */
export default function PanelCobro({
  form, poner, clientes, usaMarca, sumaIva, neto, iva, total, cobro, medios, onMedios, puedeCobrar,
  cuentas, proveedores, eligeCuenta, aviso, listo, ocupado, enDuda, onCobrar,
}) {
  const sinFicha = !form.clienteId;
  const cambiar = (nuevo, visto) => onMedios(medios.map((m) => {
    if (m.clave !== nuevo.clave) return m;
    // Mientras no escriban un importe, el medio sigue tomando solo lo que falta.
    return nuevo.importe === visto.importe ? { ...nuevo, importe: m.importe, auto: m.auto } : { ...nuevo, auto: false };
  }));

  let boton = puedeCobrar ? 'Cobrar' : 'Vender sin cobrar';
  if (enDuda) boton = 'Reintentar';
  else if (total > 0) boton = cobro.cobrado > 0 ? `Cobrar ${dinero(pesos(cobro.cobrado))}` : 'Vender sin cobrar';

  return (
    <form id="mostrador-cobro" className="dx-tarjeta dx-bloque vta-cobro" onSubmit={(evento) => { evento.preventDefault(); onCobrar(); }}
      onFocus={(evento) => {
        if (evento.target.type === 'number') evento.target.select();
        dejarALaVista(evento.target);
      }}
      onInput={(evento) => dejarALaVista(evento.target)}
      onBlur={() => { if (medios.some((m) => !m.auto && m.importe === '')) onMedios(medios.map((m) => (m.importe === '' ? { ...m, auto: true } : m))); }}>
      <dl className="vta-total-venta" aria-live="polite">
        {iva > 0 && <div><dt>Subtotal</dt><dd>{dinero(neto)}</dd></div>}
        {iva > 0 && <div><dt>IVA</dt><dd>{dinero(iva)}</dd></div>}
        <div className="total"><dt>{sumaIva ? 'Total con IVA' : 'Total'}</dt><dd>{dinero(pesos(total))}</dd></div>
      </dl>
      <fieldset className="vta-sin-marco dx-bloque" disabled={ocupado || enDuda}>
        <Campo etiqueta="Cliente" como="select" value={form.clienteId} onChange={(e) => poner('clienteId', e.target.value)}>
          <option value="">{puedeCobrar ? 'Consumidor final, sin ficha' : 'Elegí un cliente'}</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.name}{c.tax_id ? ` · ${c.tax_id}` : ''}</option>)}
        </Campo>
        {sinFicha && puedeCobrar && (
          <details className="dx-plegable">
            <summary>Anotar nombre o documento (opcional)</summary>
            <div className="dx-bloque">
              <Campo etiqueta="Nombre" maxLength={160} value={form.nombre} onChange={(e) => poner('nombre', e.target.value)} />
              <div className="vta-documento">
                <Campo etiqueta="Tipo" como="select" value={form.documentoTipo} onChange={(e) => poner('documentoTipo', e.target.value)}>
                  <option value="dni">DNI</option><option value="cuit">CUIT</option><option value="cuil">CUIL</option>
                </Campo>
                <Campo etiqueta="Número" inputMode="numeric" maxLength={20} value={form.documento} onChange={(e) => poner('documento', e.target.value)} />
              </div>
            </div>
          </details>
        )}
        {usaMarca && (
          <Campo etiqueta="Esta venta" como="select" value={form.marca} onChange={(e) => poner('marca', e.target.value)}>
            <option value="con_factura">Por facturar</option>
            <option value="presupuesto">Presupuesto (sin factura)</option>
          </Campo>
        )}
        {cobro.vistos.map((medio, i) => (
          <MedioPago key={medio.clave} medio={medio} numero={cobro.vistos.length > 1 ? i + 1 : ''} cuentas={cuentas}
            proveedores={proveedores} eligeCuenta={eligeCuenta} onCambiar={(nuevo) => cambiar(nuevo, medio)}
            onQuitar={medios.length > 1 || !sinFicha ? () => onMedios(medios.filter((m) => m.clave !== medio.clave)) : undefined} />
        ))}
        {puedeCobrar && medios.length < 20 && (
          <Boton variante="texto" onClick={() => onMedios([...medios, medioAutomatico(medios.length ? 'transferencia' : 'efectivo')])}>
            <Plus size={16} aria-hidden="true" /> {medios.length ? 'Agregar otro medio de pago' : 'Cobrar ahora'}
          </Boton>
        )}
      </fieldset>
      <div className="vta-cobro-pie">
        {cobro.vuelto > 0 && <p className="vta-vuelto" role="status">Vuelto <strong>{dinero(pesos(cobro.vuelto))}</strong></p>}
        {total > 0 && !sinFicha && cobro.falta > 0 && (
          <p className="dx-nota" role="status">Quedan {dinero(pesos(cobro.falta))} por cobrar en la cuenta del cliente.</p>
        )}
        {aviso && <p className={enDuda ? 'vta-aviso' : 'dx-nota'} role={enDuda ? 'alert' : 'status'}>{aviso}</p>}
        <Boton type="submit" variante="principal" cargando={ocupado} disabled={!listo}>{boton}</Boton>
      </div>
    </form>
  );
}
