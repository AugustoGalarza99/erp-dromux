import Campo from "../../../compartido/componentes/Campo";
import { friendlyError } from "../../../compartido/utilidades/notifications";

/* Lista de un catálogo (categoría, unidad) con su buscador. */
export default function ElegirDeLista({
  etiqueta, etiquetaBuscar, texto, onBuscar, valor, onElegir, consulta, elegido, obligatorio = false,
}) {
  const opciones = consulta.data ?? [];
  // Lo ya elegido se muestra aunque la búsqueda no lo traiga.
  const lista = elegido && !opciones.some((opcion) => opcion.id === elegido.id)
    ? [elegido, ...opciones]
    : opciones;

  return (
    <div className="stk-doble">
      <Campo
        etiqueta={etiquetaBuscar}
        type="search"
        value={texto}
        placeholder="Escribí para filtrar"
        onChange={(event) => onBuscar(event.target.value)}
      />
      <Campo
        etiqueta={etiqueta}
        como="select"
        required={obligatorio}
        value={valor}
        error={consulta.error ? friendlyError(consulta.error) : undefined}
        onChange={(event) => onElegir(event.target.value)}
      >
        <option value="">Seleccionar</option>
        {lista.map((opcion) => (
          <option key={opcion.id} value={opcion.id}>
            {opcion.name}
            {opcion.symbol ? ` (${opcion.symbol})` : ""}
            {opcion.active === false ? " · inactiva" : ""}
          </option>
        ))}
      </Campo>
    </div>
  );
}
