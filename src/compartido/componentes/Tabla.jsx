import { useState } from 'react';
import Boton from './Boton';
import Vacio from './Vacio';

/*
 * Tabla que en celular pasa a tarjetas. Muestra de a `porPagina` filas (D-007).
 * columnas: [{ clave, titulo, numero, render(fila) }]. La primera columna es el nombre.
 */
export default function Tabla({ columnas, filas, clave = 'id', porPagina = 50, vacio }) {
  const [visibles, setVisibles] = useState(porPagina);

  if (!filas.length) {
    return vacio ?? <Vacio titulo="No hay datos para mostrar" />;
  }

  return (
    <>
      <div className="dx-tabla-marco">
        <table className="dx-tabla">
          <thead>
            <tr>
              {columnas.map((columna) => (
                <th key={columna.clave} scope="col" className={columna.numero ? 'num' : undefined}>
                  {columna.titulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.slice(0, visibles).map((fila) => (
              <tr key={fila[clave]}>
                {columnas.map((columna) => (
                  <td key={columna.clave} data-titulo={columna.titulo} className={columna.numero ? 'num' : undefined}>
                    {columna.render ? columna.render(fila) : fila[columna.clave]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filas.length > porPagina && (
        <div className="dx-tabla-pie">
          <span>{Math.min(visibles, filas.length)} de {filas.length}</span>
          {visibles < filas.length && (
            <Boton onClick={() => setVisibles((cuantas) => cuantas + porPagina)}>Mostrar más</Boton>
          )}
        </div>
      )}
    </>
  );
}
