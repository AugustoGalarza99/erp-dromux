import Campo from "../../../compartido/componentes/Campo";
import Tarjeta from "../../../compartido/componentes/Tarjeta";

function Casilla({ titulo, ayuda, ...resto }) {
  return (
    <label className="stk-casilla">
      <input type="checkbox" {...resto} />
      <span>
        <strong>{titulo}</strong>
        <small>{ayuda}</small>
      </span>
    </label>
  );
}

/* Lo que casi nunca se toca: arranca plegado, salvo que la ficha ya lo use. */
export default function DatosAvanzados({ form, setField, setForm, abierto }) {
  return (
    <Tarjeta>
      <details className="stk-plegado" open={abierto}>
        <summary>Más datos: lotes, stock infinito, código de barras y descripción</summary>
        <div>
          <Casilla
            titulo="Seguir por lotes"
            ayuda="Cada entrada tiene un lote; salidas y transferencias descuentan de uno. Si ya tiene stock, se abre un lote inicial por depósito con el saldo actual y queda registrado quién lo hizo."
            checked={form.track_lots}
            disabled={form.infinite_stock}
            onChange={(event) => setField("track_lots", event.target.checked)}
          />
          <Casilla
            titulo="Stock infinito"
            ayuda="Para recursos como agua o aire comprimido: permite entregas sin cargar existencias. No admite lotes ni mínimo. Para activarlo en una ficha existente, primero tiene que quedar sin saldo."
            checked={form.infinite_stock}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                infinite_stock: event.target.checked,
                minimum_stock: event.target.checked ? "0" : current.minimum_stock,
                track_lots: event.target.checked ? false : current.track_lots,
              }))
            }
          />
          <Campo
            etiqueta="Código de barras"
            maxLength={80}
            placeholder="Opcional"
            value={form.barcode}
            onChange={(event) => setField("barcode", event.target.value)}
          />
          <Campo
            etiqueta="Descripción"
            como="textarea"
            maxLength={1500}
            rows={3}
            placeholder="Especificaciones o notas (opcional)"
            value={form.description}
            onChange={(event) => setField("description", event.target.value)}
          />
        </div>
      </details>
    </Tarjeta>
  );
}
