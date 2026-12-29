import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Ban, FileDown, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import Boton from "../../../compartido/componentes/Boton";
import Datos from "../../../compartido/componentes/Datos";
import Insignia from "../../../compartido/componentes/Insignia";
import LoQueSigue from "../../../compartido/componentes/LoQueSigue";
import MasAcciones from "../../../compartido/componentes/MasAcciones";
import Pasos from "../../../compartido/componentes/Pasos";
import Tabla from "../../../compartido/componentes/Tabla";
import { useAuth } from "../../../compartido/contextos/AuthContext";
import { hasInternalId } from "../../../compartido/utilidades/display";
import { cantidad, dinero, fecha } from "../../../compartido/utilidades/formato";
import { friendlyError } from "../../../compartido/utilidades/notifications";
import { contar } from "../../../compartido/utilidades/plural";
import { getQuote } from "./quotes";
import { ESTADOS_PRESUPUESTO, numeroPresupuesto } from "./estadosPresupuesto";

/* Si el perfil del autor guarda un identificador interno en lugar de un nombre, no se muestra. */
const authorOf = (label) => (!label || hasInternalId(label) ? "Usuario" : label);

const COLUMNAS = [
  { clave: "item_name", titulo: "Producto", render: (line) => (
    <span>{line.item_name}<small className="dx-sub">{line.item_code}{Number(line.discount_percent) > 0 ? ` · descuento ${line.discount_percent} %` : ""}</small></span>
  ) },
  { clave: "quantity", titulo: "Cantidad", numero: true, render: (line) => cantidad(line.quantity, { unidad: line.unit_symbol }) },
  { clave: "unit_price", titulo: "Precio c/u", numero: true, render: (line) => dinero(line.unit_price) },
  { clave: "line_total", titulo: "Importe", numero: true, render: (line) => dinero(line.line_total) },
];

export default function DetallePresupuesto({ row, ocupado, onPdf, onEstado }) {
  const { activeCompanyId, user, can, role } = useAuth();
  const detail = useQuery({
    queryKey: ["quote", user?.id, activeCompanyId, row.id],
    queryFn: () => getQuote(activeCompanyId, row.id),
    enabled: Boolean(activeCompanyId),
    retry: false,
  });
  const estado = ESTADOS_PRESUPUESTO[row.effective_status] ?? { nombre: row.effective_status };
  const puedeEditar = can("ventas_pedidos", "editar");
  const esAdmin = role === "administrador" && puedeEditar;
  const abierto = row.status === "abierto";
  const vencido = row.effective_status === "vencido";

  let sigue;
  if (vencido) {
    sigue = { titulo: `Venció el ${fecha(row.valid_until)}`, texto: "Armá uno nuevo si el cliente sigue interesado." };
  } else if (abierto) {
    sigue = { titulo: "Esperando respuesta", texto: `Válido hasta el ${fecha(row.valid_until)}.` };
  } else if (row.status === "aceptado") {
    sigue = { titulo: "Cargá la venta en Ventas", texto: "El presupuesto no descuenta stock ni genera deuda." };
  } else {
    sigue = { titulo: `Presupuesto ${estado.nombre.toLowerCase()}`, texto: "No tiene nada pendiente." };
  }

  return (
    <div className="dx-ficha">
      <header className="dx-ficha-cabeza">
        <div>
          <h2>Presupuesto Nº {numeroPresupuesto(row.number)}</h2>
          <p>{row.customer_name}</p>
        </div>
        <div className="dx-grupo">
          <Insignia estado={estado.insignia}>{estado.nombre}</Insignia>
          <MasAcciones grupos={[
            [
              { nombre: "Descargar PDF", icono: <FileDown size={16} />, onClick: onPdf, apagada: ocupado ? "Preparando…" : undefined },
              vencido && esAdmin && abierto && { nombre: "Aceptar igual", icono: <ThumbsUp size={16} />, onClick: () => onEstado("aceptado") },
              !abierto && esAdmin && { nombre: "Reabrir", icono: <RotateCcw size={16} />, onClick: () => onEstado("abierto") },
            ],
            [
              abierto && puedeEditar && { nombre: "Rechazado", icono: <ThumbsDown size={16} />, onClick: () => onEstado("rechazado") },
              abierto && puedeEditar && { nombre: "Cancelar presupuesto", icono: <Ban size={16} />, onClick: () => onEstado("cancelado"), destructiva: true },
            ],
          ]} />
        </div>
      </header>

      <Pasos
        pasos={["Abierto", "Respondido"]}
        actual={0}
        terminado={row.status === "aceptado" || row.status === "rechazado"}
        cortado={row.status === "cancelado" ? 1 : undefined}
      />

      <LoQueSigue titulo={sigue.titulo} texto={sigue.texto}>
        {abierto && !vencido && puedeEditar && (
          <Boton variante="principal" disabled={ocupado} onClick={() => onEstado("aceptado")}>El cliente aceptó</Boton>
        )}
        {row.status === "aceptado" && can("ventas_pedidos", "crear") && (
          <Link className="dx-boton" to="/sales/orders">Ir a Ventas</Link>
        )}
      </LoQueSigue>

      <Datos datos={[
        { nombre: "Total con IVA", valor: dinero(row.gross_total) },
        { nombre: "Neto", valor: dinero(row.net_total) },
        { nombre: "Fecha", valor: fecha(row.created_at) },
      ]} />
      <p className="dx-nota">{contar(Number(row.line_count), "producto", "productos")} · armado por {authorOf(row.created_by_label)}</p>

      <section className="dx-bloque">
        <h3>Productos</h3>
        {detail.error && <p role="alert" className="dx-error">{friendlyError(detail.error)}</p>}
        {detail.isPending && <p className="dx-nota">Buscando el detalle…</p>}
        {detail.data && <Tabla columnas={COLUMNAS} filas={detail.data.lines ?? []} clave="line_no" porPagina={25} />}
      </section>
    </div>
  );
}
