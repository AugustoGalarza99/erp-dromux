import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { deleteCustomerType, saveCustomerType } from './clientes';

const NUEVO = { id: null, nombre: '', lista_id: '', activo: true };

/* Grupos de clientes de la empresa. Sirven para ordenar y proponer una lista; no son obligatorios. */
export default function DialogoTipos({ tipos, listas, onCambiado, onCerrar }) {
  const { activeCompanyId } = useAuth();
  const [form, setForm] = useState(NUEVO);
  const [busy, setBusy] = useState(false);
  const set = (campo) => (event) => setForm((actual) => ({ ...actual, [campo]: event.target.value }));

  async function ejecutar(accion, mensaje) {
    setBusy(true);
    try {
      await accion();
      await onCambiado();
      setForm(NUEVO);
      notifySuccess(mensaje);
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    ejecutar(() => saveCustomerType(activeCompanyId, form), form.id ? 'Tipo actualizado' : 'Tipo creado');
  }

  return (
    <Dialogo abierto ocupado={busy} titulo="Tipos de cliente" onCerrar={onCerrar}
      descripcion="Agrupan clientes y pueden proponer una lista de precios. No son obligatorios.">
      <ul className="dx-renglones holgados">
        {tipos.map((tipo) => (
          <li key={tipo.id} className="vta-linea">
            <div>
              {tipo.nombre}
              <span className="dx-sub">
                {listas.find((lista) => lista.id === tipo.lista_id)?.name ?? 'Sin lista propuesta'}
                {!tipo.activo && ' · desactivado'}
              </span>
            </div>
            <Boton variante="texto" disabled={busy}
              onClick={() => setForm({ id: tipo.id, nombre: tipo.nombre, lista_id: tipo.lista_id ?? '', activo: tipo.activo })}>
              Editar
            </Boton>
            <Boton variante="texto" disabled={busy}
              onClick={() => ejecutar(() => deleteCustomerType(activeCompanyId, tipo.id), 'Tipo eliminado')}>
              Eliminar
            </Boton>
          </li>
        ))}
      </ul>
      <form onSubmit={submit}>
        <label>{form.id ? 'Nombre' : 'Nuevo tipo'}
          <input required minLength={2} maxLength={80} value={form.nombre} onChange={set('nombre')} />
        </label>
        <label>Lista que propone
          <select value={form.lista_id} onChange={set('lista_id')}>
            <option value="">Ninguna</option>
            {listas.filter((lista) => !lista.archived || lista.id === form.lista_id)
              .map((lista) => <option key={lista.id} value={lista.id}>{lista.name}</option>)}
          </select>
        </label>
        {form.id && (
          <label className="dx-casilla">
            <input type="checkbox" checked={form.activo}
              onChange={(event) => setForm((actual) => ({ ...actual, activo: event.target.checked }))} />
            Se puede elegir en clientes
          </label>
        )}
        <div className="dx-grupo">
          <Boton type="submit" variante="principal" cargando={busy}>{form.id ? 'Guardar' : 'Agregar tipo'}</Boton>
          {form.id && <Boton disabled={busy} onClick={() => setForm(NUEVO)}>Cancelar</Boton>}
        </div>
      </form>
    </Dialogo>
  );
}
