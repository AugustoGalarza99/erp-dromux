import { useState } from 'react';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Dialogo from '../../../compartido/componentes/Dialogo';
import { notifyError, notifySuccess } from '../../../compartido/utilidades/notifications';

/* Confirmar algo que queda registrado con su motivo. Se monta solo cuando se usa. */
export default function DialogoMotivo({ titulo, descripcion, confirmar, listo, onConfirmar, onCerrar }) {
  const [motivo, setMotivo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    try {
      await onConfirmar(motivo);
      notifySuccess(listo);
      onCerrar();
    } catch (error) {
      notifyError(error);
      setOcupado(false);
    }
  }

  return (
    <Dialogo abierto titulo={titulo} descripcion={descripcion} ocupado={ocupado} onCerrar={onCerrar}
      pie={(
        <>
          <Boton disabled={ocupado} onClick={onCerrar}>Volver</Boton>
          <Boton type="submit" form="motivo-comision" variante="destructivo" cargando={ocupado}>{confirmar}</Boton>
        </>
      )}>
      <form id="motivo-comision" onSubmit={enviar}>
        <Campo etiqueta="Motivo" required minLength={5} maxLength={300} value={motivo}
          onChange={(e) => setMotivo(e.target.value)} />
      </form>
    </Dialogo>
  );
}
