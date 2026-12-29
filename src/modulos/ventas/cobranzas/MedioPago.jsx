import { Trash2 } from 'lucide-react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import { MEDIO_PAGO_ETIQUETA } from '../../../compartido/valores';
import { centavos } from './calculoCobranza';

/* Un cheque o un pago a un tercero no entra en una caja al recibirlo. */
export const pideCuenta = (medio, eligeCuenta) => eligeCuenta && !['cheque', 'pago_a_tercero'].includes(medio.medio);

export const cuentasPara = (medio, cuentas) => cuentas.filter((c) => medio.medio !== 'efectivo' || c.kind === 'caja');

export const nuevoMedio = (importe = '') => ({
  clave: crypto.randomUUID(), importe, medio: 'transferencia', cuentaId: '', referencia: '', proveedorId: '',
  cheque: { banco: '', numero: '', librador: '', librador_identificacion: '', fecha_emision: '', fecha_cobro: '', electronico: false },
});

export function medioCompleto(medio, eligeCuenta) {
  if (!(centavos(medio.importe) > 0)) return false;
  if (pideCuenta(medio, eligeCuenta) && !medio.cuentaId) return false;
  if (medio.medio === 'pago_a_tercero' && medio.referencia.trim().length < 3) return false;
  if (medio.medio === 'cheque') {
    return medio.cheque.banco.trim().length >= 2 && medio.cheque.numero.trim() !== '' && medio.cheque.fecha_cobro !== '';
  }
  return true;
}

export const medioParaGuardar = (medio, eligeCuenta) => ({
  medio_pago: medio.medio,
  importe: centavos(medio.importe) / 100,
  referencia: medio.referencia.trim(),
  cuenta_id: pideCuenta(medio, eligeCuenta) ? medio.cuentaId : null,
  proveedor_id: medio.medio === 'pago_a_tercero' ? medio.proveedorId || null : null,
  cheque: medio.medio === 'cheque' ? medio.cheque : null,
});

export default function MedioPago({ medio, numero, cuentas, proveedores, eligeCuenta, onCambiar, onQuitar }) {
  const set = (campo) => (event) => {
    const valor = event.target.value;
    // Al cambiar de medio la cuenta elegida puede dejar de servir.
    onCambiar(campo === 'medio' ? { ...medio, medio: valor, cuentaId: '' } : { ...medio, [campo]: valor });
  };
  const cheque = (campo) => (event) => onCambiar({
    ...medio,
    cheque: { ...medio.cheque, [campo]: campo === 'electronico' ? event.target.checked : event.target.value },
  });

  return (
    <fieldset className="vta-grupo">
      <legend>Medio de pago {numero}</legend>
      <div className="dx-pares">
        <Campo etiqueta="Importe" type="number" min="0.01" step="0.01" required value={medio.importe} onChange={set('importe')} />
        <Campo etiqueta="Cómo paga" como="select" value={medio.medio} onChange={set('medio')}>
          {Object.entries(MEDIO_PAGO_ETIQUETA).map(([clave, nombre]) => <option key={clave} value={clave}>{nombre}</option>)}
        </Campo>
      </div>
      {pideCuenta(medio, eligeCuenta) && (
        <Campo etiqueta="Cuenta que recibe la plata" como="select" required value={medio.cuentaId} onChange={set('cuentaId')}
          ayuda={cuentasPara(medio, cuentas).length ? undefined : 'Creá primero una cuenta compatible en Caja y bancos.'}>
          <option value="">Elegí una cuenta</option>
          {cuentasPara(medio, cuentas).map((c) => <option key={c.account_id} value={c.account_id}>{c.name}</option>)}
        </Campo>
      )}
      {medio.medio === 'cheque' && (
        <>
          <div className="dx-pares">
            <Campo etiqueta="Banco" required maxLength={80} value={medio.cheque.banco} onChange={cheque('banco')} />
            <Campo etiqueta="Número de cheque" required maxLength={40} value={medio.cheque.numero} onChange={cheque('numero')} />
          </div>
          <div className="dx-pares">
            <Campo etiqueta="Fecha de emisión (opcional)" type="date" value={medio.cheque.fecha_emision} onChange={cheque('fecha_emision')} />
            <Campo etiqueta="Fecha de cobro" type="date" required value={medio.cheque.fecha_cobro} onChange={cheque('fecha_cobro')} />
          </div>
          <div className="dx-pares">
            <Campo etiqueta="Quién lo firma (opcional)" maxLength={160} value={medio.cheque.librador} onChange={cheque('librador')} />
            <Campo etiqueta="CUIT de quien firma (opcional)" maxLength={30} value={medio.cheque.librador_identificacion}
              onChange={cheque('librador_identificacion')} />
          </div>
          <label className="vta-marcar">
            <input type="checkbox" checked={medio.cheque.electronico} onChange={cheque('electronico')} /> Es un cheque electrónico
          </label>
        </>
      )}
      {medio.medio === 'pago_a_tercero' && proveedores.length > 0 && (
        <Campo etiqueta="Proveedor al que le pagó (opcional)" como="select" value={medio.proveedorId} onChange={set('proveedorId')}>
          <option value="">Otro o sin elegir</option>
          {proveedores.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Campo>
      )}
      {medio.medio !== 'cheque' && (
        <Campo etiqueta={medio.medio === 'pago_a_tercero' ? 'A quién le pagó y con qué comprobante' : 'Referencia (opcional)'}
          required={medio.medio === 'pago_a_tercero'} maxLength={100} value={medio.referencia} onChange={set('referencia')} />
      )}
      {onQuitar && (
        <Boton variante="texto" onClick={onQuitar}><Trash2 size={16} aria-hidden="true" /> Quitar este medio</Boton>
      )}
    </fieldset>
  );
}
