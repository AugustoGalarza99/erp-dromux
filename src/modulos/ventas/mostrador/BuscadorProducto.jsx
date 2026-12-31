import { forwardRef, useState } from 'react';
import { Plus, ScanBarcode } from 'lucide-react';
import { buscarProductos, porCodigo } from './calculoMostrador';

/*
 * Un solo campo para escribir o leer con el lector de código de barras. El lector escribe el código y
 * manda Enter: si coincide exacto, se agrega; si no, se elige de la lista con las flechas.
 */
const BuscadorProducto = forwardRef(function BuscadorProducto({ productos, disabled, onElegir, onSinCargar }, campo) {
  const [texto, setTexto] = useState('');
  const [marcado, setMarcado] = useState(0);
  const encontrados = buscarProductos(productos, texto);

  function elegir(producto) {
    onElegir(producto);
    setTexto('');
    setMarcado(0);
  }

  function tecla(evento) {
    if (evento.key === 'Enter') {
      evento.preventDefault();
      const elegido = porCodigo(productos, texto) ?? encontrados[marcado];
      if (elegido) elegir(elegido);
    } else if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
      evento.preventDefault();
      const paso = evento.key === 'ArrowDown' ? 1 : -1;
      setMarcado((actual) => Math.max(0, Math.min(encontrados.length - 1, actual + paso)));
    } else if (evento.key === 'Escape') setTexto('');
  }

  return (
    <div className="dx-bloque">
      <label className="dx-buscar">
        <ScanBarcode size={18} aria-hidden="true" />
        <span className="dx-solo-lector">Buscar producto o leer código de barras</span>
        <input ref={campo} type="search" autoFocus autoComplete="off" disabled={disabled}
          placeholder="Nombre, código o código de barras" value={texto}
          role="combobox" aria-expanded={encontrados.length > 0} aria-controls="mostrador-resultados"
          aria-activedescendant={encontrados.length ? `mostrador-r${marcado}` : undefined}
          onChange={(evento) => { setTexto(evento.target.value); setMarcado(0); }} onKeyDown={tecla} />
      </label>
      {encontrados.length > 0 && (
        <ul className="vta-resultados" id="mostrador-resultados" role="listbox" aria-label="Productos encontrados">
          {encontrados.map((p, i) => (
            <li key={p.id} id={`mostrador-r${i}`} role="option" aria-selected={i === marcado}>
              <button type="button" tabIndex={-1} className="dx-fila" aria-pressed={i === marcado} onClick={() => elegir(p)}>
                <span className="dx-fila-texto"><strong>{p.name}</strong><small>{p.code} · {p.units?.symbol}</small></span>
                <Plus size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {texto.trim() && !encontrados.length && (
        <p className="dx-nota" role="status">
          No hay ningún producto con «{texto.trim()}».{' '}
          {onSinCargar && (
            <button type="button" className="dx-boton texto" onClick={() => { onSinCargar(texto.trim()); setTexto(''); }}>
              Venderlo sin cargar
            </button>
          )}
        </p>
      )}
    </div>
  );
});

export default BuscadorProducto;
