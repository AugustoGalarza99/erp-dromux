import { useState } from 'react';
import RemitoProduccion from './RemitoProduccion';
import RemitoStock from './RemitoStock';
import RemitoVenta from './RemitoVenta';

const kindOptions = [
  { value: 'materiales', title: 'Materiales', hint: 'Materias primas, insumos o semielaborados que salen del depósito.' },
  { value: 'productos', title: 'Productos o semielaborados', hint: 'Mercadería terminada que se entrega.' },
  { value: 'produccion', title: 'Para fabricación', hint: 'Materiales para una orden activa; quedan entregados a esa orden.' },
  { value: 'venta', title: 'De una venta', hint: 'Documenta lo entregado de una venta; no vuelve a descontar stock.' },
];

/* Alta de un remito: primero qué se entrega; cada tipo tiene su propio formulario. */
export default function ComponerRemito(props) {
  const [kind, setKind] = useState(props.initialKind ?? 'materiales');
  const fijo = Boolean(props.initialJobId || props.initialSaleId);
  const selector = (bloqueado) => (
    <fieldset className="stk-tipos" disabled={fijo || bloqueado}>
      <legend>¿Qué vas a entregar?</legend>
      <div>
        {kindOptions
          .filter((option) => option.value !== 'venta' || (props.sales ?? []).length > 0)
          .map(({ value, title, hint }) => (
            <label key={value} className={`stk-tipo ${kind === value ? 'elegido' : ''}`}>
              <input
                type="radio"
                name="delivery-kind"
                value={value}
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              <strong>{title}</strong>
              <small>{hint}</small>
            </label>
          ))}
      </div>
    </fieldset>
  );
  // Al cambiar el tipo se empieza de nuevo: cada uno tiene sus propios renglones y datos.
  if (kind === 'produccion') return <RemitoProduccion {...props} selector={selector} />;
  if (kind === 'venta') return <RemitoVenta {...props} selector={selector} />;
  return <RemitoStock key={kind} {...props} kind={kind} selector={selector} />;
}
