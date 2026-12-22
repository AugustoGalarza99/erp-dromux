import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';

/*
 * Pestañas de un módulo: enlaces a sus pantallas con una marca que se desliza hasta la activa.
 * Queda montada al cambiar de pantalla dentro del mismo módulo, por eso la marca puede moverse.
 */
export default function PestanasModulo({ etiqueta, pantallas, actual }) {
  const contenedor = useRef(null);
  const [marca, setMarca] = useState(null);
  const claves = pantallas.map((pantalla) => pantalla.ruta).join();

  useLayoutEffect(() => {
    const medir = () => {
      const activa = contenedor.current?.querySelector('[aria-current="page"]');
      if (!activa) {
        setMarca(null);
        return;
      }
      setMarca({ width: activa.offsetWidth, transform: `translateX(${activa.offsetLeft}px)` });
      // Solo se desplaza la tira de pestañas, nunca la página.
      const tira = contenedor.current;
      const desde = activa.offsetLeft - 8;
      const hasta = activa.offsetLeft + activa.offsetWidth + 8;
      if (desde < tira.scrollLeft) tira.scrollLeft = desde;
      else if (hasta > tira.scrollLeft + tira.clientWidth) tira.scrollLeft = hasta - tira.clientWidth;
    };
    medir();
    // Las letras y el ancho de la ventana cambian el tamaño de cada pestaña.
    const observador = new ResizeObserver(medir);
    observador.observe(contenedor.current);
    document.fonts?.ready.then(() => contenedor.current && medir());
    return () => observador.disconnect();
  }, [actual, claves]);

  return (
    <nav ref={contenedor} className="dx-pestanas-modulo" aria-label={etiqueta}>
      {marca && <span className="dx-pestanas-marca" style={marca} aria-hidden="true" />}
      {pantallas.map((pantalla) => (
        <Link
          key={pantalla.ruta}
          to={pantalla.ruta}
          aria-current={pantalla.ruta === actual ? 'page' : undefined}
        >
          {pantalla.nombre}
          {pantalla.bloqueada && <Lock size={13} aria-label="Acceso restringido" />}
        </Link>
      ))}
    </nav>
  );
}
