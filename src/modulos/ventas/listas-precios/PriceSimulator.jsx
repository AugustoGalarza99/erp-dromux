import { useState } from "react";
import Campo from "../../../compartido/componentes/Campo";
import { markupOf, marginOf, parseAmount, previewPrice, withTax } from "../compartido/pricing";
import { dinero, porcentaje } from '../../../compartido/utilidades/formato';

/*
 * Simulador "¿a qué precio vendo?". Solo calcula en pantalla con lo que se escribe: no guarda nada.
 * Lo ve solo la administración (usa costos), y la comisión y gastos vienen de los parámetros de precios.
 */
export default function PriceSimulator({ settings, currency = "ARS" }) {
  const [cost, setCost] = useState("");
  const [wanted, setWanted] = useState("");
  const [rival, setRival] = useState("");
  const [tax, setTax] = useState(String(settings?.default_tax_percent ?? 21));

  const costValue = parseAmount(cost);
  const taxValue = parseAmount(tax) ?? 0;
  const over = Number(settings?.commission_percent ?? 0) + Number(settings?.structure_percent ?? 0);
  const suggested = previewPrice("margen", parseAmount(wanted), costValue);
  const rivalNet = parseAmount(rival);
  const afterCosts = (price) => (price != null && costValue != null ? price - costValue - (price * over) / 100 : null);

  return (
    <details className="dx-plegable">
      <summary>Simulador de precio</summary>
      <div className="dx-pares">
        <Campo etiqueta="Costo por unidad" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} />
        <Campo etiqueta="IVA (%)" inputMode="decimal" value={tax} onChange={(event) => setTax(event.target.value)} />
        <Campo etiqueta="Margen que quiero (%)" inputMode="decimal" value={wanted} onChange={(event) => setWanted(event.target.value)} />
        <Campo etiqueta="Precio de la competencia (sin IVA)" inputMode="decimal" value={rival} onChange={(event) => setRival(event.target.value)} />
      </div>
      <div className="vta-calculo" aria-live="polite">
        <div>
          <small>Para ese margen conviene vender a</small>
          <strong>{dinero(suggested, { moneda: currency })}</strong>
          <small>Con IVA {dinero(withTax(suggested, taxValue), { moneda: currency })} · ganancia neta de comisión y gastos {dinero(afterCosts(suggested), { moneda: currency })}</small>
        </div>
        <div>
          <small>Si igualo a la competencia</small>
          <strong>{porcentaje(marginOf(rivalNet, costValue))} de margen</strong>
          <small>Recargo sobre costo {porcentaje(markupOf(rivalNet, costValue))} · ganancia neta de comisión y gastos {dinero(afterCosts(rivalNet), { moneda: currency })}</small>
        </div>
      </div>
    </details>
  );
}
