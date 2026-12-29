import Boton from "../../../compartido/componentes/Boton";
import Insignia from "../../../compartido/componentes/Insignia";
import Tabla from "../../../compartido/componentes/Tabla";
import { dinero, porcentaje } from '../../../compartido/utilidades/formato';

function Avisos({ row, costos }) {
  return (
    <span className="dx-grupo">
      {row.net_price == null && <Insignia estado="atencion">Sin precio</Insignia>}
      {row.source === "derived" && <Insignia>Desde lista base</Insignia>}
      {costos && row.low_margin && <Insignia estado="urgente">Margen bajo</Insignia>}
      {costos && row.cost_changed && <Insignia estado="atencion">Costo cambió</Insignia>}
    </span>
  );
}

/* Productos de una lista: con permiso de costos se ven costo y margen; sin él, precio con IVA. */
export default function TablaPrecios({ filas, costos, editar, currency, porPagina, archivada, onEditar }) {
  const columnas = [
    { clave: "name", titulo: "Producto", render: (row) => (
      <span>{row.name}<small className="dx-sub">{row.code} · {row.unit_symbol}</small><Avisos row={row} costos={costos} /></span>
    ) },
    costos && { clave: "cost", titulo: "Costo", numero: true, render: (row) => (row.cost == null ? "Sin costo" : dinero(row.cost, { moneda: currency })) },
    { clave: "net_price", titulo: "Precio neto", numero: true, render: (row) => <strong>{dinero(row.net_price, { moneda: currency })}</strong> },
    costos && { clave: "margin", titulo: "Margen", numero: true, render: (row) => porcentaje(row.margin_percent) },
    costos && { clave: "markup", titulo: "Recargo", numero: true, render: (row) => porcentaje(row.markup_percent) },
    costos && { clave: "profit", titulo: "Ganancia", numero: true, render: (row) => dinero(row.profit_after_costs, { moneda: currency }) },
    !costos && { clave: "tax", titulo: "IVA", numero: true, render: (row) => porcentaje(row.tax_percent) },
    !costos && { clave: "gross", titulo: "Precio final", numero: true, render: (row) => dinero(row.gross_price, { moneda: currency }) },
    !costos && { clave: "content", titulo: "Por contenido", numero: true, render: (row) => (
      row.price_per_content != null ? `${dinero(row.price_per_content, { moneda: currency })} / ${row.content_unit_symbol}` : "—"
    ) },
    editar && { clave: "accion", titulo: "Acción", numero: true, render: (row) => (
      <Boton disabled={archivada} onClick={() => onEditar(row)} aria-label={`Editar precio de ${row.name}`}>Precio</Boton>
    ) },
  ].filter(Boolean);

  return <Tabla columnas={columnas} filas={filas} clave="item_id" porPagina={porPagina} />;
}
