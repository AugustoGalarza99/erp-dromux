import Boton from "../../../compartido/componentes/Boton";
import Insignia from "../../../compartido/componentes/Insignia";
import Tabla from "../../../compartido/componentes/Tabla";
import { dinero, porcentaje } from '../../../compartido/utilidades/formato';

function Avisos({ row, admin }) {
  return (
    <span className="dx-grupo">
      {row.net_price == null && <Insignia estado="atencion">Sin precio</Insignia>}
      {row.source === "derived" && <Insignia>Desde lista base</Insignia>}
      {admin && row.low_margin && <Insignia estado="urgente">Margen bajo</Insignia>}
      {admin && row.cost_changed && <Insignia estado="atencion">Costo cambió</Insignia>}
    </span>
  );
}

/* Productos de una lista: la administración ve costo y margen; el resto, precio con IVA. */
export default function TablaPrecios({ filas, admin, currency, porPagina, archivada, onEditar }) {
  const columnas = [
    { clave: "name", titulo: "Producto", render: (row) => (
      <span>{row.name}<small className="dx-sub">{row.code} · {row.unit_symbol}</small><Avisos row={row} admin={admin} /></span>
    ) },
    admin && { clave: "cost", titulo: "Costo", numero: true, render: (row) => (row.cost == null ? "Sin costo" : dinero(row.cost, { moneda: currency })) },
    { clave: "net_price", titulo: "Precio neto", numero: true, render: (row) => <strong>{dinero(row.net_price, { moneda: currency })}</strong> },
    admin && { clave: "margin", titulo: "Margen", numero: true, render: (row) => porcentaje(row.margin_percent) },
    admin && { clave: "markup", titulo: "Recargo", numero: true, render: (row) => porcentaje(row.markup_percent) },
    admin && { clave: "profit", titulo: "Ganancia", numero: true, render: (row) => dinero(row.profit_after_costs, { moneda: currency }) },
    !admin && { clave: "tax", titulo: "IVA", numero: true, render: (row) => porcentaje(row.tax_percent) },
    !admin && { clave: "gross", titulo: "Precio final", numero: true, render: (row) => dinero(row.gross_price, { moneda: currency }) },
    !admin && { clave: "content", titulo: "Por contenido", numero: true, render: (row) => (
      row.price_per_content != null ? `${dinero(row.price_per_content, { moneda: currency })} / ${row.content_unit_symbol}` : "—"
    ) },
    admin && { clave: "accion", titulo: "Acción", numero: true, render: (row) => (
      <Boton disabled={archivada} onClick={() => onEditar(row)} aria-label={`Editar precio de ${row.name}`}>Precio</Boton>
    ) },
  ].filter(Boolean);

  return <Tabla columnas={columnas} filas={filas} clave="item_id" porPagina={porPagina} />;
}
