import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { createTreasuryAccount } from './treasury';

const nueva = { name: '', kind: 'banco', opening: '0' };

export default function NuevaCuenta({ abierto, onCerrar, onCreada }) {
  const { activeCompanyId } = useAuth();
  const [form, setForm] = useState(nueva);
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await createTreasuryAccount(activeCompanyId, form);
      await onCreada();
      setForm(nueva);
      notifySuccess('Cuenta creada');
      onCerrar();
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      ocupado={busy}
      titulo="Nueva cuenta"
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" form="nueva-cuenta" variante="principal" cargando={busy}>Crear cuenta</Boton>
        </>
      )}
    >
      <form id="nueva-cuenta" onSubmit={submit}>
        <label>Nombre<input required minLength={2} maxLength={100} value={form.name} onChange={set('name')} /></label>
        <label>Tipo
          <select value={form.kind} onChange={set('kind')}>
            <option value="banco">Banco</option>
            <option value="caja">Efectivo</option>
            <option value="otra">Otra cuenta</option>
          </select>
        </label>
        <label>Saldo inicial en pesos<input required type="number" step="0.01" value={form.opening} onChange={set('opening')} /></label>
      </form>
    </Dialogo>
  );
}
