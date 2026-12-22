import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Fila from "../../../compartido/componentes/Fila";
import Filtros from "../../../compartido/componentes/Filtros";
import Tabla from "../../../compartido/componentes/Tabla";
import Vistas from "../../../compartido/componentes/Vistas";
import { useDebouncedValue } from "../../../compartido/hooks/useDebouncedValue";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { findRequestItems } from "./purchaseRequests";
import { itemTypeLabels } from "../../stock/items/itemTypes";

const normalize = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/*
 * Líneas de un pedido interno. Se elige un material del catálogo con el buscador o, si no existe o
 * no está cargado, se escribe a mano ("No lo encuentro"). No muestra costos ni precios.
 */
export default function PurchaseRequestLinesEditor({ companyId, userId, lines, limit, disabled, onChange }) {
  const [mode, setMode] = useState("catalog");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(null);
  const [freeName, setFreeName] = useState("");
  const [freeUnit, setFreeUnit] = useState("");
  const [amount, setAmount] = useState("");
  const [lineNote, setLineNote] = useState("");
  const [filter, setFilter] = useState("");
  const amountRef = useRef(null);
  const term = useDebouncedValue(query);
  const used = useMemo(() => new Set(lines.map((line) => line.item_id).filter(Boolean)), [lines]);

  const search = useQuery({
    queryKey: ["request-item-options", userId, companyId, term],
    queryFn: () => findRequestItems(companyId, term),
    enabled: Boolean(companyId && !disabled && mode === "catalog" && term.trim().length > 0 && !picked),
  });
  const matches = (search.data ?? []).filter((item) => !used.has(item.id)).slice(0, 8);

  const shown = useMemo(() => {
    const words = normalize(filter).split(/\s+/).filter(Boolean);
    return lines.filter((line) => words.every((word) => normalize(`${line.name} ${line.code}`).includes(word)));
  }, [lines, filter]);
  const full = lines.length >= limit;
  const validAmount = Number(amount) > 0 && Number(amount) < 1e12;
  const canAdd = validAmount && !full
    && (mode === "catalog" ? Boolean(picked) : freeName.trim().length >= 2);

  function add(event) {
    event?.preventDefault?.();
    if (!canAdd) return;
    const base = { id: crypto.randomUUID(), quantity: amount, note: lineNote };
    onChange([
      mode === "catalog"
        ? { ...base, item_id: picked.id, name: picked.name, code: picked.code, unit: picked.unit_symbol, type: picked.item_type }
        : { ...base, item_id: null, name: freeName.trim(), code: "", unit: freeUnit.trim(), type: "" },
      ...lines,
    ]);
    setPicked(null);
    setQuery("");
    setFreeName("");
    setFreeUnit("");
    setAmount("");
    setLineNote("");
  }

  const update = (id, patch) => onChange(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));

  const columns = [
    { clave: "material", titulo: "Material", render: (line) => (
      <span>
        {line.name}
        <small className="cmp-sub">{line.item_id ? `${line.code} · ${line.unit}` : "Escrito a mano · no está en el catálogo"}</small>
      </span>
    ) },
    { clave: "cantidad", titulo: "Cantidad", numero: true, render: (line) => (
      <span>
        <input className="cmp-numero" aria-label={`Cantidad de ${line.name}`} type="number" required min="0.000001"
          max="999999999999" step="0.000001" disabled={disabled} value={line.quantity}
          onChange={(event) => update(line.id, { quantity: event.target.value })} />
        {!line.item_id && line.unit && <small> {line.unit}</small>}
      </span>
    ) },
    { clave: "detalle", titulo: "Detalle", render: (line) => (
      <input className="cmp-texto" aria-label={`Detalle de ${line.name}`} maxLength={200} disabled={disabled}
        value={line.note} placeholder="—" onChange={(event) => update(line.id, { note: event.target.value })} />
    ) },
    { clave: "quitar", titulo: "Quitar", numero: true, render: (line) => (
      <Boton variante="destructivo" aria-label={`Quitar ${line.name}`} disabled={disabled}
        onClick={() => onChange(lines.filter((entry) => entry.id !== line.id))}>
        <Trash2 size={17} aria-hidden="true" />
      </Boton>
    ) },
  ];
  const handwritten = lines.filter((line) => !line.item_id).length;

  return (
    <div className="cmp-bloque">
      <p>
        <strong>{lines.length}</strong> de {limit} líneas
        {handwritten > 0 && ` · ${handwritten} escrita${handwritten === 1 ? "" : "s"} a mano`}
      </p>

      {!disabled && (
        <div className="cmp-bloque" role="group" aria-label="Agregar material">
          <Vistas
            etiqueta="Cómo agregar"
            valor={mode}
            onCambiar={(value) => { setMode(value); setPicked(null); }}
            opciones={[{ valor: "catalog", nombre: "Buscar en el catálogo" }, { valor: "free", nombre: "No lo encuentro: escribirlo" }]}
          />
          <div className="cmp-agregar">
            {mode === "catalog" ? (
              <div className="cmp-buscador">
                <label>
                  Material
                  <input type="search" className="cmp-texto" maxLength={100} disabled={full}
                    value={picked ? `${picked.code} · ${picked.name}` : query} placeholder="Nombre o código…"
                    onChange={(event) => { setPicked(null); setQuery(event.target.value); }} />
                </label>
                {!picked && matches.length > 0 && (
                  <ul className="cmp-resultados" aria-label="Resultados">
                    {matches.map((item) => (
                      <li key={item.id}>
                        <Fila
                          onClick={() => { setPicked(item); setTimeout(() => amountRef.current?.focus(), 0); }}
                          titulo={item.name}
                          detalle={`${item.code} · ${item.unit_symbol} · ${itemTypeLabels[item.item_type]}`}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                {!picked && term.trim() && !search.isFetching && !matches.length && (
                  <p className="dx-nota">No hay nada con ese texto. Usá «No lo encuentro: escribirlo».</p>
                )}
                {search.error && <small className="cmp-error">{friendlyError(search.error)}</small>}
              </div>
            ) : (
              <>
                <label className="cmp-buscador">
                  Qué necesitás *
                  <input value={freeName} maxLength={160} disabled={full}
                    placeholder="Ej.: guantes talle M, tornillos de 5 cm, etiquetas"
                    onChange={(event) => setFreeName(event.target.value)} />
                </label>
                <label>
                  Unidad
                  <input value={freeUnit} maxLength={20} disabled={full} placeholder="un, kg, caja…"
                    onChange={(event) => setFreeUnit(event.target.value)} />
                </label>
              </>
            )}
            <label>
              Cantidad {picked?.unit_symbol ? `(${picked.unit_symbol})` : ""}
              <input ref={amountRef} type="number" min="0.000001" max="999999999999" step="0.000001"
                value={amount} disabled={full || (mode === "catalog" && !picked)}
                onChange={(event) => setAmount(event.target.value)} />
            </label>
            <label>
              Detalle (opcional)
              <input value={lineNote} maxLength={200} disabled={full} placeholder="Marca, medida, para qué se usa…"
                onChange={(event) => setLineNote(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") add(event); }} />
            </label>
            <Boton disabled={!canAdd} onClick={add}>
              <Plus size={16} aria-hidden="true" /> Agregar
            </Boton>
          </div>
        </div>
      )}
      {full && (
        <p className="cmp-error" role="alert">
          Se alcanzó el máximo de {limit} líneas por pedido. Hacé otro pedido para el resto.
        </p>
      )}

      {lines.length > 8 && <Filtros texto={filter} onBuscar={setFilter} etiqueta="Buscar en este pedido" />}

      {!lines.length ? (
        <p className="dx-nota">Buscá un material arriba o escribí lo que necesitás.</p>
      ) : (
        <Tabla columnas={columns} filas={shown} porPagina={15} vacio={<p className="dx-nota">No hay líneas con ese texto.</p>} />
      )}
    </div>
  );
}
