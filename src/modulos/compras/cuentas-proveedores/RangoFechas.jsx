import { useState } from 'react';
import { hoy } from '../../../compartido/utilidades/formato';

/* Período de consulta: arranca en el mes en curso. */
export function useRangoFechas() {
  const [from, setFrom] = useState(() => `${hoy().slice(0, 7)}-01`);
  const [to, setTo] = useState(hoy);
  return { from, to, setFrom, setTo, valid: Boolean(from && to && from <= to) };
}

export default function RangoFechas({ rango }) {
  return (
    <div className="cmp-pares">
      <label className="cmp-etiqueta">
        Desde
        <input type="date" className="cmp-texto" value={rango.from} onChange={(event) => rango.setFrom(event.target.value)} />
      </label>
      <label className="cmp-etiqueta">
        Hasta
        <input type="date" className="cmp-texto" value={rango.to} onChange={(event) => rango.setTo(event.target.value)} />
      </label>
      {!rango.valid && <p role="alert" className="cmp-error">Revisá el rango de fechas.</p>}
    </div>
  );
}
