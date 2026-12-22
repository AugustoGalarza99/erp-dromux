/* variante: undefined (secundario), "principal", "destructivo" o "texto". */
export default function Boton({ variante = '', cargando = false, disabled, type = 'button', children, ...resto }) {
  return (
    <button
      {...resto}
      type={type}
      className={`dx-boton ${variante}`}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
    >
      {cargando && <span className="dx-giro" aria-hidden="true" />}
      {children}
    </button>
  );
}
