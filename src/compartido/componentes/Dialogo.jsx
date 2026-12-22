import { useEffect, useId, useRef } from 'react';
import Boton from './Boton';
import Pasos from './Pasos';

/*
 * <dialog> nativo: encierra el foco, cierra con Escape y devuelve el foco al cerrar.
 * ocupado: mientras guarda no se cierra. ancho: para tablas. pasos + paso: diálogo por pasos.
 */
export default function Dialogo({
  abierto, titulo, descripcion, onCerrar, ocupado = false, ancho = false, pasos, paso = 0,
  pie, className = '', children,
}) {
  const dialogo = useRef(null);
  const id = useId();

  useEffect(() => {
    const elemento = dialogo.current;
    if (abierto && !elemento.open) elemento.showModal();
    if (!abierto && elemento.open) elemento.close();
  }, [abierto]);

  // Al cambiar de paso se vuelve arriba: el paso nuevo se lee desde el principio.
  useEffect(() => {
    if (dialogo.current) dialogo.current.scrollTop = 0;
  }, [paso]);

  return (
    <dialog
      ref={dialogo}
      className={`dx dx-dialogo ${ancho ? 'ancho' : ''} ${className}`}
      aria-labelledby={id}
      aria-busy={ocupado || undefined}
      onCancel={(evento) => {
        evento.preventDefault();
        if (!ocupado) onCerrar();
      }}
    >
      <div className="dx-dialogo-cabeza">
        <h2 id={id}>{titulo}</h2>
        <Boton variante="texto" onClick={onCerrar} disabled={ocupado}>Cerrar</Boton>
      </div>
      {pasos && <Pasos pasos={pasos} actual={paso} />}
      <div className="dx-dialogo-cuerpo">
        {descripcion && <p className="dx-nota">{descripcion}</p>}
        {abierto && children}
      </div>
      {pie && <div className="dx-dialogo-pie">{pie}</div>}
    </dialog>
  );
}
