import ModuleShell from "../../../compartido/componentes/ModuleShell";

/* Contenedor de Producción: conserva la clase que usan sus estilos. */
export default function ProductionShell(props) {
  return <ModuleShell {...props} className="production-shell" />;
}
