import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import ListPager, { usePagedList } from "../../../compartido/componentes/ListPager";
import { lotLabel } from "../../../compartido/utilidades/display";
import { cantidad } from "../../../compartido/utilidades/formato";
import { listStockLots } from "../../stock/compartido/stock";
import { listProductionBalances } from "../compartido/production";

export const freshInput = (componentId = "") => ({
  rowId: crypto.randomUUID(),
  componentId,
  warehouseId: "",
  lotCode: "",
  quantity: "",
});
export const validQuantity = (value) =>
  /^\d+(?:\.\d{1,6})?$/.test(String(value)) &&
  Number(value) > 0 &&
  Number(value) < 1000000000000;

function MaterialRow({ companyId, row, line, item, items, warehouses, onChange, onRemove }) {
  const balancesQuery = useQuery({
    queryKey: ["production-balances", companyId, row.componentId],
    queryFn: () => listProductionBalances(companyId, [row.componentId]),
    enabled: Boolean(companyId && row.componentId),
  });
  const lotsQuery = useQuery({
    queryKey: ["production-lots", companyId, row.componentId, row.warehouseId],
    queryFn: () => listStockLots(companyId, row.componentId, row.warehouseId),
    enabled: Boolean(companyId && item?.track_lots && row.warehouseId),
  });
  const available = item?.infinite_stock
    ? Infinity
    : item?.track_lots
      ? Number((lotsQuery.data ?? []).find((lot) => lot.code === row.lotCode)?.available ?? 0)
      : Number((balancesQuery.data ?? []).find((balance) => balance.warehouse_id === row.warehouseId)?.quantity ?? 0);
  const falta = validQuantity(row.quantity) && !item?.infinite_stock && Number(row.quantity) > available;

  return (
    <div className="orden-material">
      <div className="orden-material-cabeza">
        {line ? (
          <span>
            <strong>{item?.code} · {item?.name}</strong>
            <small className="dx-nota"> Según fórmula: {cantidad(line.expected.toFixed(6), { unidad: item?.units?.symbol })}</small>
          </span>
        ) : (
          <label>
            Material adicional
            <select required value={row.componentId}
              onChange={(event) => onChange({ componentId: event.target.value, warehouseId: "", lotCode: "" })}>
              <option value="">Elegir material…</option>
              {items
                .filter((entry) => ["materia_prima", "semielaborado", "insumo"].includes(entry.item_type)
                  && entry.active !== false)
                .map((entry) => <option value={entry.id} key={entry.id}>{entry.code} · {entry.name}</option>)}
            </select>
          </label>
        )}
        {onRemove && <Boton variante="texto" onClick={onRemove}>Quitar</Boton>}
      </div>
      <div className="orden-columnas">
        <label>
          Cantidad usada
          <input type="number" required min="0.000001" step="0.000001" value={row.quantity}
            onChange={(event) => onChange({ quantity: event.target.value })} />
        </label>
        <label>
          Depósito de origen
          <select required value={row.warehouseId}
            onChange={(event) => onChange({ warehouseId: event.target.value, lotCode: "" })}>
            <option value="">Elegir depósito…</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
        </label>
        {item?.track_lots && (
          <label>
            Lote del material
            <select required value={row.lotCode} onChange={(event) => onChange({ lotCode: event.target.value })}>
              <option value="">Elegir lote…</option>
              {(lotsQuery.data ?? []).filter((lot) => Number(lot.available) > 0).map((lot) => (
                <option key={lot.id} value={lot.code}>{lotLabel(lot.code)} · {cantidad(lot.available)}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {row.warehouseId && row.componentId && (
        <small className={falta ? "orden-error" : "dx-nota"}>
          {item?.infinite_stock ? "Stock infinito" : `${cantidad(available.toFixed(6))} disponible`}
          {falta && " · falta stock"}
        </small>
      )}
    </div>
  );
}

/* «Ya está fabricado»: lo realmente usado y lo que salió, de a 10 materiales. */
export default function ConsumoReal({
  companyId, items, warehouses, formula, theoretical, inputs, setInputs, product,
  actual, setActual, outputLot, setOutputLot, expiresOn, setExpiresOn, varianceNote, setVarianceNote,
}) {
  const pager = usePagedList(inputs, { pageSize: 10, resetKey: product?.id });
  const byId = new Map(items.map((item) => [item.id, item]));

  return (
    <section className="orden-bloque" aria-label="Consumo real">
      <h3>Materiales usados ({inputs.length})</h3>
      {inputs.length > 10 && (
        <p className="dx-nota">
          Se muestran de a 10. Los materiales que no tocás se registran con la cantidad de la fórmula.
        </p>
      )}
      {pager.visible.map((row) => {
        const index = inputs.indexOf(row);
        const line = theoretical.find((entry) => entry.componentId === row.componentId);
        return (
          <MaterialRow
            key={row.rowId ?? row.componentId}
            companyId={companyId}
            row={row}
            line={line}
            item={byId.get(row.componentId)}
            items={items}
            warehouses={warehouses}
            onChange={(change) => setInputs((current) =>
              current.map((entry, at) => (at === index ? { ...entry, ...change } : entry)))}
            onRemove={!line ? () => setInputs((current) => current.filter((_, at) => at !== index)) : null}
          />
        );
      })}
      <ListPager pager={pager} noun={["material", "materiales"]} sizes={[10, 25, 50]} />
      {formula && (
        <Boton variante="texto" onClick={() => setInputs((current) => [...current, freshInput()])}>
          <Plus size={16} aria-hidden="true" /> Agregar otro material
        </Boton>
      )}
      <h3>Lo que salió</h3>
      <label>
        Cantidad obtenida ({product?.units?.symbol})
        <input required type="number" min="0.000001" step="0.000001" value={actual}
          onChange={(event) => setActual(event.target.value)} />
      </label>
      {product?.track_lots && (
        <div className="orden-columnas">
          <label>
            Lote del producto (obligatorio)
            <input required value={outputLot} maxLength={80} placeholder="Ej.: FAB-2026-001"
              onChange={(event) => setOutputLot(event.target.value)} />
          </label>
          <label>
            Vencimiento (opcional)
            <input type="date" value={expiresOn} onChange={(event) => setExpiresOn(event.target.value)} />
          </label>
        </div>
      )}
      <label>
        Motivo de las diferencias (si las hay)
        <textarea value={varianceNote} maxLength={400} rows={2}
          placeholder="Indicá qué cambió respecto de la fórmula prevista"
          onChange={(event) => setVarianceNote(event.target.value)} />
      </label>
    </section>
  );
}
