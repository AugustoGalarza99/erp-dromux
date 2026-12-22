/* Marco claro de las pantallas previas al sistema: ingreso, primeros pasos y accesos especiales. */
export default function MarcoIngreso({ titulo, texto, children }) {
  return (
    <div className="dx ing-fondo" data-modulo="inicio">
      <main className="ing-tarjeta">
        <p className="ing-marca"><span aria-hidden="true">D</span> DROMUX ERP</p>
        <h1>{titulo}</h1>
        {texto && <p className="dx-nota">{texto}</p>}
        {children}
      </main>
    </div>
  );
}
