import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

/* Hueco de la cabecera común donde cada pantalla pone sus botones. Lo crea AdminLayout. */
export const ContextoAcciones = createContext(null);

/* La clase del módulo conserva los estilos anteriores de cada botón hasta que se rediseñe. */
export default function Acciones({ className = '', children }) {
  const hueco = useContext(ContextoAcciones);
  if (!hueco || !children) return null;
  return createPortal(<div className={`dx-acciones-marco ${className}`}>{children}</div>, hueco);
}
