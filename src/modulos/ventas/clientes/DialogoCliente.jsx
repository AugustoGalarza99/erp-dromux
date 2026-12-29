import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { saveCustomer } from '../compartido/sales';

const empty = { name: '', tax_id: '', email: '', phone: '', address: '', notes: '' };

/* Alta o edición de un cliente. Se monta al abrirlo. customer: null para uno nuevo. */
export default function DialogoCliente({ customer, onCerrar, onGuardado }) {
  const { activeCompanyId, can } = useAuth();
  const [form, setForm] = useState(() => (customer ? {
    name: customer.name, tax_id: customer.tax_id, email: customer.email,
    phone: customer.phone, address: customer.address, notes: customer.notes,
  } : empty));
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await saveCustomer(activeCompanyId, customer?.id, form);
      notifySuccess(customer ? 'Cliente actualizado' : 'Cliente creado', form.name.trim());
      await onGuardado(saved?.id);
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
      titulo={customer ? 'Editar cliente' : 'Nuevo cliente'}
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={busy} onClick={onCerrar}>Cancelar</Boton>
          <Boton type="submit" form="cliente" variante="principal" cargando={busy}
            disabled={!can('ventas_clientes', customer ? 'editar' : 'crear')}>
            {customer ? 'Guardar cambios' : 'Crear cliente'}
          </Boton>
        </>
      )}
    >
      <form id="cliente" onSubmit={submit}>
        <label>Nombre o razón social
          <input required minLength={2} maxLength={160} value={form.name} onChange={set('name')} />
        </label>
        <div className="dx-pares">
          <label>CUIT / documento<input maxLength={30} value={form.tax_id} onChange={set('tax_id')} /></label>
          <label>Teléfono<input maxLength={40} value={form.phone} onChange={set('phone')} /></label>
        </div>
        <label>Correo electrónico<input type="email" maxLength={160} value={form.email} onChange={set('email')} /></label>
        <label>Dirección<input maxLength={240} value={form.address} onChange={set('address')} /></label>
        <label>Notas<textarea maxLength={500} value={form.notes} onChange={set('notes')} /></label>
      </form>
    </Dialogo>
  );
}
