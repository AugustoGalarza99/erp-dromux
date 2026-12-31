import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../contextos/AuthContext';
import { pantallaDe } from '../../aplicacion/mapa';
import CargaPantalla from './CargaPantalla';
import Restringida from './Restringida';
import Vistas from './Vistas';

/*
 * Pantalla con subvistas (?vista=id). Cada vista conserva su permiso: el selector muestra solo las
 * permitidas y, si la dirección pide una que el rol no tiene, se ve el candado.
 */
export default function ConVistas({ ruta, contenidos }) {
  const { can, planIncluye } = useAuth();
  const [parametros, setParametros] = useSearchParams();
  const pantalla = pantallaDe(ruta);
  const permitidas = pantalla.vistas.filter((vista) => can(vista.recurso, vista.accion ?? 'ver'));
  const pedida = pantalla.vistas.find((vista) => vista.id === parametros.get('vista'));
  const vista = pedida ?? permitidas[0] ?? pantalla.vistas[0];

  if (!can(vista.recurso, vista.accion ?? 'ver')) {
    return <Restringida fueraDelPlan={!planIncluye(vista.recurso)} />;
  }

  const Contenido = contenidos[vista.id];

  return (
    <div className="dx-con-vistas">
      {permitidas.length > 1 && (
        <div className="dx">
          <Vistas
            etiqueta={`Vistas de ${pantalla.nombre}`}
            opciones={permitidas.map(({ id, nombre }) => ({ valor: id, nombre }))}
            valor={vista.id}
            onCambiar={(id) => setParametros({ vista: id })}
          />
        </div>
      )}
      <Suspense fallback={<CargaPantalla />}>
        <Contenido key={vista.id} />
      </Suspense>
    </div>
  );
}
