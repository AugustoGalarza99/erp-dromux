import { Search } from 'lucide-react';

/* Buscador y filtros rápidos. opciones: [{ valor, nombre, cantidad }] */
export default function Filtros({ texto, onBuscar, etiqueta = 'Buscar', opciones = [], valor, onFiltrar }) {
  return (
    <div className="dx-filtros">
      {onBuscar && (
        <label className="dx-buscar">
          <Search size={17} aria-hidden="true" />
          <span className="dx-solo-lector">{etiqueta}</span>
          <input type="search" value={texto} placeholder={etiqueta} onChange={(e) => onBuscar(e.target.value)} />
        </label>
      )}
      {opciones.map((opcion) => (
        <button
          key={opcion.valor}
          type="button"
          className="dx-filtro"
          aria-pressed={opcion.valor === valor}
          onClick={() => onFiltrar(opcion.valor)}
        >
          {opcion.nombre}
          {opcion.cantidad !== undefined && ` (${opcion.cantidad})`}
        </button>
      ))}
    </div>
  );
}
