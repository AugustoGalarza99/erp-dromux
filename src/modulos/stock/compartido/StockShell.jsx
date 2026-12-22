import Acciones from "../../../compartido/componentes/Acciones";

/* Contenedor de Stock: acciones en la cabecera común y el fondo de las piezas nuevas. */
export default function StockShell({ actions, children }) {
  return (
    <div className="stock-shell">
      <Acciones className="dx">{actions}</Acciones>
      <div className="dx stk dx-entrar">{children}</div>
    </div>
  );
}
