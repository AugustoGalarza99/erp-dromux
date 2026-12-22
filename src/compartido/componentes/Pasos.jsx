/*
 * Etapas de un proceso. actual es la posición (desde 0); con terminado, todas quedan hechas.
 * cortado es la posición donde se canceló o anuló: lo anterior queda hecho y el resto apagado.
 */
export default function Pasos({ pasos, actual, terminado = false, cortado }) {
  const cancelado = cortado !== undefined && cortado !== null;
  return (
    <ol className={`dx-pasos ${cancelado ? 'cortado' : ''}`}>
      {pasos.map((paso, posicion) => {
        const hecho = cancelado ? posicion < cortado : terminado || posicion < actual;
        const enCurso = !cancelado && !hecho && posicion === actual;
        const corte = cancelado && posicion === cortado;
        return (
          <li
            key={paso}
            className={`dx-paso ${hecho ? 'hecho' : ''} ${enCurso ? 'actual' : ''} ${corte ? 'corte' : ''}`}
            aria-current={enCurso ? 'step' : undefined}
          >
            <span aria-hidden="true">{corte ? '✕' : hecho ? '✓' : posicion + 1}</span>
            <span>
              {paso}
              {hecho && <span className="dx-solo-lector"> (hecho)</span>}
              {corte && <span className="dx-solo-lector"> (se canceló acá)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
