/* «3 de 8» con barra: etapas, materiales o líneas. resumen reemplaza las cifras (p. ej. dinero). */
export default function Avance({ hecho, total, texto, resumen }) {
  return (
    <div className="dx-avance">
      <span>
        <strong>{resumen ?? `${hecho} de ${total}`}</strong> {texto}
      </span>
      <progress max={total || 1} value={total ? hecho : 1} aria-label={`${resumen ?? `${hecho} de ${total}`} ${texto}`} />
    </div>
  );
}
