import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import Boton from './Boton';

/*
 * «Más acciones»: el resto de lo que se puede hacer. grupos: [[{ nombre, icono, onClick, a,
 * apagada: "motivo", destructiva }]]. Una opción apagada se ve y dice por qué.
 * Teclado: flechas, Inicio, Fin y Escape.
 */
export default function MasAcciones({ grupos, etiqueta = 'Más acciones' }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef(null);
  const id = useId();
  const visibles = grupos.map((grupo) => grupo.filter(Boolean)).filter((grupo) => grupo.length);

  const opciones = () => [...(caja.current?.querySelectorAll('[role="menuitem"]') ?? [])];
  const volverAlBoton = () => caja.current?.querySelector('button')?.focus();

  useEffect(() => {
    if (!abierto) return undefined;
    opciones()[0]?.focus();
    const afuera = (evento) => {
      if (!caja.current?.contains(evento.target)) setAbierto(false);
    };
    document.addEventListener('pointerdown', afuera);
    return () => document.removeEventListener('pointerdown', afuera);
  }, [abierto]);

  if (!visibles.length) return null;

  function tecla(evento) {
    if (!abierto) return;
    if (evento.key === 'Escape') {
      evento.preventDefault();
      evento.stopPropagation();
      setAbierto(false);
      volverAlBoton();
      return;
    }
    if (evento.key === 'Tab') {
      setAbierto(false);
      return;
    }
    const lista = opciones();
    const actual = lista.indexOf(document.activeElement);
    const destino = {
      ArrowDown: (actual + 1) % lista.length,
      ArrowUp: (actual - 1 + lista.length) % lista.length,
      Home: 0,
      End: lista.length - 1,
    }[evento.key];
    if (destino === undefined) return;
    evento.preventDefault();
    lista[destino]?.focus();
  }

  function elegir(opcion) {
    if (opcion.apagada) return;
    setAbierto(false);
    volverAlBoton();
    opcion.onClick?.();
  }

  return (
    <div className="dx-mas" ref={caja} onKeyDown={tecla}>
      <Boton
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={abierto ? id : undefined}
        onClick={() => setAbierto((valor) => !valor)}
      >
        {etiqueta}
        <ChevronDown size={16} aria-hidden="true" />
      </Boton>
      {abierto && (
        <div className="dx-opciones" role="menu" id={id} aria-label={etiqueta}>
          {visibles.map((grupo, posicion) => (
            <div className="dx-opciones-grupo" role="group" key={posicion}>
              {grupo.map((opcion) => {
                const contenido = (
                  <>
                    {opcion.icono}
                    <span>
                      {opcion.nombre}
                      {opcion.apagada && <small>{opcion.apagada}</small>}
                    </span>
                  </>
                );
                const clase = `dx-opciones-item ${opcion.destructiva ? 'destructiva' : ''}`;
                return opcion.a ? (
                  <Link key={opcion.nombre} role="menuitem" className={clase} to={opcion.a}
                    onClick={() => setAbierto(false)}>
                    {contenido}
                  </Link>
                ) : (
                  <button key={opcion.nombre} type="button" role="menuitem" className={clase}
                    aria-disabled={opcion.apagada ? true : undefined} onClick={() => elegir(opcion)}>
                    {contenido}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
