import { hoy } from '../utilidades/formato';
import Campo from './Campo';
import Vistas from './Vistas';

/* "2026-03-15" movido N meses: devuelve el primer y el último día de ese mes. */
function mesCompleto(dia, mover) {
  const [anio, mes] = dia.split('-').map(Number);
  const texto = (fecha) => fecha.toISOString().slice(0, 10);
  return {
    desde: texto(new Date(Date.UTC(anio, mes - 1 + mover, 1))),
    hasta: texto(new Date(Date.UTC(anio, mes + mover, 0))),
  };
}

export const periodoInicial = () => ({ desde: `${hoy().slice(0, 7)}-01`, hasta: hoy() });

export const periodoValido = ({ desde, hasta }) => Boolean(desde && hasta && hasta >= desde)
  && Date.parse(hasta) - Date.parse(desde) <= 366 * 86400000;

/* Elegir entre dos fechas, con atajos para lo más usado. valor: { desde, hasta } */
export default function Periodo({ valor, onCambiar }) {
  const atajos = [
    { valor: 'mes', nombre: 'Este mes', periodo: periodoInicial() },
    { valor: 'anterior', nombre: 'Mes anterior', periodo: mesCompleto(hoy(), -1) },
    { valor: 'anio', nombre: 'Este año', periodo: { desde: `${hoy().slice(0, 4)}-01-01`, hasta: hoy() } },
  ];
  const elegido = atajos.find((a) => a.periodo.desde === valor.desde && a.periodo.hasta === valor.hasta);
  return (
    <div className="dx-tarjeta dx-periodo">
      <Vistas etiqueta="Período" opciones={atajos} valor={elegido?.valor}
        onCambiar={(cual) => onCambiar(atajos.find((a) => a.valor === cual).periodo)} />
      <Campo etiqueta="Desde" type="date" value={valor.desde} max={valor.hasta || undefined}
        onChange={(event) => onCambiar({ ...valor, desde: event.target.value })} />
      <Campo etiqueta="Hasta" type="date" value={valor.hasta} min={valor.desde || undefined}
        onChange={(event) => onCambiar({ ...valor, hasta: event.target.value })} />
      {!periodoValido(valor) && <p className="dx-error" role="alert">Elegí fechas válidas, de hasta un año.</p>}
    </div>
  );
}
