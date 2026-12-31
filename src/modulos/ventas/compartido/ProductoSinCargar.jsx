import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import { centavos } from '../cobranzas/calculoCobranza';

const ALICUOTAS = [21, 10.5, 27, 5, 2.5, 0];
const CANTIDAD = /^\d{1,12}(\.\d{1,6})?$/;
const vacio = (nombre, iva = '21') => ({ nombre, cantidad: '1', unidad: '', precio: '', iva });

/*
 * Escribir un producto que no está cargado. Devuelve { cantidad, suelto } listo para enviar.
 * No es un <form>: se usa adentro de otros formularios.
 */
export default function ProductoSinCargar({ nombre = '', onAgregar, onCerrar }) {
  const [form, setForm] = useState(() => vacio(nombre));
  const poner = (clave) => (evento) => setForm({ ...form, [clave]: evento.target.value });
  const precio = centavos(form.precio);
  const listo = form.nombre.trim().length >= 3 && precio > 0 && precio < 1e14
    && CANTIDAD.test(form.cantidad) && Number(form.cantidad) > 0;

  function agregar() {
    if (!listo) return;
    onAgregar({
      quantity: form.cantidad,
      suelto: {
        descripcion: form.nombre.trim(), unidad: form.unidad.trim() || 'un',
        precio: precio / 100, impuesto_porcentaje: Number(form.iva),
      },
    });
    setForm(vacio('', form.iva));
  }

  return (
    <div className="vta-suelto" role="group" aria-label="Producto sin cargar" onKeyDown={(evento) => {
      if (evento.key !== 'Enter' || evento.target.tagName === 'BUTTON') return;
      evento.preventDefault();
      agregar();
    }}>
      <Campo etiqueta="Nombre del producto" autoFocus maxLength={160} value={form.nombre} onChange={poner('nombre')} />
      <div className="vta-suelto-datos">
        <Campo etiqueta="Cantidad" type="number" min="0" step="any" value={form.cantidad} onChange={poner('cantidad')} />
        <Campo etiqueta="Unidad" maxLength={20} placeholder="un" value={form.unidad} onChange={poner('unidad')} />
        <Campo etiqueta="Precio sin IVA" type="number" min="0.01" step="0.01" value={form.precio} onChange={poner('precio')} />
        <Campo etiqueta="IVA" como="select" value={form.iva} onChange={poner('iva')}>
          {ALICUOTAS.map((a) => <option key={a} value={a}>{a.toLocaleString('es-AR')} %</option>)}
        </Campo>
      </div>
      <p className="dx-nota">No descuenta stock y en la rentabilidad figura sin costo.</p>
      <div className="dx-grupo">
        <Boton variante="principal" disabled={!listo} onClick={agregar}>Agregar</Boton>
        <Boton onClick={onCerrar}>Cancelar</Boton>
      </div>
    </div>
  );
}
