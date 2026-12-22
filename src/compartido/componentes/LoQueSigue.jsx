/* La acción principal de un detalle, explicada en una línea. */
export default function LoQueSigue({ titulo, texto, children }) {
  return (
    <div className="dx-sigue">
      <div>
        <h3>{titulo}</h3>
        {texto && <p>{texto}</p>}
      </div>
      {children}
    </div>
  );
}
