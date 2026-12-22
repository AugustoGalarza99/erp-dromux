import { Lock } from 'lucide-react';
import { Link } from 'react-router-dom';

/*
 * Tira de datos en una sola superficie. datos: [{ nombre, valor, urgente, a, candado }]
 * Con `a`, todo el casillero lleva a la pantalla. Con `candado` (texto), no se muestra el valor.
 */
export default function Datos({ datos }) {
  return (
    <dl className="dx-tarjeta dx-datos">
      {datos.map(({ nombre, valor, urgente, a, candado }) => (
        <div
          key={nombre}
          className={[urgente && 'es-urgente', a && !candado && 'es-enlace'].filter(Boolean).join(' ') || undefined}
        >
          <dt>{nombre}</dt>
          {candado ? (
            <dd className="dx-dato-candado">
              <Lock size={15} aria-hidden="true" /> {candado}
            </dd>
          ) : (
            <dd>
              {a ? <Link to={a} aria-label={`${nombre}: ${valor}`}>{valor}</Link> : valor}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
