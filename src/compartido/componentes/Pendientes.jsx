import { CheckCircle2 } from 'lucide-react';
import Esqueleto from './Esqueleto';
import Fila from './Fila';
import Insignia from './Insignia';
import Tarjeta from './Tarjeta';

/*
 * Lo que hay que resolver, urgente primero. Los pendientes se arman en `pendientes/pendientes.js`.
 * `incompleto`: falló alguna consulta, así que no se puede afirmar que está todo al día.
 */
export default function Pendientes({ titulo = 'Para resolver', lista, cargando, incompleto, vacio }) {
  if (!cargando && incompleto && !lista.length) return null;

  return (
    <Tarjeta titulo={titulo} aria-label={titulo}>
      {cargando && <Esqueleto bloques={[false]} />}
      {!cargando && !lista.length && (
        <p className="dx-al-dia">
          <CheckCircle2 size={20} aria-hidden="true" />
          <span>{vacio ?? 'No hay nada pendiente.'}</span>
        </p>
      )}
      {!cargando && lista.length > 0 && (
        <ul>
          {lista.map(({ clave, nivel, icono: Icono, titulo: nombre, detalle, accion, a }) => (
            <li key={clave}>
              <Fila
                a={a}
                nivel={nivel}
                icono={<Icono size={20} />}
                titulo={nivel === 'urgente'
                  ? <>{nombre} <Insignia estado="urgente">Urgente</Insignia></>
                  : nombre}
                detalle={detalle}
                accion={accion}
              />
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}
