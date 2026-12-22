import { Link } from 'react-router-dom';

/* Renglón de una lista. Con `a` es un enlace; con onClick, un botón; sin ninguno, solo informa. */
export default function Fila({
  icono, nivel = '', titulo, detalle, accion, fin, a, onClick, seleccionada, disabled,
}) {
  let Elemento = 'div';
  let propiedades = {};
  if (a) {
    Elemento = Link;
    propiedades = { to: a };
  } else if (onClick) {
    Elemento = 'button';
    propiedades = { type: 'button', onClick, disabled, 'aria-pressed': seleccionada };
  }

  return (
    <Elemento className="dx-fila" {...propiedades}>
      {icono && <span className={`dx-fila-icono ${nivel}`} aria-hidden="true">{icono}</span>}
      <span className="dx-fila-texto">
        <strong>{titulo}</strong>
        {detalle && <small>{detalle}</small>}
      </span>
      {accion && <span className="dx-fila-accion">{accion}</span>}
      {fin}
    </Elemento>
  );
}
