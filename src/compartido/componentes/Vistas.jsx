/* Subvistas dentro de una pantalla. opciones: [{ valor, nombre }] */
export default function Vistas({ opciones, valor, onCambiar, etiqueta }) {
  return (
    <div className="dx-vistas" role="group" aria-label={etiqueta}>
      {opciones.map((opcion) => (
        <button
          key={opcion.valor}
          type="button"
          className="dx-vista"
          aria-pressed={opcion.valor === valor}
          onClick={() => onCambiar(opcion.valor)}
        >
          {opcion.nombre}
        </button>
      ))}
    </div>
  );
}
