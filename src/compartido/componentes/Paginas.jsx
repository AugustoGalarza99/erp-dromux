import { ChevronLeft, ChevronRight } from 'lucide-react';
import { contar } from '../utilidades/plural';
import Boton from './Boton';

/*
 * Pie de una lista paginada. pagina empieza en 0; nombre es el par [singular, plural].
 * Sirve para páginas del servidor y para las de usePagedList.
 */
export default function Paginas({ pagina, total, porPagina = 25, onCambiar, nombre = ['fila', 'filas'] }) {
  if (!total) return null;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const desde = Math.min(total, pagina * porPagina + 1);
  const hasta = Math.min(total, (pagina + 1) * porPagina);

  return (
    <nav className="dx-paginas" aria-label={`Páginas de ${nombre[1]}`}>
      <span aria-live="polite">
        {paginas > 1 ? `${desde}–${hasta} de ` : ''}{contar(total, ...nombre)}
      </span>
      {paginas > 1 && (
        <span className="dx-paginas-botones">
          <Boton aria-label="Página anterior" disabled={pagina === 0} onClick={() => onCambiar(pagina - 1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </Boton>
          <Boton aria-label="Página siguiente" disabled={pagina + 1 >= paginas} onClick={() => onCambiar(pagina + 1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </Boton>
        </span>
      )}
    </nav>
  );
}
