/* Qué es esto y cómo crear el primero. */
export default function Vacio({ titulo, texto, children }) {
  return (
    <div className="dx-vacio">
      <h3>{titulo}</h3>
      {texto && <p>{texto}</p>}
      {children}
    </div>
  );
}
