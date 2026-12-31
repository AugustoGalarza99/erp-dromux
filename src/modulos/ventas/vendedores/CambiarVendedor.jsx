import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';
import { fixSaleCommission } from './comisiones';

/* Asigna o cambia quién cobra la comisión de una venta. Se usa en la venta y en el listado de ventas sin vendedor. */
export default function CambiarVendedor({ venta, actual, personas, onCerrar }) {
  const { activeCompanyId } = useAuth();
  const client = useQueryClient();
  const [vendedor, setVendedor] = useState(actual ?? '');
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await fixSaleCommission(activeCompanyId, venta.id, vendedor, motivo);
      await client.invalidateQueries();
      notifySuccess('Comisión corregida');
      onCerrar();
    } catch (error) {
      notifyError(error);
      setOcupado(false);
    }
  }

  return (
    <Dialogo abierto titulo={`Vendedor de la venta Nº ${venta.number}`} ocupado={ocupado} onCerrar={onCerrar}
      descripcion="Usa el porcentaje que regía el día de la venta. Si ya se había liquidado a otra persona, se le descuenta."
      pie={(
        <>
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" form="cambiar-vendedor" variante="principal" cargando={ocupado}>Guardar</Boton>
        </>
      )}>
      <form id="cambiar-vendedor" onSubmit={enviar} className="dx-bloque">
        <Campo etiqueta="Vendedor" como="select" value={vendedor} onChange={(e) => setVendedor(e.target.value)}>
          <option value="">Sin vendedor</option>
          {personas.filter((p) => p.vende).map((p) => <option key={p.persona_id} value={p.persona_id}>{p.nombre}</option>)}
        </Campo>
        <Campo etiqueta="Motivo" required minLength={5} maxLength={300} value={motivo}
          onChange={(e) => setMotivo(e.target.value)} />
      </form>
    </Dialogo>
  );
}
