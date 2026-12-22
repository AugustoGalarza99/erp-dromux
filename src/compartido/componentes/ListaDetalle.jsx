import { ArrowLeft } from 'lucide-react';
import Boton from './Boton';

/*
 * Lista a la izquierda y un detalle a la derecha. En celular se ve una u otra: abierto indica
 * que se eligió un registro y onVolver regresa a la lista.
 */
export default function ListaDetalle({ lista, detalle, etiqueta, abierto, onVolver }) {
  const clase = onVolver ? (abierto ? 'solo-detalle' : 'solo-lista') : '';
  return (
    <div className={`dx-trabajo ${clase}`}>
      <section className="dx-tarjeta dx-lista" aria-label={etiqueta}>{lista}</section>
      <section className="dx-tarjeta dx-detalle" aria-live="polite">
        {onVolver && (
          <div className="dx-volver">
            <Boton variante="texto" onClick={onVolver}>
              <ArrowLeft size={16} aria-hidden="true" /> Volver a la lista
            </Boton>
          </div>
        )}
        {detalle}
      </section>
    </div>
  );
}
