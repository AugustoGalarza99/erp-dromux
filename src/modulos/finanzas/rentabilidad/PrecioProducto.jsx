import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { saveSalePrice } from '../../ventas/compartido/sales';

/* Precio editable en la fila del producto. */
export default function PrecioProducto({ row, companyId, onSaved }) {
  const [price, setPrice] = useState(row.price == null ? '' : String(row.price));
  const [saving, setSaving] = useState(false);

  async function save(event) {
    event.preventDefault();
    const amount = Number(price);
    if (!/^\d+(?:\.\d{1,2})?$/.test(price.trim()) ||
        !Number.isFinite(amount) || amount >= 10000000000000000) {
      notifyError(new Error('Ingresá un precio válido con hasta dos decimales.'));
      return;
    }
    setSaving(true);
    try {
      await saveSalePrice(companyId, row.item_id, amount);
      await onSaved();
      notifySuccess('Precio actualizado', 'Ya aparece en la lista de ventas.');
    } catch (error) {
      notifyError(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="fin-precio" onSubmit={save}>
      <input
        aria-label={`Precio de ${row.name} en pesos`}
        type="number"
        min="0"
        step="0.01"
        value={price}
        onChange={(event) => setPrice(event.target.value)}
      />
      <Boton type="submit" cargando={saving}>Guardar</Boton>
    </form>
  );
}
