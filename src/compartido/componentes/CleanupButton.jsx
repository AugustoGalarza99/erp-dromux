import { Trash2 } from "lucide-react";
import useLimpieza from "./useLimpieza";

export default function CleanupButton({ resource, id, label, onRemoved }) {
  const limpieza = useLimpieza(resource, id, label, onRemoved);
  if (!limpieza.permitido) return null;

  return (
    <>
      <button
        type="button"
        className="button outline cleanup-action"
        disabled={limpieza.ocupado}
        aria-label={`Eliminar o archivar ${label}`}
        onClick={limpieza.revisar}
      >
        <Trash2 size={15} />
        <span>{limpieza.ocupado ? "Revisando…" : "Eliminar"}</span>
      </button>
      {limpieza.dialogo}
    </>
  );
}
