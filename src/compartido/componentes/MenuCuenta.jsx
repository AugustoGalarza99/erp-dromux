import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleHelp, LogOut, Sparkles, UserRound } from 'lucide-react';
import { useAuth } from '../contextos/AuthContext';
import { notifyError, notifySuccess } from '../utilidades/notifications';

/* Menú de la cuenta: perfil, guía, actualizaciones y salida. */
export default function MenuCuenta() {
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef(null);
  const boton = useRef(null);
  const nombre = user.user_metadata?.full_name || user.email;

  useEffect(() => setAbierto(false), [pathname]);

  useEffect(() => {
    if (!abierto) return undefined;
    const alPulsar = (evento) => {
      if (evento.key !== 'Escape') return;
      setAbierto(false);
      boton.current?.focus();
    };
    const afuera = (evento) => {
      if (!caja.current?.contains(evento.target)) setAbierto(false);
    };
    window.addEventListener('keydown', alPulsar);
    window.addEventListener('pointerdown', afuera);
    return () => {
      window.removeEventListener('keydown', alPulsar);
      window.removeEventListener('pointerdown', afuera);
    };
  }, [abierto]);

  const salir = async () => {
    try {
      await signOut();
      notifySuccess('Sesión cerrada');
    } catch (error) {
      notifyError(error);
    }
  };

  return (
    <div
      className="dx-cuenta"
      ref={caja}
      onBlur={(evento) => !caja.current.contains(evento.relatedTarget) && evento.relatedTarget && setAbierto(false)}
    >
      <button
        ref={boton}
        type="button"
        className="dx-redondo"
        aria-label="Mi cuenta"
        aria-expanded={abierto}
        aria-controls="menu-cuenta"
        onClick={() => setAbierto((valor) => !valor)}
      >
        <strong aria-hidden="true">{nombre?.[0]?.toUpperCase()}</strong>
      </button>
      {abierto && (
        <div className="dx-cuenta-panel" id="menu-cuenta">
          <p>
            <strong>{nombre}</strong>
            {nombre !== user.email && <small>{user.email}</small>}
          </p>
          <Link to="/mi-perfil"><UserRound size={17} aria-hidden="true" /> Mi perfil</Link>
          <Link to="/ayuda"><CircleHelp size={17} aria-hidden="true" /> Guía de uso</Link>
          <Link to="/actualizaciones"><Sparkles size={17} aria-hidden="true" /> Actualizaciones</Link>
          <button type="button" onClick={salir}><LogOut size={17} aria-hidden="true" /> Cerrar sesión</button>
        </div>
      )}
    </div>
  );
}
