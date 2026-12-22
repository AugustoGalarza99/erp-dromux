import Acciones from "./Acciones";

/*
 * Contenedor de las pantallas de un módulo. El título, las pestañas y la frase los pone la
 * cabecera común a partir de `aplicacion/mapa.js`; acá solo van las acciones y el contenido.
 * `detalle` muestra un título propio cuando la pantalla abre un registro puntual.
 */
export default function ModuleShell({ actions, children, className = "", detalle, title, description }) {
  return (
    <div className={`mod-shell ${className}`}>
      <Acciones className={`mod-shell ${className}`}>{actions}</Acciones>
      {detalle && (
        <div className="dx-detalle-titulo">
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      )}
      {children}
    </div>
  );
}
