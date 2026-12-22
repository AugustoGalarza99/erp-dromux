import { CircleAlert } from 'lucide-react';
import Boton from './Boton';

/* Qué pasó y cómo seguir. */
export default function AvisoError({ titulo, texto, onReintentar }) {
  return (
    <div className="dx-aviso-error" role="alert">
      <div>
        <CircleAlert size={20} aria-hidden="true" />
        <span>
          <strong>{titulo}</strong>
          {texto && <><br />{texto}</>}
        </span>
      </div>
      {onReintentar && <Boton onClick={onReintentar}>Reintentar</Boton>}
    </div>
  );
}
