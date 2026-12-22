export default function Tarjeta({ titulo, accion, children, className = '', ...resto }) {
  return (
    <section {...resto} className={`dx-tarjeta ${className}`}>
      {(titulo || accion) && (
        <div className="dx-tarjeta-titulo">
          <h2>{titulo}</h2>
          {accion}
        </div>
      )}
      {children}
    </section>
  );
}
