import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Fila from "../../../compartido/componentes/Fila";
import Filtros from "../../../compartido/componentes/Filtros";
import Tabla from "../../../compartido/componentes/Tabla";
import { dinero } from "../../../compartido/utilidades/formato";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { findPurchaseItems } from "../compartido/purchases";

const normalize = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/*
 * Líneas de una orden de compra, pensadas para muchas líneas (D-007): se agregan con un
 * buscador, se listan en una tabla compacta con subtotal, filtro y paginación, y el precio
 * se carga solo desde la cotización del proveedor (se puede ajustar para esta orden).
 */
export default function PurchaseLinesEditor({
  companyId,
  userId,
  supplierId,
  lines,
  limit,
  disabled,
  onChange,
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(null);
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [filter, setFilter] = useState("");
  const amountRef = useRef(null);
  const term = useDebouncedValue(query);
  const used = useMemo(() => new Set(lines.map((line) => line.item_id)), [lines]);

  const search = useQuery({
    queryKey: ["purchase-item-choices", userId, companyId, supplierId || null, term],
    queryFn: () => findPurchaseItems(companyId, term, supplierId || null),
    enabled: Boolean(companyId && !disabled && term.trim().length > 0 && !picked),
  });
  const matches = (search.data ?? []).filter((item) => !used.has(item.id)).slice(0, 8);

  const shown = useMemo(() => {
    const words = normalize(filter).split(/\s+/).filter(Boolean);
    return lines.filter((line) => words.every((word) => normalize(
      `${line.item?.code} ${line.item?.name}`).includes(word)));
  }, [lines, filter]);
  const full = lines.length >= limit;
  const validAmount = Number(amount) > 0 && Number(amount) < 1e12;
  const validPrice = price !== "" && Number(price) >= 0;
  const missingPrice = lines.filter((line) => line.unit_price === "" || line.unit_price == null).length;

  function pick(item) {
    setPicked(item);
    setPrice(String(supplierId ? item.supplier_unit_price ?? "" : item.reference_unit_cost ?? ""));
    setTimeout(() => amountRef.current?.focus(), 0);
  }

  function add(event) {
    event?.preventDefault?.();
    if (!picked || !validAmount || !validPrice || full) return;
    onChange([
      { id: crypto.randomUUID(), item_id: picked.id, item: picked, quantity: amount, unit_price: price },
      ...lines,
    ]);
    setPicked(null);
    setAmount("");
    setPrice("");
    setQuery("");
  }

  const update = (id, patch) => onChange(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  const columns = [
    { clave: "item", titulo: "Material", render: (line) => (
      <span>{line.item?.name ?? "Material"}<small className="cmp-sub">{line.item?.code} · {line.item?.unit_symbol}</small></span>
    ) },
    { clave: "cantidad", titulo: "Cantidad", numero: true, render: (line) => (
      <input className="cmp-numero" aria-label={`Cantidad de ${line.item?.name ?? "material"}`} type="number" required
        min="0.000001" max="999999999999" step="0.000001" disabled={disabled} value={line.quantity}
        onChange={(event) => update(line.id, { quantity: event.target.value })} />
    ) },
    { clave: "precio", titulo: "Precio unitario", numero: true, render: (line) => (
      <input className="cmp-numero" aria-label={`Precio de ${line.item?.name ?? "material"}`} type="number" required
        min="0" step="0.01" disabled={disabled} value={line.unit_price}
        onChange={(event) => update(line.id, { unit_price: event.target.value })} />
    ) },
    { clave: "subtotal", titulo: "Subtotal", numero: true,
      render: (line) => dinero(Number(line.quantity || 0) * Number(line.unit_price || 0)) },
    { clave: "quitar", titulo: "Quitar", numero: true, render: (line) => (
      <Boton variante="destructivo" aria-label={`Quitar ${line.item?.name ?? "material"}`} disabled={disabled}
        onClick={() => onChange(lines.filter((entry) => entry.id !== line.id))}>
        <Trash2 size={17} aria-hidden="true" />
      </Boton>
    ) },
  ];

  return (
    <div className="cmp-bloque">
      <p>
        <strong>{lines.length}</strong> de {limit} materiales en la orden
        {missingPrice > 0 && <> · <span className="cmp-error">{missingPrice} sin precio</span></>}
      </p>

      {!disabled && (
        <div className="cmp-agregar" role="group" aria-label="Agregar material">
          <div className="cmp-buscador">
            <label>
              Agregar material
              <input
                type="search"
                className="cmp-texto"
                value={picked ? `${picked.code} · ${picked.name}` : query}
                maxLength={100}
                disabled={full}
                placeholder={supplierId ? "Buscá entre lo que te vende…" : "Código, nombre o código de barras…"}
                onChange={(event) => {
                  setPicked(null);
                  setQuery(event.target.value);
                }}
              />
            </label>
            {!picked && matches.length > 0 && (
              <ul className="cmp-resultados" aria-label="Resultados">
                {matches.map((item) => (
                  <li key={item.id}>
                    <Fila
                      onClick={() => pick(item)}
                      titulo={item.name}
                      detalle={`${item.code} · ${item.unit_symbol}`}
                      fin={(
                        <span className="dx-cifra">
                          {supplierId
                            ? (item.supplier_unit_price != null ? dinero(item.supplier_unit_price) : "Sin cotización")
                            : (item.reference_unit_cost != null ? dinero(item.reference_unit_cost) : "Sin costo")}
                        </span>
                      )}
                    />
                  </li>
                ))}
              </ul>
            )}
            {!picked && term.trim() && !search.isFetching && !matches.length && (
              <p className="dx-nota">
                {supplierId
                  ? "Este proveedor no tiene materiales con ese texto. Cargá su cotización en Proveedores."
                  : "No hay materiales con ese texto (los ya agregados no se repiten)."}
              </p>
            )}
            {search.error && <small className="cmp-error">{friendlyError(search.error)}</small>}
          </div>
          <label>
            Cantidad {picked?.unit_symbol ? `(${picked.unit_symbol})` : ""}
            <input ref={amountRef} type="number" min="0.000001" max="999999999999" step="0.000001"
              value={amount} disabled={!picked} onChange={(event) => setAmount(event.target.value)} />
          </label>
          <label>
            Precio unitario
            <input type="number" min="0" step="0.01" value={price} disabled={!picked} placeholder="0,00"
              onChange={(event) => setPrice(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") add(event);
              }} />
          </label>
          <Boton disabled={!picked || !validAmount || !validPrice || full} onClick={add}>
            <Plus size={16} aria-hidden="true" /> Agregar
          </Boton>
        </div>
      )}
      {full && (
        <p className="cmp-error" role="alert">
          Se alcanzó el máximo de {limit} materiales por orden. Creá otra orden para el resto.
        </p>
      )}

      {lines.length > 8 && <Filtros texto={filter} onBuscar={setFilter} etiqueta="Buscar en esta orden" />}

      {!lines.length ? (
        <p className="dx-nota">Buscá un material arriba, indicá cantidad y precio, y tocá «Agregar».</p>
      ) : (
        <Tabla columnas={columns} filas={shown} porPagina={15} vacio={<p className="dx-nota">No hay materiales con ese texto.</p>} />
      )}
    </div>
  );
}
