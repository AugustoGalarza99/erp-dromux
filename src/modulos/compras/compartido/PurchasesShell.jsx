import Acciones from "../../../compartido/componentes/Acciones";

/* Contenedor de Compras: acciones en la cabecera común y el fondo de las piezas. */
export default function PurchasesShell({ actions, children }) {
  return (
    <>
      <Acciones className="dx dx-pantalla-acciones">{actions}</Acciones>
      <div className="dx cmp dx-entrar">{children}</div>
    </>
  );
}
