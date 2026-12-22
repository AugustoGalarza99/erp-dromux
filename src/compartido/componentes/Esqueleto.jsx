import { useEffect, useState } from 'react';

/* Silueta de lo que viene. Aparece solo si los datos tardan más de 150 ms. */
export default function Esqueleto({ bloques = [false, true], espera = 150 }) {
  const [visible, setVisible] = useState(espera === 0);

  useEffect(() => {
    const reloj = setTimeout(() => setVisible(true), espera);
    return () => clearTimeout(reloj);
  }, [espera]);

  return (
    <div className="dx-esqueleto-grupo" role="status">
      <span className="dx-solo-lector">Cargando</span>
      {visible && bloques.map((alto, posicion) => (
        <div key={posicion} className={`dx-esqueleto ${alto ? 'alto' : ''}`} aria-hidden="true" />
      ))}
    </div>
  );
}
