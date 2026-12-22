import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ChevronDown, Lock } from 'lucide-react';
import { useAuth } from '../contextos/AuthContext';
import { fueraDelPlan, modulos, permitida } from '../../aplicacion/mapa';

/* Margen mínimo entre el panel flotante y el borde de la ventana. */
const MARGEN = 16;
/* Tiempo para llegar con el mouse del ícono al panel sin que se cierre. */
const ESPERA_CIERRE = 140;

/*
 * Menú por módulo. El nombre abre su primera pantalla permitida; la flecha despliega las demás.
 * Angosto, las pantallas salen en un panel flotante al pasar, enfocar o tocar el ícono.
 * Un módulo sin ninguna pantalla permitida se muestra con candado (el servidor igual rechaza).
 */
export default function MenuPrincipal({ activo, ruta, angosto }) {
  const { can, role, planIncluye } = useAuth();
  const [abierto, setAbierto] = useState(activo);
  const [flotante, setFlotante] = useState(null);
  const menu = useRef(null);
  const espera = useRef(null);
  const puntero = useRef(null);

  // Al entrar en un módulo se despliega el suyo y se cierran los demás.
  useEffect(() => setAbierto(activo), [activo]);
  useEffect(() => setFlotante(null), [ruta, angosto]);
  useEffect(() => () => clearTimeout(espera.current), []);

  // El panel se alinea con su ícono, sin salirse de la ventana.
  const ubicar = () => {
    const panel = menu.current.querySelector('.dx-submenu-flotante');
    if (!panel) return;
    const marco = menu.current.closest('.dx-menu').getBoundingClientRect();
    const tope = window.innerHeight - panel.offsetHeight - MARGEN;
    const arriba = panel.parentElement.getBoundingClientRect().top;
    panel.style.top = `${Math.max(MARGEN, Math.min(arriba, tope)) - marco.top}px`;
  };
  useLayoutEffect(ubicar, [flotante]);

  // Tocar fuera del menú o presionar Escape cierra el panel.
  useEffect(() => {
    if (!flotante) return undefined;
    const alTocar = (event) => !menu.current.contains(event.target) && setFlotante(null);
    const alTeclear = (event) => {
      if (event.key !== 'Escape') return;
      // El foco vuelve al ícono: el panel donde estaba desaparece.
      const panel = menu.current.querySelector('.dx-submenu-flotante');
      if (panel?.contains(document.activeElement)) panel.parentElement.querySelector('.dx-menu-boton').focus();
      setFlotante(null);
    };
    window.addEventListener('pointerdown', alTocar);
    window.addEventListener('keydown', alTeclear);
    return () => {
      window.removeEventListener('pointerdown', alTocar);
      window.removeEventListener('keydown', alTeclear);
    };
  }, [flotante]);

  const mostrar = (id) => {
    clearTimeout(espera.current);
    setFlotante(id);
  };

  const eventosAngosto = (id) => ({
    onPointerEnter: (event) => event.pointerType === 'mouse' && mostrar(id),
    onPointerLeave: (event) => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(espera.current);
      espera.current = setTimeout(() => setFlotante(null), ESPERA_CIERRE);
    },
    onFocus: () => mostrar(id),
    onBlur: (event) => !event.currentTarget.contains(event.relatedTarget) && setFlotante(null),
  });

  return (
    <nav ref={menu} aria-label="Menú principal" onScroll={ubicar}>
      <ul>
        {modulos.map((modulo) => {
          const primera = modulo.pantallas.find((pantalla) => permitida(pantalla, { can, role }));
          const bloqueado = !primera;
          const motivo = fueraDelPlan(modulo.pantallas.flatMap((pantalla) => pantalla.recursos), planIncluye)
            ? 'No incluido en tu plan'
            : 'Acceso restringido';
          const Icono = modulo.icono;
          const actual = activo === modulo.id;
          // Las permitidas; la actual siempre, aunque se haya llegado sin permiso (igual que las pestañas).
          const pantallas = bloqueado ? [] : modulo.pantallas.filter(
            (pantalla) => permitida(pantalla, { can, role }) || pantalla.ruta === ruta,
          );
          const conSubmenu = pantallas.length > 1;
          const desplegado = conSubmenu && !angosto && abierto === modulo.id;
          const idSubmenu = `submenu-${modulo.id}`;

          const lista = conSubmenu && (
            <ul aria-label={`Pantallas de ${modulo.nombre}`}>
              {pantallas.map((pantalla) => (
                <li key={pantalla.ruta}>
                  <Link to={pantalla.ruta} aria-current={pantalla.ruta === ruta ? 'page' : undefined}>
                    <span>{pantalla.nombre}</span>
                    {!permitida(pantalla, { can, role }) && <Lock size={13} aria-label="Acceso restringido" />}
                  </Link>
                </li>
              ))}
            </ul>
          );

          return (
            <li key={modulo.id} data-modulo={modulo.id} {...(angosto ? eventosAngosto(modulo.id) : {})}>
              <div className={`dx-menu-fila ${actual ? 'actual' : ''} ${bloqueado ? 'bloqueado' : ''}`}>
                <NavLink
                  to={(primera ?? modulo.pantallas[0]).ruta}
                  end
                  className="dx-menu-boton"
                  aria-current={actual ? 'true' : undefined}
                  title={bloqueado && !angosto ? motivo : undefined}
                  onPointerDown={(event) => { puntero.current = event.pointerType; }}
                  onClick={(event) => {
                    // Angosto y con el dedo no hay «pasar por encima»: el toque muestra las pantallas.
                    const conDedo = puntero.current && puntero.current !== 'mouse';
                    puntero.current = null;
                    if (!angosto || !conSubmenu || !conDedo) return;
                    event.preventDefault();
                    mostrar(modulo.id);
                  }}
                >
                  <Icono size={19} aria-hidden="true" />
                  <span className={angosto ? 'sr-only' : undefined}>{modulo.nombre}</span>
                  {bloqueado && (
                    <>
                      <Lock className="dx-menu-candado" size={14} aria-hidden="true" />
                      <span className="sr-only">({motivo})</span>
                    </>
                  )}
                </NavLink>
                {conSubmenu && !angosto && (
                  <button
                    type="button"
                    className="dx-menu-flecha"
                    aria-expanded={desplegado}
                    aria-controls={idSubmenu}
                    aria-label={`Pantallas de ${modulo.nombre}`}
                    onClick={() => setAbierto(desplegado ? null : modulo.id)}
                  >
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                )}
              </div>

              {conSubmenu && !angosto && (
                <div
                  id={idSubmenu}
                  className={`dx-submenu ${desplegado ? 'abierto' : ''}`}
                  onTransitionEnd={(event) => {
                    const termino = event.target === event.currentTarget && event.propertyName === 'grid-template-rows';
                    if (termino && desplegado) event.currentTarget.scrollIntoView({ block: 'nearest' });
                  }}
                >
                  {lista}
                </div>
              )}

              {angosto && flotante === modulo.id && (
                <div className="dx-submenu-flotante">
                  <div>
                    <p aria-hidden="true">
                      {modulo.nombre}
                      {bloqueado && <small>{motivo}</small>}
                    </p>
                    {lista}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
