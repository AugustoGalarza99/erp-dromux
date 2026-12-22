import { NavLink } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '../contextos/AuthContext';
import { fueraDelPlan, modulos, permitida } from '../../aplicacion/mapa';

/*
 * Menú de un nivel: un renglón por módulo, que abre su primera pantalla permitida. Sin ninguna,
 * se muestra con candado (el servidor igual rechaza).
 */
export default function MenuPrincipal({ activo }) {
  const { can, role, planIncluye } = useAuth();

  return (
    <nav aria-label="Menú principal">
      <ul>
        {modulos.map((modulo) => {
          const primera = modulo.pantallas.find((pantalla) => permitida(pantalla, { can, role }));
          const bloqueado = !primera;
          const motivo = fueraDelPlan(modulo.pantallas.flatMap((pantalla) => pantalla.recursos), planIncluye)
            ? 'No incluido en tu plan'
            : 'Acceso restringido';
          const Icono = modulo.icono;
          const actual = activo === modulo.id;

          return (
            <li key={modulo.id} data-modulo={modulo.id}>
              <NavLink
                to={(primera ?? modulo.pantallas[0]).ruta}
                end
                className={`dx-menu-boton ${actual ? 'actual' : ''} ${bloqueado ? 'bloqueado' : ''}`}
                aria-current={actual ? 'true' : undefined}
                title={bloqueado ? motivo : undefined}
              >
                <Icono size={19} aria-hidden="true" />
                <span>{modulo.nombre}</span>
                {bloqueado && (
                  <>
                    <Lock size={14} aria-hidden="true" />
                    <span className="sr-only">({motivo})</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
