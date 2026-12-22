import Dialogo from './Dialogo';

/* Ayuda que se pide con «?»: pasos numerados en un panel lateral. */
export default function PanelAyuda({ abierto, titulo, pasos, onCerrar, children }) {
  return (
    <Dialogo abierto={abierto} titulo={titulo} onCerrar={onCerrar} className="dx-panel">
      <ol>
        {pasos.map((paso) => (
          <li key={paso}><span>{paso}</span></li>
        ))}
      </ol>
      {children}
    </Dialogo>
  );
}
