import Esqueleto from './Esqueleto';

/* Silueta de lo que viene mientras se descarga una pantalla. */
export default function CargaPantalla() {
  return (
    <div className="dx">
      <Esqueleto />
    </div>
  );
}
