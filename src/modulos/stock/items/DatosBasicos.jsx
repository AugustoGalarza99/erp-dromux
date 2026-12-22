import Campo from "../../../compartido/componentes/Campo";
import Tarjeta from "../../../compartido/componentes/Tarjeta";
import ElegirDeLista from "./ElegirDeLista";
import { itemTypeHelp, itemTypeLabels, itemTypeOrder } from "./itemTypes";

/* Qué es, cómo se llama y cómo se mide. */
export default function DatosBasicos({
  form, setField, item, unitQuery, categoryQuery, unitSearch, setUnitSearch,
  categorySearch, setCategorySearch, unitSymbol,
}) {
  return (
    <Tarjeta titulo="Datos">
      <div className="stk-form">
        <fieldset className="stk-tipos">
          <legend>Tipo *</legend>
          <div>
            {itemTypeOrder.map((value) => (
              <label key={value} className={`stk-tipo ${form.item_type === value ? "elegido" : ""}`}>
                <input
                  type="radio"
                  name="item_type"
                  value={value}
                  checked={form.item_type === value}
                  onChange={() => setField("item_type", value)}
                />
                <strong>{itemTypeLabels[value]}</strong>
                <small>{itemTypeHelp[value]}</small>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="stk-pares">
          <Campo
            etiqueta="Nombre *"
            required
            maxLength={160}
            placeholder="Ej.: Material A 25 kg"
            value={form.name}
            onChange={(event) => setField("name", event.target.value)}
          />
          <Campo
            etiqueta="Código interno (opcional)"
            maxLength={50}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
            placeholder="Se genera solo si lo dejás vacío"
            ayuda="Letras, números, punto o guion."
            value={form.code}
            onChange={(event) => setField("code", event.target.value)}
          />
        </div>
        <div className="stk-pares">
          <ElegirDeLista
            etiqueta="Unidad de medida *"
            etiquetaBuscar="Buscar unidad"
            obligatorio
            texto={unitSearch}
            onBuscar={setUnitSearch}
            valor={form.unit_id}
            onElegir={(valor) => setField("unit_id", valor)}
            consulta={unitQuery}
            elegido={item?.unit}
          />
          <ElegirDeLista
            etiqueta="Categoría"
            etiquetaBuscar="Buscar categoría"
            texto={categorySearch}
            onBuscar={setCategorySearch}
            valor={form.category_id}
            onElegir={(valor) => setField("category_id", valor)}
            consulta={categoryQuery}
            elegido={item?.category}
          />
        </div>
        <div className="stk-pares">
          <Campo
            etiqueta={`Stock mínimo${unitSymbol ? ` (${unitSymbol})` : ""}`}
            type="number"
            min="0"
            step="0.000001"
            required
            disabled={form.infinite_stock}
            value={form.minimum_stock}
            ayuda="Al llegar a este valor aparece como «en mínimo»."
            onChange={(event) => setField("minimum_stock", event.target.value)}
          />
        </div>
      </div>
    </Tarjeta>
  );
}
