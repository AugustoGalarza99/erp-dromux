import { useLayoutEffect, useRef, useState } from 'react';

/* Pestañas con marca deslizante. opciones: [{ valor, nombre, deshabilitada }] */
export default function Pestanas({ opciones, valor, onCambiar, etiqueta }) {
  const contenedor = useRef(null);
  const [marca, setMarca] = useState(null);

  useLayoutEffect(() => {
    const medir = () => {
      const activa = contenedor.current?.querySelector('[aria-selected="true"]');
      if (!activa) {
        setMarca(null);
        return;
      }
      setMarca({ width: activa.offsetWidth, transform: `translateX(${activa.offsetLeft}px)` });
      activa.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    medir();
    // Las letras y el ancho de la ventana cambian el tamaño de cada pestaña.
    const observador = new ResizeObserver(medir);
    observador.observe(contenedor.current);
    document.fonts?.ready.then(() => contenedor.current && medir());
    return () => observador.disconnect();
  }, [valor, opciones]);

  const alPulsar = (evento) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1 }[evento.key];
    if (!paso) return;
    evento.preventDefault();
    const disponibles = opciones.filter((opcion) => !opcion.deshabilitada);
    const actual = disponibles.findIndex((opcion) => opcion.valor === valor);
    const siguiente = disponibles[(actual + paso + disponibles.length) % disponibles.length];
    onCambiar(siguiente.valor);
    contenedor.current
      .querySelectorAll('[role="tab"]')[opciones.indexOf(siguiente)]
      .focus();
  };

  return (
    <div
      ref={contenedor}
      className="dx-pestanas dx-vidrio"
      role="tablist"
      aria-label={etiqueta}
      onKeyDown={alPulsar}
    >
      {marca && <span className="dx-pestana-marca" style={marca} aria-hidden="true" />}
      {opciones.map((opcion) => (
        <button
          key={opcion.valor}
          type="button"
          role="tab"
          className="dx-pestana"
          aria-selected={opcion.valor === valor}
          tabIndex={opcion.valor === valor ? 0 : -1}
          disabled={opcion.deshabilitada}
          onClick={() => onCambiar(opcion.valor)}
        >
          {opcion.nombre}
        </button>
      ))}
    </div>
  );
}
