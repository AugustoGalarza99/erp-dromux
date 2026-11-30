import './cargaPantalla.css';

/* Hueco con la forma de una pantalla mientras se descarga. */
export default function CargaPantalla() {
  return (
    <div className="carga-pantalla" role="status">
      <span className="sr-only">Cargando la pantalla…</span>
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span aria-hidden="true" />
    </div>
  );
}
