/* Marco de una pantalla: título, para qué sirve, una acción principal y el contenido. */
export default function Pantalla({ titulo, frase, acciones, children }) {
  return (
    <div className="dx-pantalla dx-entrar">
      <header className="dx-pantalla-cabeza">
        <div>
          {titulo && <h1>{titulo}</h1>}
          {frase && <p>{frase}</p>}
        </div>
        {acciones && <div className="dx-pantalla-acciones">{acciones}</div>}
      </header>
      {children}
    </div>
  );
}
