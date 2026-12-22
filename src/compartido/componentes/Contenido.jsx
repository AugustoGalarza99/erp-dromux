import Acciones from './Acciones';

/* Contenido de una pantalla de módulo: acciones en la cabecera común y el fondo de las piezas. */
export default function Contenido({ acciones, className = '', children }) {
  return (
    <>
      <Acciones className="dx dx-pantalla-acciones">{acciones}</Acciones>
      <div className={`dx dx-resumen dx-entrar ${className}`}>{children}</div>
    </>
  );
}
