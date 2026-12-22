import { useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Paginas from "../../../compartido/componentes/Paginas";
import { usePagedList } from "../../../compartido/componentes/ListPager";
import { dinero } from "../../../compartido/utilidades/formato";
import { discountOf, lineTotal, unitPrice } from "./calculoPresupuesto";

const POR_PAGINA = 25;

/* Buscador para agregar productos y las líneas cargadas (hasta 200). */
export default function ProductosPresupuesto({
  lines, productos, byId, priceById, pricesReady, baseOf, policy, canDiscount, onAdd, onChange, onRemove,
}) {
  const [search, setSearch] = useState("");
  const ids = lines.map((line) => line.itemId);
  const term = search.trim().toLowerCase();
  const matches = term
    ? productos.filter((item) => !ids.includes(item.id) && `${item.name} ${item.code}`.toLowerCase().includes(term)).slice(0, 8)
    : [];
  const pager = usePagedList(lines, { pageSize: POR_PAGINA, resetKey: lines.length });

  return (
    <div className="dx-bloque">
      <label className="dx-buscar">
        <Search size={17} aria-hidden="true" />
        <span className="dx-solo-lector">Buscar producto para agregar</span>
        <input type="search" placeholder="Nombre o código del producto a agregar" value={search}
          onChange={(event) => setSearch(event.target.value)} disabled={lines.length >= 200}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
      </label>
      {matches.length > 0 && (
        <ul className="vta-resultados" aria-label="Productos encontrados">
          {matches.map((item) => (
            <li key={item.id}>
              <button type="button" className="dx-fila" onClick={() => { onAdd(item); setSearch(""); }}>
                <span className="dx-fila-texto"><strong>{item.name}</strong><small>{item.code} · {item.units?.symbol}</small></span>
                <Plus size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {term && !matches.length && <p className="dx-nota">No se encontró ese producto (o ya está en el presupuesto).</p>}
      {!lines.length && <p className="dx-nota">Todavía no agregaste productos.</p>}

      <ul className="dx-renglones holgados">
        {pager.visible.map((line) => {
          const item = byId[line.itemId];
          const base = baseOf(line.itemId);
          const unit = unitPrice(base, line);
          const overCap = discountOf(line) > Number(policy.max_discount_percent);
          return (
            <li key={line.key} className="vta-linea">
              <div>
                <strong>{item?.name}</strong>
                <span className="dx-sub">
                  {item?.code} · {priceById[line.itemId]?.list_name ?? "Precio del producto"}
                  {unit != null && ` · ${dinero(unit)} c/u`}
                </span>
                {base == null && pricesReady && <span className="dx-sub dx-error">Sin precio de venta</span>}
              </div>
              <label>
                Cantidad ({item?.units?.symbol})
                <input inputMode="decimal" value={line.quantity} aria-label={`Cantidad de ${item?.name}`}
                  onChange={(event) => onChange(line.key, { quantity: event.target.value })} />
              </label>
              {canDiscount && (
                <label>
                  Descuento %
                  <input inputMode="decimal" value={line.discount} placeholder="0" aria-label={`Descuento de ${item?.name}`}
                    onChange={(event) => onChange(line.key, { discount: event.target.value })} />
                </label>
              )}
              <strong className="dx-cifra">{unit == null ? "—" : dinero(lineTotal(line.quantity, unit))}</strong>
              <Boton variante="texto" aria-label={`Quitar ${item?.name}`} onClick={() => onRemove(line.key)}>
                <Trash2 size={16} aria-hidden="true" />
              </Boton>
              {overCap && policy.can_exceed && (
                <label className="vta-motivo">
                  Motivo del descuento
                  <input required minLength={3} maxLength={200} value={line.discountReason}
                    onChange={(event) => onChange(line.key, { discountReason: event.target.value })} />
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {lines.length > POR_PAGINA && (
        <Paginas pagina={pager.page} total={lines.length} porPagina={POR_PAGINA} onCambiar={pager.setPage}
          nombre={["producto", "productos"]} />
      )}
    </div>
  );
}
