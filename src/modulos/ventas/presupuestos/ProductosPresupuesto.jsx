import { useState } from "react";
import { PackagePlus, Plus, Search, Trash2 } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Paginas from "../../../compartido/componentes/Paginas";
import { usePagedList } from "../../../compartido/componentes/ListPager";
import { dinero } from "../../../compartido/utilidades/formato";
import ProductoSinCargar from "../compartido/ProductoSinCargar";
import { discountOf, lineTotal, unitPrice } from "./calculoPresupuesto";

const POR_PAGINA = 25;

/*
 * Buscador para agregar productos y las líneas cargadas (hasta 200). onSuelto: quien puede, agrega productos
 * sin cargar. precioFijo(linea): el precio viene de una cotización vigente y no se cambia.
 */
export default function ProductosPresupuesto({
  lines, productos, byId, priceById, pricesReady, baseOf, policy, canDiscount, onAdd, onChange, onRemove, onSuelto, precioFijo = () => false,
}) {
  const [escribiendo, setEscribiendo] = useState(false);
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
      {term && !matches.length && <p className="dx-nota">No se encontró ese producto (o ya está agregado).</p>}
      {onSuelto && lines.length < 200 && (escribiendo ? (
        <ProductoSinCargar onCerrar={() => setEscribiendo(false)}
          onAgregar={(nuevo) => { onSuelto({ key: crypto.randomUUID(), ...nuevo }); setEscribiendo(false); }} />
      ) : (
        <div className="dx-grupo">
          <Boton onClick={() => setEscribiendo(true)}><PackagePlus size={16} aria-hidden="true" /> Producto sin cargar</Boton>
        </div>
      ))}
      {!lines.length && <p className="dx-nota">Todavía no agregaste productos.</p>}

      <ul className="dx-renglones holgados">
        {pager.visible.map((line) => {
          const item = line.suelto
            ? { name: line.suelto.descripcion, code: "Sin cargar", units: { symbol: line.suelto.unidad } } : byId[line.itemId];
          const base = line.suelto ? Number(line.suelto.precio) || null : baseOf(line.itemId);
          const unit = unitPrice(base, line);
          const overCap = discountOf(line) > Number(policy.max_discount_percent);
          return (
            <li key={line.key} className="vta-linea">
              <div>
                <strong>{item?.name}</strong>
                <span className="dx-sub">
                  {item?.code}{!line.suelto && ` · ${priceById[line.itemId]?.list_name ?? "Precio del producto"}`}
                  {unit != null && ` · ${dinero(unit)} c/u`}
                </span>
                {base == null && (line.suelto || pricesReady) && <span className="dx-sub dx-error">Sin precio de venta</span>}
              </div>
              <label>
                Cantidad ({item?.units?.symbol})
                <input inputMode="decimal" value={line.quantity} aria-label={`Cantidad de ${item?.name}`}
                  onChange={(event) => onChange(line.key, { quantity: event.target.value })} />
              </label>
              {line.suelto && !precioFijo(line) && (
                <label>
                  Precio sin IVA
                  <input type="number" min="0.01" step="0.01" value={line.suelto.precio} aria-label={`Precio de ${item.name}`}
                    onChange={(event) => onChange(line.key, { suelto: { ...line.suelto, precio: event.target.value } })} />
                </label>
              )}
              {canDiscount && !line.suelto && (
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
