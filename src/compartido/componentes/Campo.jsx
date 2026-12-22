import { useId } from 'react';

/*
 * Etiqueta, control, ayuda y error. El control es un <input> salvo que se indique
 * como="select" o como="textarea".
 */
export default function Campo({ etiqueta, como: Control = 'input', ayuda, error, children, ...resto }) {
  const id = useId();
  const nota = error || ayuda;

  return (
    <div className="dx-campo">
      <label htmlFor={id}>{etiqueta}</label>
      <Control
        {...resto}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={nota ? `${id}-nota` : undefined}
      >
        {children}
      </Control>
      {nota && <small id={`${id}-nota`} className={error ? 'error' : undefined}>{nota}</small>}
    </div>
  );
}
