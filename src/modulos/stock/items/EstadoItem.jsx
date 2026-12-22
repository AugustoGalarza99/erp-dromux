import Boton from "../../../compartido/componentes/Boton";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import useLimpieza from "../../../compartido/componentes/useLimpieza";

/* Desactivar, reactivar, eliminar o archivar la ficha. */
export default function EstadoItem({ item, itemId, ocupado, onDesactivar, onActivar, onEliminado }) {
  const limpieza = useLimpieza("items", itemId, item.name, onEliminado);

  return (
    <Tarjeta titulo="Estado">
      <div className="stk-form">
        <p className="dx-nota">
          {item.active
            ? "Si la desactivás deja de ofrecerse en movimientos y remitos. El historial se conserva."
            : "Está inactiva: no se ofrece en movimientos ni remitos."}
        </p>
        <Boton disabled={ocupado} onClick={item.active ? onDesactivar : onActivar}>
          {item.active ? "Desactivar" : "Volver a activar"}
        </Boton>
        {limpieza.permitido && (
          <Boton variante="destructivo" cargando={limpieza.ocupado} onClick={limpieza.revisar}>
            Eliminar o archivar
          </Boton>
        )}
      </div>
      {limpieza.dialogo}
    </Tarjeta>
  );
}
