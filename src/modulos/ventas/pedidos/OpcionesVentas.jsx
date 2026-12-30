import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { friendlyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { saveSalesOptions } from './pedidos';

/* Cómo trabaja esta empresa al tomar pedidos. Solo un administrador. */
export default function OpcionesVentas({ opciones, onCerrar, onGuardado }) {
  const { activeCompanyId } = useAuth();
  const [form, setForm] = useState({
    reserva_stock: opciones.reserva_stock,
    permite_fuera_de_lista: opciones.permite_fuera_de_lista,
    marca_requiere_autorizacion: opciones.marca_requiere_autorizacion,
    iva_sin_marca: opciones.iva_sin_marca,
    plazo_dias: String(opciones.plazo_dias),
    anticipo_porcentaje: String(Number(opciones.anticipo_porcentaje)),
  });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const casillas = [
    opciones.usa_stock && ['reserva_stock', 'Apartar la mercadería de cada pedido confirmado'],
    ['permite_fuera_de_lista', 'Permitir agregar productos que no están en la lista elegida'],
    opciones.usa_marca && ['marca_requiere_autorizacion', 'Pedir autorización para vender como Presupuesto (sin factura)'],
    // Con Facturación lo decide la marca de cada venta y la condición de IVA de la empresa.
    !opciones.usa_marca && ['iva_sin_marca', 'Sumar el IVA al total que paga el cliente'],
  ].filter(Boolean);

  async function guardar(evento) {
    evento.preventDefault();
    setOcupado(true);
    setError('');
    try {
      await saveSalesOptions(activeCompanyId, {
        ...form, plazo_dias: Number(form.plazo_dias), anticipo_porcentaje: Number(form.anticipo_porcentaje),
      });
      notifySuccess('Opciones guardadas');
      await onGuardado();
      onCerrar();
    } catch (fallo) {
      setError(friendlyError(fallo));
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto
      ocupado={ocupado}
      titulo="Opciones de pedidos"
      descripcion="Valen para toda la empresa. Cada cliente puede tener su propio plazo y anticipo."
      onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" form="opciones-ventas" variante="principal" cargando={ocupado}>Guardar</Boton>
        </>
      )}
    >
      <form id="opciones-ventas" className="dx-bloque" onSubmit={guardar}>
        {casillas.map(([clave, texto]) => (
          <label key={clave} className="dx-casilla">
            <input type="checkbox" checked={Boolean(form[clave])}
              onChange={(e) => setForm({ ...form, [clave]: e.target.checked })} />
            {texto}
          </label>
        ))}
        <div className="dx-pares">
          <Campo etiqueta="Plazo habitual (días)" type="number" min={0} max={730} step={1} required value={form.plazo_dias}
            onChange={(e) => setForm({ ...form, plazo_dias: e.target.value })} />
          <Campo etiqueta="Anticipo habitual (%)" type="number" min={0} max={100} step="0.01" required value={form.anticipo_porcentaje}
            onChange={(e) => setForm({ ...form, anticipo_porcentaje: e.target.value })} />
        </div>
        {error && <p role="alert" className="dx-error">{error}</p>}
      </form>
    </Dialogo>
  );
}
